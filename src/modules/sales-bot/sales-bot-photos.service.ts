import { ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PaymentProof, Prisma, WhatsAppConversation } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { NOT_BANNED_SEEKER } from '../../common/banned/not-banned';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { WHATSAPP_PROVIDER, WhatsAppProvider } from '../../common/whatsapp/whatsapp.interface';
import { legalCompanyFrom } from '../legal/legal-document.service';
import { NotificationService } from '../notification/notification.service';
import { last4Of, ProofSubjectType } from '../payment-proof/payment-proof.rules';
import { PaymentProofService, WaitingRequest } from '../payment-proof/payment-proof.service';
import { PricingService } from '../pricing/pricing.service';
import { WhatsAppInboxClock } from '../whatsapp-inbox/whatsapp-inbox.clock';
import { SalesBotBrainService } from './sales-bot-brain.service';
import {
  PAYMENT_FAILED, PHOTOS_AT_ONCE, PHOTOS_PER_RUN, PHOTO_LOOK_BACK_MS, PHOTO_WARNINGS, PhotoWarning, SALES_BOT_PHOTOS_SWITCH,
  nameOnly, needsFinanceWords, parseReceived, warningsOf, warningsOfReading,
} from './sales-bot-photos.rules';
import { SALES_BOT_SWITCH } from './sales-bot.rules';

/**
 * What came of one photo: a payment to check, one whose bank line was already in the books (paid at once), a payment the screen
 * itself says failed (saved for the CEO, but the person needs help and no thank-you), no payment, or it could not be read.
 */
export type PhotoOutcome = 'payment' | 'paid' | 'failed_payment' | 'not_payment' | 'unread';

export interface PaymentCard {
  id: string;
  person: { type: ProofSubjectType; id: string; code: string; name: string };
  conversationId: string | null;
  messageId: string | null;
  amountPaise: number | null;
  expectedPaise: number | null;
  utr: string | null;
  utrLast4: string | null;
  payerName: string | null;
  payeeName: string | null;
  paidAtShown: string | null;
  sentAt: string;
  status: 'to_check' | 'received' | 'not_received' | 'needs_finance';
  /** A bank line with this UPI number is in our books. */
  inBank: boolean;
  warnings: PhotoWarning[];
}

/** What came of the photo, and for a screenshot that is no payment what stands on it. */
export interface PhotoSeen { outcome: PhotoOutcome; screen: string | null }

type PhotoRow = { id: string; mediaId: string | null };
type Chat = Pick<WhatsAppConversation, 'id' | 'phone' | 'subjectType' | 'subjectId'>;

const LIST_LIMIT = 300;
const DECIDED_LIMIT = 20;
const PHOTOS_IN_ONE_TURN = 3;
/** Waiting for the bank or for a decision: never one that is linked. */
const NOT_LINKED = { in: ['hint', 'conflict'] };

/**
 * Payment photos (owner, 29 Dec 2026: Inyora reads them, the CEO confirms). A photo is saved as a payment proof, which is only a
 * hint: a payment counts as paid only when money in the bank is linked to it, also when the CEO presses "received".
 */
@Injectable()
export class SalesBotPhotosService {
  private readonly logger = new Logger(SalesBotPhotosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly switches: RuntimeSwitchService,
    private readonly brain: SalesBotBrainService,
    private readonly proofs: PaymentProofService,
    private readonly pricing: PricingService,
    private readonly notifications: NotificationService,
    private readonly clock: WhatsAppInboxClock,
    @Inject(WHATSAPP_PROVIDER) private readonly provider: WhatsAppProvider,
  ) {}

  // ------------------------------------------------------------------ reading photos

  /**
   * The 2-minute sweep: new photos of people who were asked for a payment, also in chats our staff hold. Newest first, a few at
   * a time. `thank` sends the one fixed message (the caller knows when it may go).
   */
  async readNew(now: Date, thank: (conversation: WhatsAppConversation, photoAt: Date) => Promise<unknown>): Promise<number> {
    if ((await this.switches.value(SALES_BOT_SWITCH)) !== 'on' || !(await this.switches.isOn(SALES_BOT_PHOTOS_SWITCH))) return 0;
    // At the money limit no photo is marked as looked at: they can still be read when there is money again.
    if (!this.provider.downloadMedia || !(await this.brain.mayAnswer())) return 0;
    const unread = { direction: 'in', mediaType: 'image', mediaId: { not: null }, photoReadAt: null, createdAt: { gte: new Date(now.getTime() - PHOTO_LOOK_BACK_MS) } } satisfies Prisma.WhatsAppMessageWhereInput;
    const chats = await this.prisma.whatsAppConversation.findMany({
      where: {
        subjectType: { in: ['job_seeker', 'business'] },
        subjectId: { not: null },
        lastInboundAt: { gte: unread.createdAt.gte },
        messages: { some: unread },
        // The bot is about to answer here, and reads the photo itself in that turn.
        NOT: { salesBotChat: { is: { status: 'active', OR: [{ dueAt: { not: null } }, { workingUntil: { gt: now } }] } } },
      },
      include: { salesBotChat: { select: { id: true } } },
    });
    if (!chats.length) return 0;
    const waiting = new Set((await this.proofs.waitingRequests(chats.map((c) => ({ type: c.subjectType as string, id: c.subjectId as string })))).map((r) => r.personId));
    const theirs = new Map(chats.filter((c) => waiting.has(c.subjectId as string)).map((c) => [c.id, c]));
    if (!theirs.size) return 0;
    const photos = await this.prisma.whatsAppMessage.findMany({
      where: { ...unread, conversationId: { in: [...theirs.keys()] } },
      orderBy: { createdAt: 'desc' },
      take: PHOTOS_PER_RUN,
      select: { id: true, mediaId: true, conversationId: true, createdAt: true },
    });
    let read = 0;
    for (let i = 0; i < photos.length; i += PHOTOS_AT_ONCE) {
      await Promise.all(photos.slice(i, i + PHOTOS_AT_ONCE).map(async (photo) => {
        const { salesBotChat, ...chat } = theirs.get(photo.conversationId)!;
        try {
          if ((await this.readOne(photo, chat, salesBotChat?.id ?? null, now)).outcome === 'payment') await thank(chat, photo.createdAt);
          read += 1;
        } catch (error) {
          this.logger.error(`Payment photo ${photo.id} was not handled: ${(error as Error).name}`);
        }
      }));
    }
    return read;
  }

  /**
   * The photos of this turn in a chat the bot is talking in. Null when they are not for it to read (switch off, or this person got
   * no link and nobody asked them for a payment). After a link the photo is often where they are stuck: she then hears what it shows.
   */
  async readInChat(chat: Chat, photos: PhotoRow[], botChatId: string, now: Date, gotLink = false): Promise<PhotoSeen | null> {
    if (!photos.length || !this.provider.downloadMedia || !(await this.switches.isOn(SALES_BOT_PHOTOS_SWITCH))) return null;
    if ((chat.subjectType !== 'job_seeker' && chat.subjectType !== 'business') || !chat.subjectId) return null;
    const asked = (await this.proofs.waitingRequests([{ type: chat.subjectType, id: chat.subjectId }])).length > 0;
    if (!asked && !gotLink) return null;
    if (!(await this.brain.mayAnswer())) return { outcome: 'unread', screen: null };
    const outcomes = await Promise.all(photos.slice(-PHOTOS_IN_ONE_TURN).map((photo) => this.readOne(photo, chat, botChatId, now, asked)));
    const outcome = (['paid', 'payment', 'failed_payment', 'not_payment'] as const).find((o) => outcomes.some((one) => one.outcome === o)) ?? 'unread';
    return { outcome, screen: outcomes.map((o) => o.screen).filter(Boolean).at(-1) ?? null };
  }

  /** A payment photo of theirs still waits for the CEO, or he saw the money and Finance has it: she must not ask for the money again. */
  async waitsForCheck(type: string, id: string): Promise<boolean> {
    return (await this.prisma.paymentProof.count({
      where: { subjectType: type, subjectId: id, source: 'chat_photo', status: NOT_LINKED, OR: [{ decision: null }, { decision: 'received' }], NOT: { photoWarnings: { has: PAYMENT_FAILED } } },
    })) > 0;
  }

  /** Our payment page was open to them: only then can a photo be their payment. */
  async askedToPay(type: ProofSubjectType, id: string): Promise<boolean> {
    return (await this.proofs.waitingRequests([{ type, id }])).length > 0;
  }

  /** Our team looked for their last payment and it is not in the bank. */
  async notFound(type: string, id: string): Promise<boolean> {
    const last = await this.prisma.paymentProof.findFirst({ where: { subjectType: type, subjectId: id }, orderBy: { createdAt: 'desc' }, select: { decision: true } });
    return last?.decision === 'not_received';
  }

  private async readOne(photo: PhotoRow, chat: Chat, botChatId: string | null, now: Date, asked = true): Promise<PhotoSeen> {
    const only = (outcome: PhotoOutcome): PhotoSeen => ({ outcome, screen: null });
    const person = { type: chat.subjectType as ProofSubjectType, id: chat.subjectId as string };
    // Marked first: a photo is never sent to the AI company twice, whatever happens after this line.
    const mine = await this.prisma.whatsAppMessage.updateMany({ where: { id: photo.id, photoReadAt: null }, data: { photoReadAt: now } });
    if (!mine.count) {
      const saved = await this.prisma.paymentProof.findFirst({ where: { mediaMessageId: photo.id, subjectType: person.type, subjectId: person.id } });
      return only(saved ? outcomeOf(saved) : 'unread');
    }
    try {
      // Two people on one phone, both asked for money: the photo cannot say whose payment it is.
      if (await this.proofs.othersWaitOnPhone(chat.phone, person)) return only('unread');
      const file = photo.mediaId ? await this.provider.downloadMedia!(photo.mediaId) : null;
      if (!file) return only('unread');
      const { reading } = await this.brain.readPhoto(botChatId, file, now);
      if (!reading) return only('unread');
      if (!reading.isPayment) return { outcome: 'not_payment', screen: reading.screenShows };
      // No payment was asked from them yet: there is nothing to join it to, the team looks.
      if (!asked) return only('unread');
      const shown = { utr: reading.utr, utrLast4: reading.utrLast4, payerNameShown: reading.payerName, amountPaise: reading.amountPaise, paidAtShown: reading.paidAt };
      // The same screen sent twice without a readable number is one card.
      const again = !shown.utr && shown.paidAtShown
        ? await this.prisma.paymentProof.findFirst({ where: { subjectType: person.type, subjectId: person.id, source: 'chat_photo', decision: null, utr: null, utrLast4: shown.utrLast4, amountPaise: shown.amountPaise, paidAtShown: shown.paidAtShown } })
        : null;
      if (again) return only(outcomeOf(again));
      const { proof } = await this.proofs.capture(null, person.type, person.id, shown, {
        source: 'chat_photo',
        mediaMessageId: photo.id,
        photo: { payeeNameShown: reading.payeeName, photoWarnings: warningsOfReading(reading) },
      });
      if (proof.status === 'linked') return only('paid');
      return only(reading.status === 'failed' ? 'failed_payment' : 'payment');
    } catch (error) {
      // Never what the photo said: only that it did not work.
      this.logger.warn(`Payment photo ${photo.id} was not read: ${(error as Error).name}`);
      return only('unread');
    }
  }

  // ------------------------------------------------------------------ the CEO's list

  async list(): Promise<{ toCheck: PaymentCard[]; decided: PaymentCard[] }> {
    const [open, decided] = await Promise.all([
      this.prisma.paymentProof.findMany({ where: { status: NOT_LINKED, decision: null }, orderBy: { createdAt: 'desc' }, take: LIST_LIMIT }),
      this.prisma.paymentProof.findMany({ where: { decision: { not: null } }, orderBy: { decidedAt: 'desc' }, take: DECIDED_LIMIT }),
    ]);
    const cards = await this.cards([...open, ...decided]);
    const pick = (rows: PaymentProof[], only: (c: { card: PaymentCard; owes: boolean }) => boolean) =>
      rows.map((r) => cards.get(r.id)).filter((c): c is { card: PaymentCard; owes: boolean } => Boolean(c) && only(c!)).map((c) => c.card);
    const newest = (a: PaymentCard, b: PaymentCard) => b.sentAt.localeCompare(a.sentAt);
    return { toCheck: pick(open, (c) => c.owes).sort(newest), decided: pick(decided, () => true) };
  }

  /** The cards of these proofs by id; none for an anonymised or a banned person (Finance still sees a banned person's money). `owes`: a payment is waiting, or nothing was ever paid. */
  private async cards(rows: PaymentProof[]): Promise<Map<string, { card: PaymentCard; owes: boolean }>> {
    const ids = (type: ProofSubjectType) => [...new Set(rows.filter((r) => r.subjectType === type).map((r) => r.subjectId))];
    const utrs = [...new Set(rows.map((r) => r.utr).filter((u): u is string => Boolean(u)))];
    const people = [...ids('job_seeker').map((id) => ({ type: 'job_seeker', id })), ...ids('business').map((id) => ({ type: 'business', id }))];
    const [seekers, businesses, requests, messages, conversations, credits, sameUtr, policy] = await Promise.all([
      this.prisma.jobSeeker.findMany({ where: { ...NOT_BANNED_SEEKER, id: { in: ids('job_seeker') }, anonymisedAt: null }, select: { id: true, code: true, name: true, paymentReceivedAt: true } }),
      this.prisma.business.findMany({ where: { id: { in: ids('business') }, anonymisedAt: null }, select: { id: true, code: true, name: true, firstHirePaidAt: true } }),
      this.proofs.waitingRequests(people),
      this.prisma.whatsAppMessage.findMany({ where: { id: { in: rows.map((r) => r.mediaMessageId).filter((id): id is string => Boolean(id)) } }, select: { id: true, conversationId: true, mediaType: true, mediaId: true, createdAt: true } }),
      this.prisma.whatsAppConversation.findMany({ where: { subjectId: { in: people.map((p) => p.id) } }, orderBy: { lastMessageAt: { sort: 'desc', nulls: 'last' } }, select: { id: true, subjectType: true, subjectId: true } }),
      this.prisma.bankCredit.findMany({ where: { bankUtr: { in: utrs } }, select: { bankUtr: true, matchedPayment: { select: { amount: true, createdAt: true, jobSeekerId: true, businessId: true, placement: { select: { businessId: true } } } } } }),
      this.prisma.paymentProof.findMany({ where: { utr: { in: utrs } }, select: { utr: true, subjectId: true } }),
      this.pricing.current(),
    ]);
    const persons = new Map<string, { type: ProofSubjectType; code: string; name: string; paid: boolean }>([
      ...seekers.map((s) => [s.id, { type: 'job_seeker' as const, code: s.code, name: s.name, paid: Boolean(s.paymentReceivedAt) }] as const),
      ...businesses.map((b) => [b.id, { type: 'business' as const, code: b.code, name: b.name, paid: Boolean(b.firstHirePaidAt) }] as const),
    ]);
    const companyNames = [legalCompanyFrom(policy).legalName, process.env.COMPANY_UPI_PAYEE_NAME];
    const out = new Map<string, { card: PaymentCard; owes: boolean }>();
    for (const row of rows) {
      const person = persons.get(row.subjectId);
      if (!person) continue;
      const theirs = requests.filter((r) => r.personId === row.subjectId);
      const message = messages.find((m) => m.id === row.mediaMessageId);
      const credit = row.utr ? credits.find((c) => c.bankUtr === row.utr) : undefined;
      const paidWith = credit?.matchedPayment ?? null;
      const paidFor = paidWith && (paidWith.jobSeekerId ?? paidWith.businessId ?? paidWith.placement?.businessId);
      const request = requestOf(theirs, row.amountPaise);
      const expectedPaise = paidWith && paidFor === row.subjectId ? paidWith.amount : request?.amountPaise ?? null;
      const live = warningsOf({
        photoWarnings: row.photoWarnings,
        amountPaise: row.amountPaise,
        expectedPaise,
        payeeName: row.payeeNameShown,
        companyNames,
        utr: row.utr,
        utrUsedByOther: Boolean(paidFor && paidFor !== row.subjectId) || sameUtr.some((p) => p.utr === row.utr && p.subjectId !== row.subjectId),
        paidAt: row.paidAtShown,
        askedAt: (paidWith && paidFor === row.subjectId ? paidWith.createdAt : request?.askedAt) ?? null,
      });
      out.set(row.id, {
        owes: theirs.length > 0 || !person.paid,
        card: {
          id: row.id,
          person: { type: person.type, id: row.subjectId, code: person.code, name: person.name },
          conversationId: message?.conversationId ?? conversations.find((c) => c.subjectId === row.subjectId && c.subjectType === person.type)?.id ?? null,
          // A number typed in the chat has a message too, but no picture to show.
          messageId: message?.mediaType === 'image' && message.mediaId ? message.id : null,
          amountPaise: row.amountPaise,
          expectedPaise,
          utr: row.utr,
          utrLast4: row.utrLast4,
          payerName: nameOnly(row.payerNameShown),
          payeeName: nameOnly(row.payeeNameShown),
          paidAtShown: row.paidAtShown?.toISOString() ?? null,
          sentAt: (message?.createdAt ?? row.createdAt).toISOString(),
          status: row.decision === null ? 'to_check' : row.status === 'linked' ? 'received' : row.decision === 'received' ? 'needs_finance' : 'not_received',
          inBank: Boolean(credit ?? row.linkedBankCreditId),
          // After the decision: what the CEO was warned of when he decided.
          warnings: row.decision === null ? live : PHOTO_WARNINGS.filter((w) => row.photoWarnings.includes(w)),
        },
      });
    }
    return out;
  }

  // ------------------------------------------------------------------ the CEO's answer

  /** He saw the money in the bank. The payment counts only when that bank line is linked to it; else Finance has it. */
  async received(id: string, body: unknown, actorId: string): Promise<{ outcome: 'paid' | 'needs_finance'; message: string }> {
    const now = this.clock.now();
    const input = parseReceived(body, now);
    const { proof, card } = await this.decide(id, 'received', null, actorId, now);
    let result: Awaited<ReturnType<PaymentProofService['settleSeenInBank']>>;
    try {
      result = await this.proofs.settleSeenInBank(proof.id, input, actorId, now);
    } catch (error) {
      // Nothing came of it (this number is on another record of ours): the card is open again.
      await this.prisma.paymentProof.update({ where: { id: proof.id }, data: { decision: null, decidedAt: null, decidedByStaffId: null, photoWarnings: proof.photoWarnings } });
      throw error;
    }
    // The same number typed by the person or an agent is the same question: answered too.
    await this.prisma.paymentProof.updateMany({
      where: { subjectType: proof.subjectType, subjectId: proof.subjectId, utr: input.utr, decision: null },
      data: { decision: 'received', decidedAt: now, decidedByStaffId: actorId },
    });
    const outcome = result.paid ? 'paid' : 'needs_finance';
    await this.audit.log({
      actorId,
      action: 'payment_proof.seen_in_bank',
      entityType: 'PaymentProof',
      entityCode: card.person.code,
      before: { decision: null },
      after: { proofId: proof.id, decision: 'received', outcome, why: result.reason, utrLast4: last4Of(input.utr), amountPaise: input.amountPaise },
      changedFields: ['decision'],
      reason: 'Seen in the bank by the CEO; a payment counts only through the bank line',
    });
    const closed = result.closedDay ? ` The bank day ${result.closedDay} was already closed: please tell Finance.` : '';
    const words = result.paid ? 'Paid. The money is in the books and joined to this person\'s payment. The receipt goes to them by itself.' : needsFinanceWords(result.reason);
    return { outcome, message: `${words}${closed}` };
  }

  /** The money is not in the bank. Nothing is sent to the person: the agent who has the chat is told, and talks to them. */
  async notReceived(id: string, body: unknown, actorId: string): Promise<{ outcome: 'not_received' }> {
    const now = this.clock.now();
    const raw = body && typeof body === 'object' ? (body as Record<string, unknown>).reason : null;
    const reason = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ').slice(0, 300) || null : null;
    const { proof, card } = await this.decide(id, 'not_received', reason, actorId, now);
    await this.audit.log({
      actorId,
      action: 'payment_proof.not_in_bank',
      entityType: 'PaymentProof',
      entityCode: card.person.code,
      before: { decision: null },
      after: { proofId: proof.id, decision: 'not_received', utrLast4: proof.utrLast4, hasReason: Boolean(reason) },
      changedFields: ['decision'],
    });
    await this.tellAgent(proof, card, reason, now);
    return { outcome: 'not_received' };
  }

  /** Takes the card for this decision; two presses at the same moment, or a second one later, are refused. */
  private async decide(id: string, decision: 'received' | 'not_received', note: string | null, actorId: string, now: Date) {
    const proof = await this.prisma.paymentProof.findUnique({ where: { id } });
    const card = proof ? (await this.cards([proof])).get(proof.id)?.card : undefined;
    if (!proof || !card) throw new NotFoundException('This payment was not found. Reload the page.');
    if (proof.status === 'linked') throw new ConflictException('The bank has already confirmed this one. Reload the page.');
    const photoWarnings = [...new Set([...proof.photoWarnings, ...card.warnings])];
    const took = await this.prisma.paymentProof.updateMany({
      where: { id, decision: null, status: NOT_LINKED },
      data: { decision, decidedAt: now, decidedByStaffId: actorId, decisionNote: note, photoWarnings },
    });
    if (!took.count) throw new ConflictException('This one is already decided. Reload the page.');
    return { proof, card };
  }

  /** The chat stands as waiting for its agent again, with a bell, and Inyora steps out: this talk needs a person. */
  private async tellAgent(proof: PaymentProof, card: PaymentCard, reason: string | null, now: Date) {
    let recipientStaffId = proof.capturedByStaffId;
    if (card.conversationId) {
      const chat = await this.prisma.whatsAppConversation.update({
        where: { id: card.conversationId },
        data: { waitingSince: now, waitCountedAt: now, waitingWorkSeconds: 0, ownerWaitSeconds: 0, ownerWaitCountedAt: null, teamLeadAlertedAt: null, managerAlertedAt: null },
      });
      await this.prisma.salesBotChat.updateMany({ where: { conversationId: chat.id, status: 'active' }, data: { status: 'handed_over', endedAt: now, dueAt: null, handoverReason: 'says_paid' } });
      recipientStaffId = chat.assignedStaffId ?? recipientStaffId;
    }
    if (!recipientStaffId) return;
    await this.notifications.open({
      recipientStaffId,
      kind: 'whatsapp_waiting',
      title: `Payment not found in the bank: ${card.person.name}`,
      body: `${reason ? `${reason} ` : ''}Please talk to them, and ask for a clear photo with all 12 digits of the UPI number.`.slice(0, 400),
      subjectType: card.conversationId ? 'whatsapp_conversation' : card.person.type,
      subjectId: card.conversationId ?? card.person.id,
    }, now);
  }
}

const outcomeOf = (proof: PaymentProof): PhotoOutcome =>
  proof.status === 'linked' ? 'paid' : proof.photoWarnings.includes(PAYMENT_FAILED) ? 'failed_payment' : 'payment';

/** The request this money is for: the one of the same amount, else the newest. */
const requestOf = (requests: WaitingRequest[], amountPaise: number | null) => requests.find((r) => r.amountPaise === amountPaise) ?? requests[0];
