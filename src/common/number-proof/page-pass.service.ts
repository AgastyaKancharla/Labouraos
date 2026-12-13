/* eslint-disable @typescript-eslint/no-unused-vars -- skeleton: bodies are built in the next commit of PR A1 */
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NumberProofService } from './number-proof.service';
import type { NoCodeGate } from './no-code-proof';
import type { PagePassAnswer, ProofSubject } from './number-proof.types';

/** SKELETON (PR A1): signatures only; the body arrives in the next commit of the same PR. */
const NOT_BUILT = 'page pass is a skeleton: this body is built in the next commit of PR A1';

/** At most this many browsers hold a pass for one link (WhatsApp's own browser, then Chrome). */
export const MAX_BROWSERS_PER_LINK = 2;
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
  /** The pass this browser sent back in the x-page-pass header, if it has one. */
  pass?: string | null;
  ipHash?: string | null;
  userAgent?: string | null;
  now?: Date;
}

/**
 * (4) The page-pass gate of a link page. It opens only when the link is secret and unexpired (the caller already loaded it),
 * a number proof is on file for the number the link went to, and at most 2 browsers hold a pass. With the link_page gate off it
 * answers `not_used` and the page keeps its own code.
 */
@Injectable()
export class PagePassService {
  constructor(
    protected readonly prisma: PrismaService,
    protected readonly proofs: NumberProofService,
  ) {}

  async admit(_input: AdmitInput): Promise<PagePassAnswer> {
    throw new Error(NOT_BUILT);
  }
}
