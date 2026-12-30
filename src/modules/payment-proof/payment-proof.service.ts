import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PaymentProof as Proof, Prisma } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { SYSTEM_ACTOR_ID } from '../../common/audit/system-actor';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PaymentService, UTR_LINK_BUSINESS_TYPES, UTR_LINK_SEEKER_TYPES } from '../payment/payment.service';
import { ReviewFlagService } from '../review-flag/review-flag.service';
import {
  last4Of,
  MAX_PROOFS_PER_PERSON,
  parseProofInput,
  ProofInput,
  ProofSource,
  ProofSubjectType,
  UPI_UTR_12,
} from './payment-proof.rules';

/** What the person who saved a proof is told, in plain words. Never a rupee total, never a bank figure. */
export interface ProofView {
  id: string;
  /** hint = waiting for the bank, linked = found in the bank and paid, conflict = Finance will look at it. */
  status: 'hint' | 'linked' | 'conflict';
  utr: string | null;
  utrLast4: string | null;
  payerNameShown: string | null;
  /** What the person typed (a hint), not what the bank shows. */
  amountPaise: number | null;
  paidAtShown: string | null;
  source: string;
  capturedAt: string;
}

export interface CaptureResult {
  proof: ProofView;
  /** A sentence for the screen. */
  message: string;
  /** True when this exact number was already saved for this person (nothing new was written). */
  alreadySaved: boolean;
}

/** A payment somebody was asked for and has not paid. */
export interface WaitingRequest {
  personId: string;
  amountPaise: number;
  askedAt: Date;
}

/** What only a photo tells (owner, 29 Dec 2026). */
export interface PhotoExtras {
  payeeNameShown: string | null;
  photoWarnings: string[];
}

const MESSAGES = {
  hint: 'Saved. Waiting for the bank. This does not mark anyone paid: the payment counts when the bank line arrives.',
  linked: 'Found in the bank. Paid.',
  conflict: 'Saved, but this number needs a look by Finance (it is on another person, or the amount is not the same). Nothing else to do.',
  lastFour: 'Saved the last 4 digits. They cannot be matched by themselves: get the full 12 digits if you can.',
} as const;

/**
 * Payment proof (owner, 27 Dec 2026, money build 1). What a customer or an agent says about a payment: the 12-digit UPI number,
 * the name shown on the payer's app, the amount and the time. It is ONLY a hint. The AU bank line carries just the 12-digit UTR,
 * so this number is the one thing that says whose a bank credit is; but a screenshot or a typed number never marks anyone paid.
 * A payment counts only when a real bank credit with the same UTR and the same amount is linked to it (PaymentService.
 * autoLinkCreditByUtr), whichever came first. A UTR is used once: the same number on a second person is a conflict for Finance.
 */
@Injectable()
export class PaymentProofService {
  private readonly logger = new Logger(PaymentProofService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly flags: ReviewFlagService,
    private readonly payments: PaymentService,
  ) {}

  private view(proof: Proof): ProofView {
    return {
      id: proof.id,
      status: proof.status === 'linked' ? 'linked' : proof.status === 'conflict' ? 'conflict' : 'hint',
      utr: proof.utr,
      utrLast4: proof.utrLast4,
      payerNameShown: proof.payerNameShown,
      amountPaise: proof.amountPaise,
      paidAtShown: proof.paidAtShown ? proof.paidAtShown.toISOString() : null,
      source: proof.source,
      capturedAt: proof.createdAt.toISOString(),
    };
  }

  private async personExists(subjectType: ProofSubjectType, subjectId: string): Promise<{ code: string }> {
    const row = subjectType === 'job_seeker'
      ? await this.prisma.jobSeeker.findUnique({ where: { id: subjectId }, select: { code: true, anonymisedAt: true } })
      : await this.prisma.business.findUnique({ where: { id: subjectId }, select: { code: true, anonymisedAt: true } });
    if (!row || row.anonymisedAt) throw new NotFoundException(subjectType === 'job_seeker' ? 'Job seeker not found' : 'Business not found');
    return { code: row.code };
  }

  /** The proofs saved for one person, newest first (the person page's "Payment proof" list). */
  async list(subjectType: ProofSubjectType, subjectId: string): Promise<{ proofs: ProofView[] }> {
    await this.personExists(subjectType, subjectId);
    const rows = await this.prisma.paymentProof.findMany({ where: { subjectType, subjectId }, orderBy: { createdAt: 'desc' }, take: MAX_PROOFS_PER_PERSON });
    return { proofs: rows.map((row) => this.view(row)) };
  }

  /**
   * The "Payment proof" form on a person's page (call agent, Team Lead, CEO, Finance): the body is read and checked here, then saved
   * as a hint (source agent_form). `mediaMessageId`, when given, must be a WhatsApp message of the chat that belongs to this person.
   */
  async captureByStaff(staffId: string, subjectType: ProofSubjectType, subjectId: string, body: Record<string, unknown> | null | undefined): Promise<CaptureResult> {
    const input = parseProofInput(body);
    let mediaMessageId: string | null = null;
    const raw = body?.mediaMessageId;
    if (typeof raw === 'string' && raw.trim()) {
      const message = await this.prisma.whatsAppMessage.findUnique({ where: { id: raw.trim() }, select: { id: true, conversation: { select: { subjectType: true, subjectId: true } } } });
      if (!message || message.conversation.subjectType !== subjectType || message.conversation.subjectId !== subjectId) {
        throw new BadRequestException('That message is not from this person\'s chat.');
      }
      mediaMessageId = message.id;
    }
    return this.capture(staffId, subjectType, subjectId, input, { source: 'agent_form', mediaMessageId });
  }

  /**
   * Saves what was said about a payment as a hint, then, when all 12 digits are known, tries the automatic link both ways:
   * the bank credit is already in the books (link now) or will arrive later (matchNewCredit links it then).
   * `staffId` is who typed it (null when the customer did, on the chat or the pay page).
   */
  async capture(
    staffId: string | null,
    subjectType: ProofSubjectType,
    subjectId: string,
    input: ProofInput,
    meta: { source: ProofSource; mediaMessageId?: string | null; photo?: PhotoExtras },
  ): Promise<CaptureResult> {
    const person = await this.personExists(subjectType, subjectId);
    if (input.utr) {
      const mine = await this.prisma.paymentProof.findFirst({ where: { subjectType, subjectId, utr: input.utr } });
      if (mine) {
        // The same number again: nothing new is written; the link is tried again (the bank line may have arrived since).
        const settled = await this.tryLink(meta.photo ? await this.addPhoto(mine, input, meta.mediaMessageId ?? null, meta.photo) : mine);
        return { proof: this.view(settled), message: this.messageFor(settled), alreadySaved: true };
      }
    }
    const count = await this.prisma.paymentProof.count({ where: { subjectType, subjectId } });
    if (count >= MAX_PROOFS_PER_PERSON) {
      throw new BadRequestException('There are already 20 payment proofs saved for this person. Tell your Team Lead.');
    }

    let status: 'hint' | 'linked' | 'conflict' = 'hint';
    let conflictReason: string | null = null;
    let linkedBankCreditId: string | null = null;
    let otherPeople: { subjectType: string; subjectId: string }[] = [];
    if (input.utr) {
      const others = await this.prisma.paymentProof.findMany({ where: { utr: input.utr, NOT: { subjectType, subjectId } } });
      otherPeople = others.map((o) => ({ subjectType: o.subjectType, subjectId: o.subjectId }));
      const credit = await this.prisma.bankCredit.findUnique({
        where: { bankUtr: input.utr },
        select: { id: true, status: true, matchedPayment: { select: { jobSeekerId: true, businessId: true, placement: { select: { businessId: true } } } } },
      });
      if (credit?.status === 'matched') {
        // The bank line is already linked: to this person's payment it is fine, to anyone else's the number is used.
        const owner = credit.matchedPayment ? (credit.matchedPayment.jobSeekerId ? { type: 'job_seeker', id: credit.matchedPayment.jobSeekerId } : { type: 'business', id: credit.matchedPayment.businessId ?? credit.matchedPayment.placement?.businessId ?? '' }) : null;
        if (owner && owner.type === subjectType && owner.id === subjectId) {
          status = 'linked';
          linkedBankCreditId = credit.id;
        } else {
          status = 'conflict';
          conflictReason = 'utr_already_used';
        }
      } else if (others.length > 0) {
        status = 'conflict';
        conflictReason = others.some((o) => o.status === 'linked') ? 'utr_already_used' : 'utr_two_people';
      }
    }

    let created: Proof;
    try {
      created = await this.prisma.paymentProof.create({
        data: {
          subjectType,
          subjectId,
          utr: input.utr,
          utrLast4: input.utrLast4,
          payerNameShown: input.payerNameShown,
          amountPaise: input.amountPaise,
          paidAtShown: input.paidAtShown,
          source: meta.source,
          capturedByStaffId: staffId,
          mediaMessageId: meta.mediaMessageId ?? null,
          payeeNameShown: meta.photo?.payeeNameShown ?? null,
          photoWarnings: meta.photo?.photoWarnings ?? [],
          status,
          linkedBankCreditId,
          conflictReason,
        },
      });
    } catch (error) {
      // Two saves of the same number at the same moment: the second finds the first.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002' && input.utr) {
        const raced = await this.prisma.paymentProof.findFirst({ where: { subjectType, subjectId, utr: input.utr } });
        if (raced) return { proof: this.view(raced), message: this.messageFor(raced), alreadySaved: true };
      }
      throw error;
    }

    await this.audit.log({
      actorId: staffId ?? SYSTEM_ACTOR_ID,
      action: 'payment_proof.saved',
      entityType: 'PaymentProof',
      entityCode: person.code,
      // Only the last 4 digits of the number are kept in the audit log; the name shown on the payer's app is personal data.
      after: { proofId: created.id, subjectType, source: meta.source, utrLast4: input.utrLast4, hasAmount: input.amountPaise !== null, status },
      changedFields: ['status'],
      reason: 'A payment proof is a hint: it never marks anyone paid',
    });

    if (status === 'conflict' && input.utr) {
      // Both people keep their hint but both are marked: Finance decides whose the number is.
      if (conflictReason === 'utr_two_people') {
        await this.prisma.paymentProof.updateMany({ where: { utr: input.utr, status: 'hint' }, data: { status: 'conflict', conflictReason: 'utr_two_people' } });
      }
      await this.raiseConflict(created, conflictReason ?? 'utr_two_people', [{ subjectType, subjectId }, ...otherPeople]);
      const fresh = await this.prisma.paymentProof.findUniqueOrThrow({ where: { id: created.id } });
      return { proof: this.view(fresh), message: MESSAGES.conflict, alreadySaved: false };
    }

    const settled = status === 'hint' ? await this.tryLink(created) : created;
    return { proof: this.view(settled), message: this.messageFor(settled), alreadySaved: false };
  }

  /**
   * The photo of a number that was typed before: it fills what was not known and never changes what was. Sent again after the CEO
   * did not find the money, it is a new question for him (the bank is sometimes late): his old answer stays in the audit log.
   */
  private async addPhoto(mine: Proof, input: ProofInput, mediaMessageId: string | null, photo: PhotoExtras): Promise<Proof> {
    if (mine.status === 'linked') return mine;
    const again = mine.decision === 'not_received';
    return this.prisma.paymentProof.update({
      where: { id: mine.id },
      data: {
        payerNameShown: mine.payerNameShown ?? input.payerNameShown,
        amountPaise: mine.amountPaise ?? input.amountPaise,
        paidAtShown: mine.paidAtShown ?? input.paidAtShown,
        payeeNameShown: mine.payeeNameShown ?? photo.payeeNameShown,
        photoWarnings: photo.photoWarnings,
        mediaMessageId: mediaMessageId ?? mine.mediaMessageId,
        decision: again ? null : undefined,
        decidedAt: again ? null : undefined,
        decidedByStaffId: again ? null : undefined,
        decisionNote: again ? null : undefined,
      },
    });
  }

  /**
   * The CEO saw this money in the bank (owner, 29 Dec 2026). What he read there replaces what the photo said, the bank line goes in
   * the books when it is not there yet, and it is linked the one normal way (autoLinkCreditByUtr). Nothing here marks a payment
   * paid: `paid` is true only when a payment of this person really became succeeded by that bank line; `reason` says why it did not.
   */
  async settleSeenInBank(
    proofId: string,
    seen: { utr: string; amountPaise: number; receivedAt: string },
    actorId: string,
    now: Date,
  ): Promise<{ paid: boolean; reason: string | null; closedDay: string | null }> {
    const proof = await this.prisma.paymentProof.findUniqueOrThrow({ where: { id: proofId } });
    const { subjectType, subjectId } = proof;
    // The same number may stand on another hint of this person (typed in the chat before the photo came): one row per number.
    const twin = await this.prisma.paymentProof.findFirst({ where: { subjectType, subjectId, utr: seen.utr, NOT: { id: proof.id } } });
    if (twin) await this.prisma.paymentProof.update({ where: { id: twin.id }, data: { amountPaise: seen.amountPaise } });
    await this.prisma.paymentProof.update({
      where: { id: proof.id },
      data: { utr: twin ? null : seen.utr, utrLast4: last4Of(seen.utr), amountPaise: seen.amountPaise },
    });

    const inBooks = await this.prisma.bankCredit.findUnique({ where: { bankUtr: seen.utr }, select: { id: true, status: true } });
    let reason: string | null = null;
    let closedDay: string | null = null;
    if (!inBooks) {
      try {
        const added = await this.payments.recordManualBankCredit({ bankUtr: seen.utr, amountPaise: seen.amountPaise, receivedAt: seen.receivedAt }, actorId, now);
        reason = added.match.reason;
        closedDay = added.closedDay;
      } catch (error) {
        // Not taken into the books (the number is on a salary, an expense...): the hint is as it was, so the CEO can correct what he typed.
        await this.prisma.paymentProof.update({ where: { id: proof.id }, data: { utr: proof.utr, utrLast4: proof.utrLast4, amountPaise: proof.amountPaise } });
        if (twin) await this.prisma.paymentProof.update({ where: { id: twin.id }, data: { amountPaise: twin.amountPaise } });
        throw error;
      }
    } else if (inBooks.status === 'unmatched') {
      reason = (await this.payments.autoLinkCreditByUtr(inBooks.id, now))?.reason ?? null;
    } else if (inBooks.status !== 'matched') {
      reason = 'credit_set_aside';
    }

    const credit = await this.prisma.bankCredit.findUnique({
      where: { bankUtr: seen.utr },
      select: { id: true, status: true, matchedPayment: { select: { status: true, jobSeekerId: true, businessId: true, placement: { select: { businessId: true } } } } },
    });
    const payment = credit?.status === 'matched' ? credit.matchedPayment : null;
    const theirs = payment && (subjectType === 'job_seeker' ? payment.jobSeekerId === subjectId : (payment.businessId ?? payment.placement?.businessId) === subjectId);
    if (payment && !theirs) {
      const marked = await this.prisma.paymentProof.update({ where: { id: proof.id }, data: { status: 'conflict', conflictReason: 'utr_already_used' } });
      await this.raiseConflict(marked, 'utr_already_used', [{ subjectType, subjectId }]);
      return { paid: false, reason: 'utr_already_used', closedDay };
    }
    if (credit && payment?.status === 'succeeded') {
      // Also when the line was linked before, or through the other hint with this number.
      await this.prisma.paymentProof.updateMany({ where: { id: { in: [proof.id, ...(twin ? [twin.id] : [])] } }, data: { status: 'linked', linkedBankCreditId: credit.id, conflictReason: null } });
      return { paid: true, reason: null, closedDay };
    }
    return { paid: false, reason, closedDay };
  }

  private messageFor(proof: Proof): string {
    if (proof.status === 'linked') return MESSAGES.linked;
    if (proof.status === 'conflict') return MESSAGES.conflict;
    return proof.utr ? MESSAGES.hint : MESSAGES.lastFour;
  }

  /** The bank credit with this UTR is in the books and not linked: link it (same amount only). Otherwise the proof waits. */
  private async tryLink(proof: Proof): Promise<Proof> {
    if (!proof.utr || proof.status === 'linked' || !UPI_UTR_12.test(proof.utr)) return proof;
    const credit = await this.prisma.bankCredit.findUnique({ where: { bankUtr: proof.utr }, select: { id: true, status: true } });
    if (credit && credit.status === 'unmatched') await this.payments.autoLinkCreditByUtr(credit.id);
    return this.prisma.paymentProof.findUniqueOrThrow({ where: { id: proof.id } });
  }

  private async raiseConflict(proof: Proof, reason: string, people: { subjectType: string; subjectId: string }[]): Promise<void> {
    try {
      const rows = await Promise.all(
        people.map((p) =>
          p.subjectType === 'job_seeker'
            ? this.prisma.jobSeeker.findUnique({ where: { id: p.subjectId }, select: { code: true } })
            : this.prisma.business.findUnique({ where: { id: p.subjectId }, select: { code: true } }),
        ),
      );
      await this.flags.raise({
        kind: 'payment_mismatch',
        subjectType: 'payment_proof',
        // One open flag per number: the second person's proof joins the first one's flag.
        subjectId: proof.utr ?? proof.id,
        details: { by: 'utr', reason, utrLast4: proof.utr ? last4Of(proof.utr) : null, people: rows.filter((r): r is { code: string } => Boolean(r)).map((r) => r.code) },
      });
    } catch (error) {
      this.logger.warn(`The flag for a payment proof conflict was not raised: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * A 12-digit number the person typed in the WhatsApp chat while a payment of theirs is waiting. Saved as a hint (source chat_text)
   * for the chat's person when the chat is linked to exactly one person; skipped when the phone could belong to a job seeker and a
   * business, or to two people, or when no request is waiting (an Aadhaar number typed for the ID check is also 12 digits).
   * Never throws: a fault here must never lose the incoming message.
   */
  async captureFromChat(conversation: { phone: string; subjectType: string | null; subjectId: string | null }, utrs: string[], messageId: string | null): Promise<void> {
    try {
      if (utrs.length !== 1 || !conversation.subjectId) return;
      if (conversation.subjectType !== 'job_seeker' && conversation.subjectType !== 'business') return;
      const subjectType = conversation.subjectType;
      if (await this.phoneIsAmbiguous(conversation.phone)) return;
      const waiting = await this.prisma.payment.count({
        where: {
          status: 'pending',
          method: { not: 'gateway_card' },
          ...(subjectType === 'job_seeker' ? { jobSeekerId: conversation.subjectId } : { OR: [{ businessId: conversation.subjectId }, { placement: { businessId: conversation.subjectId } }] }),
        },
      });
      if (waiting === 0) return;
      await this.capture(null, subjectType, conversation.subjectId, { utr: utrs[0], utrLast4: last4Of(utrs[0]), payerNameShown: null, amountPaise: null, paidAtShown: null }, { source: 'chat_text', mediaMessageId: messageId });
    } catch (error) {
      this.logger.warn(`A UTR typed in a chat was not saved: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** More than one record carries this phone (two job seekers, or a job seeker and a business): not knowing whose, nothing is saved. */
  private async phoneIsAmbiguous(phone: string): Promise<boolean> {
    const digits = phone.replace(/\D/g, '').slice(-10);
    const values = [digits, `+91${digits}`, `91${digits}`];
    const [seekers, businesses] = await Promise.all([
      this.prisma.jobSeeker.count({ where: { anonymisedAt: null, OR: [{ phone: { in: values } }, { whatsappPhone: { in: values } }] } }),
      this.prisma.business.count({ where: { anonymisedAt: null, OR: [{ phone: { in: values } }, { contactWhatsAppPhone: { in: values } }] } }),
    ]);
    return seekers + businesses > 1;
  }

  /** Somebody else with this phone also has a payment waiting: a photo from it cannot say whose payment it shows. */
  async othersWaitOnPhone(phone: string, me: { type: ProofSubjectType; id: string }): Promise<boolean> {
    const digits = phone.replace(/\D/g, '').slice(-10);
    const values = [digits, `+91${digits}`, `91${digits}`];
    const [seekers, businesses] = await Promise.all([
      this.prisma.jobSeeker.findMany({ where: { anonymisedAt: null, OR: [{ phone: { in: values } }, { whatsappPhone: { in: values } }] }, select: { id: true } }),
      this.prisma.business.findMany({ where: { anonymisedAt: null, OR: [{ phone: { in: values } }, { contactWhatsAppPhone: { in: values } }] }, select: { id: true } }),
    ]);
    const others = [
      ...seekers.map((s) => ({ type: 'job_seeker' as const, id: s.id })),
      ...businesses.map((b) => ({ type: 'business' as const, id: b.id })),
    ].filter((p) => p.type !== me.type || p.id !== me.id);
    return others.length > 0 && (await this.waitingRequests(others)).length > 0;
  }

  /** The payments these people were asked for and have not paid, newest first: only requests a bank line can be linked to. */
  async waitingRequests(people: { type: string; id: string }[]): Promise<WaitingRequest[]> {
    const ids = (type: ProofSubjectType) => people.filter((p) => p.type === type).map((p) => p.id);
    const [seekers, businesses] = [ids('job_seeker'), ids('business')];
    const rows = await this.prisma.payment.findMany({
      where: {
        status: 'pending',
        method: { not: 'gateway_card' },
        OR: [
          { type: { in: UTR_LINK_SEEKER_TYPES }, jobSeekerId: { in: seekers } },
          { type: { in: UTR_LINK_BUSINESS_TYPES }, OR: [{ businessId: { in: businesses } }, { placement: { businessId: { in: businesses } } }] },
        ],
      },
      orderBy: { createdAt: 'desc' },
      select: { jobSeekerId: true, businessId: true, amount: true, expectedAmountPaise: true, createdAt: true, placement: { select: { businessId: true } } },
    });
    return rows.map((r) => ({
      personId: (r.jobSeekerId ?? r.businessId ?? r.placement?.businessId) as string,
      amountPaise: r.expectedAmountPaise ?? r.amount,
      askedAt: r.createdAt,
    }));
  }

  /** The pay page's typed number (the old payerUtrHint) joins the proofs, so one list shows everything said about the payment. */
  async capturePayPageHint(payment: { jobSeekerId: string | null; businessId: string | null; placementId?: string | null }, utr: string): Promise<void> {
    try {
      const businessId = payment.businessId ?? (payment.placementId ? (await this.prisma.placement.findUnique({ where: { id: payment.placementId }, select: { businessId: true } }))?.businessId ?? null : null);
      const subject = payment.jobSeekerId ? { type: 'job_seeker' as const, id: payment.jobSeekerId } : businessId ? { type: 'business' as const, id: businessId } : null;
      if (!subject) return;
      await this.capture(null, subject.type, subject.id, { utr, utrLast4: last4Of(utr), payerNameShown: null, amountPaise: null, paidAtShown: null }, { source: 'pay_page' });
    } catch (error) {
      this.logger.warn(`A UTR typed on the pay page was not added to the payment proofs: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
