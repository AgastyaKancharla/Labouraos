import { HttpStatus, Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { codedError } from '../http/coded-error';
import { PrismaService } from '../prisma/prisma.service';
import {
  linkTargetPhone,
  noCodeGateOn,
  numberCheckOff,
  NumberProofService,
  PAGE_PASS_HEADER,
  PagePassService,
  PROOF_LABELS,
  proofLabel,
  type NoCodeGate,
  type PagePassState,
  type ProofMethod,
  type ProofStatus,
  whatsappDisplayNumber,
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
  /** The WhatsApp number to send "Hi" to (only when the page is closed waiting for the "Hi"). */
  whatsappNumber?: string;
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
export function pageGateAnswerBody(answer: PageGateAnswer): { state: PagePassState; pass?: string; whatsappNumber?: string } {
  return {
    state: answer.state,
    ...(answer.pass ? { pass: answer.pass } : {}),
    ...(answer.whatsappNumber ? { whatsappNumber: answer.whatsappNumber } : {}),
  };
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
  ) {}

  /** True when number proof (not a code) decides this kind of page. Always false with NO_CODE_PROOF=off. */
  on(kind: PageGateKind): boolean {
    return noCodeGateOn(kind);
  }

  /** The gate's answer for one request. With the gate off nothing is read or written. */
  async admit(link: PageGateLink, kind: PageGateKind, ctx: PageRequestContext): Promise<PageGateAnswer> {
    return (await this.run(link, kind, ctx)).answer;
  }

  private async run(link: PageGateLink, kind: PageGateKind, ctx: PageRequestContext): Promise<{ answer: PageGateAnswer; proofStatus?: ProofStatus }> {
    if (!this.on(kind)) return { answer: { used: false, open: false, state: 'not_used' } };
    // NUMBER_CHECK=off (owner, 17 Dec 2026): no "Hi", no code: the page opens for the browser (pass rules still apply).
    if (numberCheckOff()) {
      const free = await this.pagePass.admitWithoutProof({
        linkId: link.id,
        gate: kind,
        subjectType: link.subjectType,
        subjectId: link.subjectId,
        linkPhone: link.phone ?? '',
        pass: ctx.pass ?? null,
        ipHash: hashPageIp(ctx.ip),
        userAgent: pageDevice(ctx.userAgent),
      });
      const freeState: PagePassState = free.state === 'not_used' ? 'open' : free.state;
      return { answer: { used: true, open: freeState === 'open', state: freeState, ...(free.pass ? { pass: free.pass } : {}) } };
    }
    if (!link.phone) return { answer: { used: true, open: false, state: 'send_hi' } };
    // A separate WhatsApp number: a recorded call on the record's main phone also counts (the core decides).
    const target = await linkTargetPhone(this.prisma, link.subjectType, link.subjectId);
    const result = await this.pagePass.admitWithProof({
      linkId: link.id,
      gate: kind,
      subjectType: link.subjectType,
      subjectId: link.subjectId,
      linkPhone: link.phone,
      ...(target?.mainPhone ? { mainPhone: target.mainPhone } : {}),
      pass: ctx.pass ?? null,
      ipHash: hashPageIp(ctx.ip),
      userAgent: pageDevice(ctx.userAgent),
    });
    // The gate is on here, so a "not used" from the pass service is a mismatch: stay closed, never open by accident.
    const state: PagePassState = result.state === 'not_used' ? 'send_hi' : result.state;
    const whatsappNumber = state === 'send_hi' ? result.whatsappNumber ?? whatsappDisplayNumber() ?? undefined : undefined;
    return {
      answer: {
        used: true,
        open: state === 'open',
        state,
        ...(result.pass ? { pass: result.pass } : {}),
        ...(whatsappNumber ? { whatsappNumber } : {}),
      },
      proofStatus: result.proofStatus,
    };
  }

  /** Throws 403 NUMBER_NOT_PROVED when the gate is on and closed. Returns the answer (a new pass the caller may hand back). */
  async requireOpen(link: PageGateLink, kind: PageGateKind, ctx: PageRequestContext): Promise<PageGateAnswer> {
    const answer = await this.admit(link, kind, ctx);
    if (answer.used && !answer.open) throw this.closedError(answer);
    return answer;
  }

  /**
   * What a tick saves when the gate is on: the gate must be open and the number proved on file; returns the proof, the
   * link, the last 4 digits, the hashed IP and the device text. Returns null when the gate is off (the code path).
   */
  async proofForTick(link: PageGateLink, kind: PageGateKind, ctx: PageRequestContext): Promise<TickProof | null> {
    if (!this.on(kind)) return null;
    const { answer, proofStatus } = await this.run(link, kind, ctx);
    if (!answer.open) throw this.closedError(answer);
    if (numberCheckOff()) {
      // Honest record: the page was opened from the link sent to the number; the number itself was not checked.
      const digits = (link.phone ?? '').replace(/\D/g, '');
      return { method: 'link_opened', ref: null, linkId: link.id, phoneLast4: digits ? digits.slice(-4) : null, ipHash: hashPageIp(ctx.ip), device: pageDevice(ctx.userAgent) };
    }
    if (!proofStatus || !proofStatus.proved) {
      throw codedError(HttpStatus.FORBIDDEN, 'NUMBER_NOT_PROVED', CLOSED_MESSAGES.send_hi, { pageGate: { state: 'send_hi' } });
    }
    return {
      method: proofStatus.proof.method,
      ref: proofStatus.proof.proofRef,
      linkId: link.id,
      phoneLast4: proofStatus.proof.phoneLast4,
      ipHash: hashPageIp(ctx.ip),
      device: pageDevice(ctx.userAgent),
    };
  }

  /** The 403 a closed page answers with (also used by controllers that already hold the answer, so the gate is asked once). */
  closedError(answer: PageGateAnswer) {
    return codedError(HttpStatus.FORBIDDEN, 'NUMBER_NOT_PROVED', CLOSED_MESSAGES[answer.state] ?? CLOSED_MESSAGES.not_used, { pageGate: pageGateAnswerBody(answer) });
  }
}

/** The honest words of a proof, for the signed copy and staff screens (re-exported so callers import one place). */
export { PAGE_PASS_HEADER, PROOF_LABELS, proofLabel };
