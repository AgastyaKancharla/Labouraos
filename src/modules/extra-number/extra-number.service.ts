import { ConflictException, ForbiddenException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { codedError } from '../../common/http/coded-error';
import { noCodeProofOn } from '../../common/number-proof/no-code-proof';
import type { ExtraNumberSubjectType } from '../../common/phone/extra-contact-numbers';
import { mobileLookupValues, phoneLast4, requireIndianMobile, sameIndianMobile } from '../../common/phone/indian-mobile';
import { shownNumber } from '../../common/phone/shown-number';
import { PrismaService } from '../../common/prisma/prisma.service';
import { encryptCallRoutingPhone } from '../staff/call-routing-key';
import { BusinessJourneyService } from '../business-journey/business-journey.service';
import { ConsentLinkService } from '../consent/consent-link.service';
import { FirstHireService } from '../first-hire/first-hire.service';
import { linkChannel, LINK_SENDING_ROLES } from '../message/link-channel';
import { saveNumberFirst } from '../pay-links/own-number';
import {
  EXTRA_NUMBER_RELATIONS,
  MAX_EXTRA_NUMBERS,
  optionalUseFor,
  requireExtraNumberName,
  requireExtraNumberRelation,
  requireOtherNumberPurpose,
} from './extra-number.rules';

export interface ExtraNumberActor {
  id: string;
  role: string;
}

interface RecordRef {
  subjectType: ExtraNumberSubjectType;
  id: string;
  code: string;
  city: string;
  /** The numbers the record already holds: its main phone, WhatsApp number and (business) additional contact. */
  ownNumbers: string[];
  mainPhone: string;
}

/** What a screen gets for one extra number (`phone` is the whole number for the roles that see whole numbers; the masking interceptor cuts it for any other). */
export interface ExtraNumberView {
  id: string;
  name: string;
  relation: string;
  useFor: string | null;
  phone: string;
  phoneLast4: string;
  createdAt: Date;
}

const LABEL: Record<ExtraNumberSubjectType, string> = { business: 'business', job_seeker: 'job seeker' };
const PURPOSE_LABEL: Record<string, string> = {
  registration: 'registration link',
  payment: 'payment link',
  agreement: 'agreement link',
};

/**
 * Extra numbers and "send to another number" (owner, 21 Dec 2026).
 *
 * - Up to 3 extra numbers per business and per job seeker, each with a name and who it is (manager / partner / staff /
 *   other; family / friend / other). Never the record's own number twice, never more than 3 (checked here, under a lock).
 * - A call or chat from one of them is recognised as that record (src/common/phone/extra-contact-numbers.ts).
 * - "Send to another number": the same link the usual button sends, ONCE, to a saved extra number or a typed one. The
 *   record's main phone and WhatsApp number never change; later links, reminders and messages keep going to the usual
 *   number. Every refusal of the usual send still applies (it is the same call underneath). The person's other live links
 *   are never cancelled by it (an SMS send to his usual number would have; this one leaves them working).
 * - Every add, change, remove and send is audited with the last 4 digits only.
 */
@Injectable()
export class ExtraNumberService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly consentLinks: ConsentLinkService,
    private readonly firstHire: FirstHireService,
    private readonly journey: BusinessJourneyService,
  ) {}

  private async record(subjectType: ExtraNumberSubjectType, ref: string): Promise<RecordRef> {
    if (subjectType === 'job_seeker') {
      const row =
        (await this.prisma.jobSeeker.findUnique({ where: { id: ref }, select: { id: true, code: true, city: true, phone: true, whatsappPhone: true, anonymisedAt: true } })) ??
        (await this.prisma.jobSeeker.findUnique({ where: { code: ref }, select: { id: true, code: true, city: true, phone: true, whatsappPhone: true, anonymisedAt: true } }));
      if (!row) throw new NotFoundException(`Job seeker '${ref}' not found`);
      if (row.anonymisedAt) throw new ConflictException('This record was anonymised: nothing can be added or sent.');
      return { subjectType, id: row.id, code: row.code, city: row.city, mainPhone: row.phone, ownNumbers: [row.phone, row.whatsappPhone].filter((p): p is string => Boolean(p)) };
    }
    const select = { id: true, code: true, city: true, phone: true, contactWhatsAppPhone: true, additionalContactPhone: true, anonymisedAt: true } as const;
    const row = (await this.prisma.business.findUnique({ where: { id: ref }, select })) ?? (await this.prisma.business.findUnique({ where: { code: ref }, select }));
    if (!row) throw new NotFoundException(`Business '${ref}' not found`);
    if (row.anonymisedAt) throw new ConflictException('This record was anonymised: nothing can be added or sent.');
    return {
      subjectType,
      id: row.id,
      code: row.code,
      city: row.city,
      mainPhone: row.phone,
      ownNumbers: [row.phone, row.contactWhatsAppPhone, row.additionalContactPhone].filter((p): p is string => Boolean(p)),
    };
  }

  private view(row: { id: string; name: string; relation: string; useFor?: string | null; phone: string; createdAt: Date }): ExtraNumberView {
    return { id: row.id, name: row.name, relation: row.relation, useFor: row.useFor ?? null, phone: shownNumber(row.phone), phoneLast4: phoneLast4(row.phone), createdAt: row.createdAt };
  }

  async list(subjectType: ExtraNumberSubjectType, ref: string) {
    const rec = await this.record(subjectType, ref);
    const rows = await this.prisma.extraContactNumber.findMany({ where: { subjectType, subjectId: rec.id }, orderBy: { createdAt: 'asc' } });
    return { subjectType, subjectId: rec.id, code: rec.code, max: MAX_EXTRA_NUMBERS, relations: EXTRA_NUMBER_RELATIONS[subjectType], numbers: rows.map((r) => this.view(r)) };
  }

  /** Refuses a number the record already holds (main, WhatsApp, additional contact) or as another extra number. */
  private async assertNewNumber(rec: RecordRef, phone: string, exceptId: string | null, db: Prisma.TransactionClient | PrismaService = this.prisma) {
    if (rec.ownNumbers.some((own) => sameIndianMobile(own, phone))) {
      throw codedError(HttpStatus.CONFLICT, 'NUMBER_ALREADY_ON_RECORD', sameIndianMobile(rec.mainPhone, phone)
        ? 'That is the main number of this record already.'
        : 'That number is already saved on this record (WhatsApp or contact number).');
    }
    const twin = await db.extraContactNumber.findFirst({
      where: { subjectType: rec.subjectType, subjectId: rec.id, phone: { in: mobileLookupValues(phone) }, ...(exceptId ? { id: { not: exceptId } } : {}) },
      select: { id: true },
    });
    if (twin) throw codedError(HttpStatus.CONFLICT, 'EXTRA_NUMBER_DUPLICATE', 'That number is already one of the extra numbers.');
  }

  private lockKey(rec: RecordRef): string {
    return `extra-numbers:${rec.subjectType}:${rec.id}`;
  }

  async add(actor: ExtraNumberActor, subjectType: ExtraNumberSubjectType, ref: string, body: { phone?: unknown; name?: unknown; relation?: unknown; useFor?: unknown }) {
    const rec = await this.record(subjectType, ref);
    const created = await this.addToRecord(actor, rec, body);
    return this.view(created);
  }

  private async addToRecord(actor: ExtraNumberActor, rec: RecordRef, body: { phone?: unknown; name?: unknown; relation?: unknown; useFor?: unknown }) {
    const phone = requireIndianMobile(body?.phone, 'phone');
    const name = requireExtraNumberName(body?.name);
    const relation = requireExtraNumberRelation(rec.subjectType, body?.relation);
    const useFor = optionalUseFor(body?.useFor) ?? null;
    const prepared = await this.audit.prepare();
    try {
      return await this.prisma.$transaction(async (tx) => {
        // Two adds at the same moment cannot both take the last of the 3 places.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${this.lockKey(rec)}))`;
        await this.assertNewNumber(rec, phone, null, tx);
        const count = await tx.extraContactNumber.count({ where: { subjectType: rec.subjectType, subjectId: rec.id } });
        if (count >= MAX_EXTRA_NUMBERS) {
          throw codedError(HttpStatus.CONFLICT, 'EXTRA_NUMBERS_FULL', `A ${LABEL[rec.subjectType]} keeps at most ${MAX_EXTRA_NUMBERS} extra numbers. Remove one first.`);
        }
        const row = await tx.extraContactNumber.create({
          data: { subjectType: rec.subjectType, subjectId: rec.id, phone, name, relation, useFor, createdByStaffId: actor.id, updatedByStaffId: actor.id },
        });
        await this.audit.log({
          actorId: actor.id,
          action: `${rec.subjectType}.extra_number_added`,
          entityType: rec.subjectType,
          entityCode: rec.code,
          city: rec.city,
          after: { extraNumberId: row.id, relation, useFor, phoneLast4: phoneLast4(phone), count: count + 1 },
          changedFields: ['extraNumbers'],
          reason: `Extra number added (${relation})`,
        }, tx, prepared);
        return row;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw codedError(HttpStatus.CONFLICT, 'EXTRA_NUMBER_DUPLICATE', 'That number is already one of the extra numbers.');
      }
      throw error;
    }
  }

  async update(actor: ExtraNumberActor, subjectType: ExtraNumberSubjectType, ref: string, numberId: string, body: { phone?: unknown; name?: unknown; relation?: unknown; useFor?: unknown }) {
    const rec = await this.record(subjectType, ref);
    const existing = await this.prisma.extraContactNumber.findFirst({ where: { id: numberId, subjectType, subjectId: rec.id } });
    if (!existing) throw new NotFoundException('That extra number is not saved on this record');
    const phone = body?.phone !== undefined ? requireIndianMobile(body.phone, 'phone') : existing.phone;
    const name = body?.name !== undefined ? requireExtraNumberName(body.name) : existing.name;
    const relation = body?.relation !== undefined ? requireExtraNumberRelation(subjectType, body.relation) : existing.relation;
    const useForIn = optionalUseFor(body?.useFor);
    const useFor = useForIn === undefined ? existing.useFor : useForIn;
    const changed = [
      ...(phone !== existing.phone ? ['phone'] : []),
      ...(name !== existing.name ? ['name'] : []),
      ...(relation !== existing.relation ? ['relation'] : []),
      ...(useFor !== existing.useFor ? ['useFor'] : []),
    ];
    if (changed.length === 0) return this.view(existing);
    const prepared = await this.audit.prepare();
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${this.lockKey(rec)}))`;
        if (phone !== existing.phone) await this.assertNewNumber(rec, phone, existing.id, tx);
        const saved = await tx.extraContactNumber.update({ where: { id: existing.id }, data: { phone, name, relation, useFor, updatedByStaffId: actor.id } });
        await this.audit.log({
          actorId: actor.id,
          action: `${subjectType}.extra_number_changed`,
          entityType: subjectType,
          entityCode: rec.code,
          city: rec.city,
          before: { extraNumberId: existing.id, relation: existing.relation, phoneLast4: phoneLast4(existing.phone) },
          after: { extraNumberId: existing.id, relation, useFor, phoneLast4: phoneLast4(phone) },
          changedFields: changed.map((f) => `extraNumber.${f}`),
          reason: `Extra number changed (${changed.join(', ')})`,
        }, tx, prepared);
        return saved;
      });
      return this.view(row);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw codedError(HttpStatus.CONFLICT, 'EXTRA_NUMBER_DUPLICATE', 'That number is already one of the extra numbers.');
      }
      throw error;
    }
  }

  async remove(actor: ExtraNumberActor, subjectType: ExtraNumberSubjectType, ref: string, numberId: string) {
    const rec = await this.record(subjectType, ref);
    const existing = await this.prisma.extraContactNumber.findFirst({ where: { id: numberId, subjectType, subjectId: rec.id } });
    if (!existing) throw new NotFoundException('That extra number is not saved on this record');
    const prepared = await this.audit.prepare();
    await this.prisma.$transaction(async (tx) => {
      await tx.extraContactNumber.deleteMany({ where: { id: existing.id, subjectType, subjectId: rec.id } });
      await this.audit.log({
        actorId: actor.id,
        action: `${subjectType}.extra_number_removed`,
        entityType: subjectType,
        entityCode: rec.code,
        city: rec.city,
        before: { extraNumberId: existing.id, relation: existing.relation, phoneLast4: phoneLast4(existing.phone) },
        changedFields: ['extraNumbers'],
        reason: `Extra number removed (${existing.relation})`,
      }, tx, prepared);
    });
    return { removed: true, id: existing.id };
  }

  /**
   * "Send to another number" (owner, 21 Dec 2026: "a button in their profile so that we can add a new number and send it";
   * "Only this one send"). `extraNumberId` picks a saved extra number; `phone` is a typed one, saved as an extra number too
   * when `save` carries its name and relation. The link is made and sent by the same service call as the usual button, with
   * only the recipient changed, so every refusal (already paid, under 18, waiting for trade, do not call, the agreement
   * link limit, journey finished, …) is the same.
   */
  async sendToOtherNumber(
    actor: ExtraNumberActor,
    subjectType: ExtraNumberSubjectType,
    ref: string,
    body: { purpose?: unknown; extraNumberId?: unknown; phone?: unknown; save?: unknown; channel?: unknown },
  ) {
    const rec = await this.record(subjectType, ref);
    const purpose = requireOtherNumberPurpose(subjectType, body?.purpose);
    const channel = linkChannel(body?.channel) ?? 'whatsapp';
    if (subjectType === 'job_seeker' && !(LINK_SENDING_ROLES as readonly string[]).includes(actor.role)) {
      throw new ForbiddenException('Links to a job seeker are sent by the agents.');
    }
    if (subjectType === 'business' && purpose === 'payment' && ![...LINK_SENDING_ROLES, 'ceo'].includes(actor.role)) {
      throw new ForbiddenException('The payment link is sent by the agents or the CEO.');
    }

    // Which number: a saved extra number of THIS record, or a typed one.
    let phone: string;
    let extraNumberId: string | null = null;
    let savedNew = false;
    if (typeof body?.extraNumberId === 'string' && body.extraNumberId) {
      const extra = await this.prisma.extraContactNumber.findFirst({ where: { id: body.extraNumberId, subjectType, subjectId: rec.id } });
      if (!extra) throw new NotFoundException('That extra number is not saved on this record');
      phone = extra.phone;
      extraNumberId = extra.id;
    } else {
      phone = requireIndianMobile(body?.phone, 'phone');
      if (rec.ownNumbers.some((own) => sameIndianMobile(own, phone))) {
        throw codedError(HttpStatus.CONFLICT, 'NUMBER_ALREADY_ON_RECORD', 'That number is already on this record: use the usual send button.');
      }
      const known = await this.prisma.extraContactNumber.findFirst({ where: { subjectType, subjectId: rec.id, phone: { in: mobileLookupValues(phone) } } });
      if (known) {
        extraNumberId = known.id;
      } else if (body?.save && typeof body.save === 'object') {
        const save = body.save as { name?: unknown; relation?: unknown };
        const created = await this.addToRecord(actor, rec, { phone, name: save.name, relation: save.relation });
        extraNumberId = created.id;
        savedNew = true;
      } else {
        // Owner, 28 Dec 2026: a link goes only to a number saved on the record.
        throw saveNumberFirst();
      }
    }

    const sent = await this.sendLink(actor, rec, purpose, channel, phone);
    const prepared = await this.audit.prepare();
    await this.prisma.$transaction(async (tx) => {
      await tx.otherNumberSend.create({
        data: {
          subjectType,
          subjectId: rec.id,
          purpose,
          // Sealed at rest like the number on the link row itself (readPublicLinkPhone reads it back).
          phone: encryptCallRoutingPhone(phone),
          phoneLast4: phoneLast4(phone),
          extraNumberId,
          channel,
          sentBy: sent.sentBy,
          linkId: sent.linkId,
          paymentId: sent.paymentId,
          staffId: actor.id,
        },
      });
      await this.audit.log({
        actorId: actor.id,
        action: `${subjectType}.link_sent_to_other_number`,
        entityType: subjectType,
        entityCode: rec.code,
        city: rec.city,
        after: { purpose, channel, sentBy: sent.sentBy, phoneLast4: phoneLast4(phone), extraNumberId, savedAsExtraNumber: savedNew, linkId: sent.linkId, paymentId: sent.paymentId },
        changedFields: [],
        reason: `${PURPOSE_LABEL[purpose] ?? purpose} sent once to another number (the record's numbers are unchanged)`,
      }, tx, prepared);
    });
    return {
      purpose,
      sentBy: sent.sentBy,
      sentToPhone: shownNumber(phone),
      sentToPhoneLast4: phoneLast4(phone),
      extraNumberId,
      savedAsExtraNumber: savedNew,
      expiresAt: sent.expiresAt,
      // Nothing of his usual number changed, and his other live links keep working.
      recordNumbersChanged: false,
      otherLinksKept: true,
      // A link page (not the pay page) asks for a code: with NO_CODE_PROOF off it goes to the record's main phone.
      codeGoesToMainPhone: purpose !== 'payment' || subjectType === 'job_seeker' ? !noCodeProofOn() : false,
    };
  }

  private async sendLink(
    actor: ExtraNumberActor,
    rec: RecordRef,
    purpose: string,
    channel: 'whatsapp' | 'sms',
    phone: string,
  ): Promise<{ sentBy: 'whatsapp' | 'sms' | null; linkId: string | null; paymentId: string | null; expiresAt: Date | null }> {
    const extras = { channel, sentByStaffId: actor.id, recipientPhone: phone, revokeOthers: false } as const;
    if (rec.subjectType === 'job_seeker') {
      // Owner, 22 Dec 2026: the call centre's payment link asks for the Rs 99; a field agent's for the Rs 499.
      const issued = purpose === 'payment'
        ? await this.consentLinks.createPaymentLink(rec.id, { ...extras, firstPayment: actor.role !== 'field_agent' })
        // The usual registration send: free for the call centre, the payment inside for a field agent.
        : await this.consentLinks.createLink(rec.id, { ...extras, registrationOnly: actor.role !== 'field_agent' });
      return { sentBy: issued.sentBy, linkId: issued.linkId, paymentId: null, expiresAt: issued.expiresAt };
    }
    if (purpose === 'agreement') {
      // The same rule as "Send agreement link" / "Resend link": nothing to send once the owner finished every step.
      const view = await this.journey.agentView(rec.id);
      if (!view.canResend) throw codedError(HttpStatus.CONFLICT, 'JOURNEY_ALREADY_DONE', 'The owner has finished every step. Nothing to send.');
      const earlier = await this.prisma.publicLink.count({ where: { purpose: 'business_agreement', subjectType: 'business', subjectId: rec.id } });
      const onboardingOnly = earlier > 0 ? await this.consentLinks.latestAgreementLinkIsOnboardingOnly(rec.id) : actor.role !== 'field_agent';
      const issued = await this.consentLinks.createAgreementLink(rec.id, actor.id, undefined, { channel, sentByStaffId: actor.id, recipientPhone: phone, onboardingOnly });
      return { sentBy: issued.sentBy, linkId: issued.linkId, paymentId: null, expiresAt: issued.expiresAt };
    }
    const request = await this.firstHire.requestPayment(rec.id, actor, channel, new Date(), phone);
    const payment = await this.prisma.payment.findUnique({ where: { code: request.paymentCode }, select: { id: true } });
    return { sentBy: request.sentBy, linkId: null, paymentId: payment?.id ?? null, expiresAt: null };
  }
}
