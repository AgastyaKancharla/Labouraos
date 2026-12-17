import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { noCodeGateOn, whatsappDisplayNumber } from './no-code-proof';
import type { NoCodeGate } from './no-code-proof';
import { NumberProofService } from './number-proof.service';
import type { PagePassAnswer, ProofSubject, ProofStatus } from './number-proof.types';

/**
 * At most this many browsers hold a pass for one link. Owner, 18 Dec 2026: a link opened once in WhatsApp's own browser and
 * once in Chrome must never say "already opened on other phones" (was 2; the page also keeps its pass across tabs now).
 */
export const MAX_BROWSERS_PER_LINK = 4;
/** The header the browser sends on every page request, carrying the pass it was given (lower case, as Express reads it). */
export const PAGE_PASS_HEADER = 'x-page-pass';
/** The gates a link page can be admitted at (the NO_CODE_GATES names that belong to pages). */
export type PageGate = Extract<NoCodeGate, 'link_page' | 'agreement' | 'partner' | 'vacancy'>;

/**
 * The gate of each link page, by what the page is for (owner brief, 13 Dec 2026): job seeker registration -> link_page,
 * business agreement -> agreement, referral partner terms -> partner, vacancy confirm page -> vacancy.
 * Keyed by the PublicLinkPurpose value. Purposes that always keep their code (payout_details, payment_only: the
 * other-payer page) are not listed: they have no gate.
 */
export const PAGE_GATE_BY_PURPOSE: Readonly<Record<string, PageGate>> = {
  registration: 'link_page',
  business_agreement: 'agreement',
  referral_registration: 'partner',
  vacancy_confirm: 'vacancy',
};

/** The page waits this long between two checks of the proof. */
export const PAGE_CHECK_EVERY_MS = 5000;
/** The device text kept with a pass (the browser's own description). */
export const PAGE_DEVICE_MAX_CHARS = 200;

export interface AdmitInput extends ProofSubject {
  /** PublicLink id. */
  linkId: string;
  /**
   * What the page is for (PAGE_GATE_BY_PURPOSE). With NO_CODE_GATES naming other gates only, this page answers `not_used` and
   * keeps its code. A vacancy link is admitted with subjectType 'business' and gate 'vacancy'.
   */
  gate: PageGate;
  /** The number the link was sent to (the link row's own phone). */
  linkPhone: string;
  /** The record's main phone, when the link went to a separate WhatsApp number (a recorded call on the main phone counts then). */
  mainPhone?: string;
  /** The pass this browser sent back in the x-page-pass header, if it has one. */
  pass?: string | null;
  ipHash?: string | null;
  userAgent?: string | null;
  now?: Date;
}

export interface AdmitResult extends PagePassAnswer {
  /** The proof behind an open page: its method and reference are what a tick saves. Never sent to the browser. */
  proofStatus?: ProofStatus;
}

function passHash(linkId: string, pass: string): string {
  return createHash('sha256').update(`laboura-page-pass:${linkId}:${pass}`).digest('hex');
}

/**
 * (4) The page-pass gate of a link page. It opens only when the link is secret and unexpired (the caller already loaded it),
 * a number proof is on file for the number the link went to, and at most 2 browsers hold a pass. With the gate off it
 * answers `not_used` and the page keeps its own code. Never shows anything personal without a proof.
 */
@Injectable()
export class PagePassService {
  constructor(
    protected readonly prisma: PrismaService,
    protected readonly proofs: NumberProofService,
  ) {}

  /** The answer for the page's status call: `pageGate` is `{ state, pass? }` (the server-side proof status stays out of it). */
  async admit(input: AdmitInput): Promise<PagePassAnswer> {
    const { state, pass } = await this.admitWithProof(input);
    const whatsappNumber = state === 'send_hi' ? whatsappDisplayNumber() : null;
    return { state, ...(pass ? { pass } : {}), ...(whatsappNumber ? { whatsappNumber } : {}) };
  }

  /** Like `admit`, plus the proof behind an open page (for the tick save). */
  async admitWithProof(input: AdmitInput): Promise<AdmitResult> {
    if (!noCodeGateOn(input.gate)) return { state: 'not_used' };
    const now = input.now ?? new Date();
    const status = await this.proofs.proofOnFile({
      subjectType: input.subjectType,
      subjectId: input.subjectId,
      linkPhone: input.linkPhone,
      mainPhone: input.mainPhone,
      now,
    });
    // No proof, nothing opens: not even for a browser that holds a pass.
    if (!status.proved) return { state: 'send_hi', proofStatus: status };
    // The proof is saved against the record, so the page keeps opening for 48 hours after the "Hi".
    await this.proofs.linkRow(status.proof, { subjectType: input.subjectType, subjectId: input.subjectId });

    return { ...(await this.issuePass(input)), proofStatus: status } as AdmitResult;
  }

  /**
   * NUMBER_CHECK=off (owner, 17 Dec 2026): the page opens without any proof. The pass rules stay (a link opens on at
   * most a few phones), so a forwarded link still cannot be opened by everybody.
   */
  async admitWithoutProof(input: AdmitInput): Promise<AdmitResult> {
    if (!noCodeGateOn(input.gate)) return { state: 'not_used' };
    return this.issuePass(input);
  }

  private async issuePass(input: AdmitInput): Promise<AdmitResult> {
    const offered = typeof input.pass === 'string' && input.pass.length > 0 && input.pass.length <= 200 ? passHash(input.linkId, input.pass) : null;
    return this.prisma.$transaction(async (tx) => {
      // Two first opens at the same moment (a tap that loads twice) must not both take the last place.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`page-pass:${input.linkId}`}))`;
      const held = await tx.publicLinkPass.findMany({ where: { linkId: input.linkId }, select: { passHash: true } });
      if (offered && held.some((h) => h.passHash === offered)) return { state: 'open' as const };
      if (held.length >= MAX_BROWSERS_PER_LINK) return { state: 'too_many_browsers' as const };
      const fresh = randomBytes(32).toString('hex');
      await tx.publicLinkPass.create({
        data: {
          linkId: input.linkId,
          passHash: passHash(input.linkId, fresh),
          ipHash: input.ipHash ?? null,
          device: input.userAgent ? input.userAgent.slice(0, PAGE_DEVICE_MAX_CHARS) : null,
        },
      });
      return { state: 'open' as const, pass: fresh };
    });
  }

  /** True when this pass was issued for this link (for routes that act, not only show: a tick, Submit). */
  async holdsPass(linkId: string, pass: string | null | undefined): Promise<boolean> {
    if (typeof pass !== 'string' || !pass || pass.length > 200) return false;
    const found = await this.prisma.publicLinkPass.findUnique({
      where: { linkId_passHash: { linkId, passHash: passHash(linkId, pass) } },
      select: { id: true },
    });
    return Boolean(found);
  }
}
