import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { OtpService } from '../../common/otp/otp.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  cleanDraftData,
  DraftKind,
  draftCheckHolds,
  draftExpiryCutoff,
  draftMobile,
  DRAFT_OTP_PREFIX,
  isDraftKind,
  MAX_DRAFT_BYTES,
  sameMobile,
} from './registration-draft.rules';

/** The banner and Resume: one row per unfinished form of this agent. */
export interface DraftView {
  id: string;
  kind: DraftKind;
  slot: string;
  name: string | null;
  phone: string | null;
  /** The mobile was checked by OTP on this draft (and has not changed since). */
  phoneVerified: boolean;
  data: Prisma.JsonValue;
  updatedAt: Date;
}

type DraftRow = { id: string; kind: string; slot: string; name: string | null; phone: string | null; verifiedPhone: string | null; verifiedAt: Date | null; data: Prisma.JsonValue; updatedAt: Date };

const BAD_KIND = 'kind must be job_seeker, business or referral';

/** The draft's own id as the console made it; anything else is the single "" slot of an older console. */
function draftSlot(value: unknown): string {
  return typeof value === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(value) ? value : '';
}

/**
 * Unfinished registrations (Master Guide rev 204, 21 Nov): the call agent's
 * job seeker, business and referral partner forms, saved on the server as
 * they type. Every read and write is of the caller's own drafts only (by
 * staff id from the sign-in); nobody else — no other agent, Team Lead,
 * Manager or the CEO — has a way to read them.
 */
@Injectable()
export class RegistrationDraftService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly otp: OtpService,
  ) {}

  /** The clock (tests move it). */
  protected now(): Date {
    return new Date();
  }

  private view(row: DraftRow): DraftView {
    return {
      id: row.id,
      kind: row.kind as DraftKind,
      slot: row.slot,
      name: row.name,
      phone: row.phone,
      phoneVerified: draftCheckHolds(row, row.phone ?? '', this.now()),
      data: row.data,
      updatedAt: row.updatedAt,
    };
  }

  async mine(staffId: string): Promise<DraftView[]> {
    const rows = await this.prisma.registrationDraft.findMany({
      where: { staffId, updatedAt: { gte: draftExpiryCutoff(this.now()) } },
      orderBy: { updatedAt: 'desc' },
    });
    return rows.map((row) => this.view(row));
  }

  /**
   * Saves the form as it stands. `otpRequestId` (kept in the console's memory
   * only) marks the number checked when that code was verified for it; a draft
   * keeps that check while the number stays the same, and loses it when the
   * number changes.
   *
   * `createOnly` (owner, 17 Dec 2026: a waiting draft is kept when a new registration starts): the first save of a new
   * form only creates the draft; when one is already waiting it answers 409 `draft_exists` and changes nothing, so a
   * new form (or a prefill) can never replace a draft saved earlier, from this browser or another one.
   */
  async save(staffId: string, body: { kind?: unknown; data?: unknown; name?: unknown; mobile?: unknown; otpRequestId?: unknown; createOnly?: unknown; slot?: unknown }): Promise<DraftView> {
    if (!isDraftKind(body?.kind)) throw new BadRequestException(BAD_KIND);
    const kind = body.kind;
    const slot = draftSlot(body.slot);
    // Vacancy drafts came with the many-drafts console: they always name their slot.
    if (kind === 'vacancy' && !slot) throw new BadRequestException(BAD_KIND);
    if (!body.data || typeof body.data !== 'object' || Array.isArray(body.data)) throw new BadRequestException('data must be the form');
    const data = cleanDraftData(body.data) ?? {};
    if (Buffer.byteLength(JSON.stringify(data), 'utf8') > MAX_DRAFT_BYTES) throw new BadRequestException('The form is too large to save');
    const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 120) : null;
    const phone = draftMobile(body.mobile);
    const now = this.now();
    const existing = await this.prisma.registrationDraft.findUnique({ where: { staffId_kind_slot: { staffId, kind, slot } } });
    let verifiedPhone: string | null = null;
    let verifiedAt: Date | null = null;
    const requestId = typeof body.otpRequestId === 'string' ? body.otpRequestId : '';
    if (phone && requestId && !requestId.startsWith(DRAFT_OTP_PREFIX) && (await this.otp.isVerified(requestId, phone))) {
      verifiedPhone = phone;
      verifiedAt = now;
    } else if (phone && existing && draftCheckHolds(existing, phone, now)) {
      verifiedPhone = existing.verifiedPhone;
      verifiedAt = existing.verifiedAt;
    }
    const draftExists = () => new ConflictException({ statusCode: 409, code: 'draft_exists', message: 'An unfinished registration is waiting. It is kept; this form is not saved over it.' });
    if (body.createOnly === true) {
      // A draft past its keeping time is already hidden from the banner (mine()): it does not count as waiting (review on #463).
      if (existing && existing.updatedAt < draftExpiryCutoff(now)) {
        await this.prisma.registrationDraft.deleteMany({ where: { id: existing.id, updatedAt: existing.updatedAt } });
      } else if (existing) throw draftExists();
      try {
        const created = await this.prisma.registrationDraft.create({ data: { staffId, kind, slot, name, phone, verifiedPhone, verifiedAt, data } });
        return this.view(created);
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw draftExists();
        throw e;
      }
    }
    const row = await this.prisma.registrationDraft.upsert({
      where: { staffId_kind_slot: { staffId, kind, slot } },
      create: { staffId, kind, slot, name, phone, verifiedPhone, verifiedAt, data },
      update: { name, phone, verifiedPhone, verifiedAt, data },
    });
    return this.view(row);
  }

  async discard(staffId: string, kind: unknown, slot?: unknown): Promise<{ deleted: number }> {
    if (!isDraftKind(kind)) throw new BadRequestException(BAD_KIND);
    const { count } = await this.prisma.registrationDraft.deleteMany({ where: { staffId, kind, slot: draftSlot(slot) } });
    return { deleted: count };
  }
}

/** The agent's draft of this kind that keeps an OTP check for this very number, if any. */
async function checkedDraft(prisma: Pick<PrismaService, 'registrationDraft'>, actorId: string, kind: DraftKind, phone: string, now: Date) {
  const drafts = await prisma.registrationDraft.findMany({ where: { staffId: actorId, kind, verifiedPhone: { not: null } } });
  return drafts.find((draft) => draftCheckHolds(draft, phone, now)) ?? null;
}

/**
 * For the create routes: is `otpRequestId` "draft:<kind>" and does one of the
 * caller's own drafts of that kind keep an OTP check for this very number?
 */
export async function draftPhoneCheckHolds(
  prisma: Pick<PrismaService, 'registrationDraft'>,
  actorId: string,
  otpRequestId: unknown,
  kind: DraftKind,
  phone: string,
  now: Date = new Date(),
): Promise<boolean> {
  if (typeof otpRequestId !== 'string' || otpRequestId !== `${DRAFT_OTP_PREFIX}${kind}`) return false;
  return (await checkedDraft(prisma, actorId, kind, phone, now)) !== null;
}

/**
 * Uses the draft's OTP check up, once: the draft is deleted (the registration
 * is being submitted). False when it was already used or no longer matches.
 */
export async function consumeDraftPhoneCheck(
  prisma: Pick<PrismaService, 'registrationDraft'>,
  actorId: string,
  kind: DraftKind,
  phone: string,
  now: Date = new Date(),
): Promise<boolean> {
  const draft = await checkedDraft(prisma, actorId, kind, phone, now);
  if (!draft) return false;
  const { count } = await prisma.registrationDraft.deleteMany({
    where: { id: draft.id, staffId: actorId, kind, verifiedPhone: draft.verifiedPhone },
  });
  return count === 1;
}

/**
 * After a registration is saved, an older console's single draft of that kind goes (best effort). A current console
 * discards the exact draft it submitted itself; the agent's other drafts stay.
 */
export async function clearDraftAfterSubmit(prisma: Pick<PrismaService, 'registrationDraft'>, actorId: string | null | undefined, kind: DraftKind): Promise<void> {
  if (!actorId) return;
  // Best effort: the registration is already saved; a failed clean-up never fails it (the nightly job catches it).
  try {
    await prisma.registrationDraft.deleteMany({ where: { staffId: actorId, kind, slot: '' } });
  } catch {
    /* the 7-day cleanup removes it */
  }
}

export { sameMobile };
