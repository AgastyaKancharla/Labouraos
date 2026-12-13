import { HttpStatus, Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { codedError } from '../http/coded-error';
import { OtpService } from '../otp/otp.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  linkTargetPhone,
  noCodeGateOn,
  NumberProofService,
  PagePassService,
  PROOF_LABELS,
  proofLabel,
  type NoCodeGate,
  type PagePassState,
  type ProofMethod,
  type ProofSubjectType,
} from '../number-proof';

/**
 * The page gate of a link page (NO_CODE_PROOF, owner decision 13 Dec 2026). One place that answers "may this browser
 * open this link page, and what proves the number" for the registration, agreement, partner and vacancy pages.
 *
 *   gate off  -> `not_used`: the caller runs its own code check exactly as before.
 *   gate on   -> PagePassService.admit (secret link, proof on file for the number the link went to, at most 2 browsers).
 *
 * The HTTP contract with the pages: the browser sends the header `x-page-pass` with every request; the status answer
 * carries `pageGate: { state, pass? }` (a pass only when a new one was just issued).
 */
export const PAGE_PASS_HEADER = 'x-page-pass';
/** The device text kept with a tick, cut short like the page pass's own. */
export const TICK_DEVICE_MAX_LENGTH = 200;

/** The link page kinds and the gate each belongs to (NO_CODE_GATES names). */
export type PageGateKind = Extract<NoCodeGate, 'link_page' | 'agreement' | 'partner' | 'vacancy'>;

/** The link row fields the gate needs. `phone` is the number the link was sent to. */
export interface PageGateLink {
  id: string;
  phone: string | null;
  subjectType: ProofSubjectType;
  subjectId: string;
}

/** What the controller knows about the request. */
export interface PageRequestContext {
  pass?: string | null;
  ip?: string | null;
  userAgent?: string | null;
}

export interface PageGateAnswer {
  /** false: the old code check decides. */
  used: boolean;
  open: boolean;
  state: PagePassState;
  pass?: string;
}

/** The proof saved with every tick (consent, legal acceptance, signed agreement). Never holds a number, only its last 4. */
export interface TickProof {
  method: ProofMethod;
  /** WhatsApp message id or call record id. */
  ref: string | null;
  linkId: string | null;
  phoneLast4: string | null;
  ipHash: string | null;
  device: string | null;
}

export function hashPageIp(ip: string | null | undefined): string | null {
  return ip ? createHash('sha256').update(ip).digest('hex') : null;
}

export function pageDevice(userAgent: string | null | undefined): string | null {
  const text = typeof userAgent === 'string' ? userAgent.trim().slice(0, TICK_DEVICE_MAX_LENGTH) : '';
  return text || null;
}

/** The context of an Express request (the pass header, the connection address, the browser's own description). */
export function pageContextFrom(req: { headers?: Record<string, string | string[] | undefined>; ip?: string } | undefined): PageRequestContext {
  const header = req?.headers?.[PAGE_PASS_HEADER];
  const pass = Array.isArray(header) ? header[0] : header;
  const agent = req?.headers?.['user-agent'];
  return {
    pass: typeof pass === 'string' && pass ? pass.slice(0, 200) : null,
    ip: req?.ip ?? null,
    userAgent: Array.isArray(agent) ? agent[0] : agent ?? null,
  };
}

/** What a closed page answers instead of its content (no personal data). */
export function pageGateAnswerBody(answer: PageGateAnswer): { state: PagePassState; pass?: string } {
  return answer.pass ? { state: answer.state, pass: answer.pass } : { state: answer.state };
}

const CLOSED_MESSAGES: Record<string, string> = {
  send_hi: 'Send "Hi" to Laboura on WhatsApp from the number this link was sent to, then this page opens.',
  too_many_browsers: 'This link is already open on two phones. Ask Laboura to send you a new link.',
  not_used: 'This page cannot be opened right now. Ask Laboura to send you a new link.',
};

@Injectable()
export class PageGateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pagePass: PagePassService,
    private readonly proofs: NumberProofService,
    private readonly otp: OtpService,
  ) {}

  /** True when number proof (not a code) decides this kind of page. Always false with NO_CODE_PROOF=off. */
  on(kind: PageGateKind): boolean {
    return noCodeGateOn(kind);
  }

  /** The gate's answer for one request. With the gate off nothing is read or written. */
  async admit(link: PageGateLink, kind: PageGateKind, ctx: PageRequestContext): Promise<PageGateAnswer> {
    if (!this.on(kind)) return { used: false, open: false, state: 'not_used' };
    if (!link.phone) return { used: true, open: false, state: 'send_hi' };
    const answer = await this.pagePass.admit({
      linkId: link.id,
      subjectType: link.subjectType,
      subjectId: link.subjectId,
      linkPhone: link.phone,
      pass: ctx.pass ?? null,
      ipHash: hashPageIp(ctx.ip),
      userAgent: pageDevice(ctx.userAgent),
    });
    // The gate is on here, so a "not used" from the pass service is a mismatch: stay closed, never open by accident.
    const state: PagePassState = answer.state === 'not_used' ? 'send_hi' : answer.state;
    return { used: true, open: state === 'open', state, ...(answer.pass ? { pass: answer.pass } : {}) };
  }

  /**
   * "May this request see the page / do this step?" With the gate off it is today's code check (`requestId` sent from
   * this link's own page to the number the link went to), unchanged.
   */
  async passes(link: PageGateLink, kind: PageGateKind, ctx: PageRequestContext, requestId: string | undefined, token: string): Promise<PageGateAnswer> {
    const answer = await this.admit(link, kind, ctx);
    if (answer.used) return answer;
    const open = await this.otp.isVerifiedForPage(requestId, link.phone, token);
    return { used: false, open, state: open ? 'open' : 'not_used' };
  }

  /** Throws 403 NUMBER_NOT_PROVED when the gate is on and closed. Returns the answer (a new pass the caller may hand back). */
  async requireOpen(link: PageGateLink, kind: PageGateKind, ctx: PageRequestContext): Promise<PageGateAnswer> {
    const answer = await this.admit(link, kind, ctx);
    if (answer.used && !answer.open) throw this.closed(answer);
    return answer;
  }

  /**
   * What a tick saves when the gate is on: the gate must be open and the number proved on file; returns the proof, the
   * link, the last 4 digits, the hashed IP and the device text. Returns null when the gate is off (the code path).
   */
  async proofForTick(link: PageGateLink, kind: PageGateKind, ctx: PageRequestContext): Promise<TickProof | null> {
    if (!this.on(kind)) return null;
    const answer = await this.requireOpen(link, kind, ctx);
    void answer;
    const target = await linkTargetPhone(this.prisma, link.subjectType, link.subjectId);
    const status = await this.proofs.proofOnFile({
      subjectType: link.subjectType,
      subjectId: link.subjectId,
      linkPhone: link.phone as string,
      ...(target ? { mainPhone: target.mainPhone } : {}),
    });
    if (!status.proved) {
      throw codedError(HttpStatus.FORBIDDEN, 'NUMBER_NOT_PROVED', CLOSED_MESSAGES.send_hi, { pageGate: { state: 'send_hi' } });
    }
    return {
      method: status.proof.method,
      ref: status.proof.proofRef,
      linkId: link.id,
      phoneLast4: status.proof.phoneLast4,
      ipHash: hashPageIp(ctx.ip),
      device: pageDevice(ctx.userAgent),
    };
  }

  private closed(answer: PageGateAnswer) {
    return codedError(HttpStatus.FORBIDDEN, 'NUMBER_NOT_PROVED', CLOSED_MESSAGES[answer.state] ?? CLOSED_MESSAGES.not_used, { pageGate: pageGateAnswerBody(answer) });
  }
}

/** The honest words of a proof, for the signed copy and staff screens (re-exported so callers import one place). */
export { PROOF_LABELS, proofLabel };
