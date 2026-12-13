import type { ProofMethod, ServerProofMethod } from './proof-methods';

/** The three kinds of record a number belongs to. */
export type ProofSubjectType = 'job_seeker' | 'business' | 'referral';
export const PROOF_SUBJECT_TYPES: readonly ProofSubjectType[] = ['job_seeker', 'business', 'referral'];

export interface ProofSubject {
  subjectType: ProofSubjectType;
  subjectId: string;
}

/** One proof the server found (a PhoneProof row). Never carries the number itself, only its last 4 digits. */
export interface NumberProof {
  /** PhoneProof id. */
  id: string;
  method: ServerProofMethod;
  /** Honest words for staff screens (PROOF_LABELS). */
  label: string;
  /** WhatsApp message id (whatsapp_inbound) or call record id (recorded_call). Never shown to the person. */
  proofRef: string;
  provedAt: Date;
  phoneLast4: string;
}

/** Why no proof was found (the screen turns each into plain words). */
export type NoProofReason =
  /** Nothing from this number reached our WhatsApp, or no answered call by this agent to it. */
  | 'none'
  /** Their last message is older than the 24-hour window (WHATSAPP_PROOF_WINDOW_MS) or the call older than 30 minutes. */
  | 'too_old';

export type ProofStatus = { proved: true; proof: NumberProof } | { proved: false; reason: NoProofReason };

/** What the agent screen gets back from "Check" (no number, no ids of the chat). */
export interface ProofCheckAnswer {
  proved: boolean;
  method: ServerProofMethod | null;
  label: string | null;
  /** ISO time of the message or the answered call. */
  provedAt: string | null;
  reason: NoProofReason | null;
}

/** The result of the page-pass gate of a link page. */
export type PagePassState =
  /** NO_CODE_PROOF is off for the link_page gate: the page works exactly as today (it asks its own code). */
  | 'not_used'
  /** Proof on file and this browser holds a pass (new or existing): the page opens. */
  | 'open'
  /** No proof on file: the page shows only "Send Hi on WhatsApp" and checks again every 5 seconds. */
  | 'send_hi'
  /** Two browsers already hold a pass for this link: refused; the agent resends. */
  | 'too_many_browsers';

/** What the link status answer carries as `pageGate` (the shape web builders use): pass only when a new one was just issued. */
export interface PagePassAnswer {
  state: PagePassState;
  /** A new pass the browser keeps and sends back with every request (only when state is open and this browser had none). */
  pass?: string;
  /** Laboura's WhatsApp number (91 and 10 digits) for the "Send Hi" button, only when state is send_hi and the number is set. */
  whatsappNumber?: string;
}

/** Where a link goes, and which proofs count for it (the owner's NEW RULE, 13 Dec 2026). */
export interface LinkTarget {
  /** The number the link is sent to: the WhatsApp number when one is set (NO_CODE_PROOF on), else the main phone. */
  phone: string;
  /** The record's main phone. */
  mainPhone: string;
  /** True when the link goes to a WhatsApp number other than the main phone. */
  separateWhatsApp: boolean;
  /** Last 4 digits only, for audit rows. */
  last4: string;
  /** "XXXXXX1234" style, for the agent's screen. */
  masked: string;
  /** Plain warning for the agent when the link goes to a separate number; null otherwise. */
  warning: string | null;
}

export type { ProofMethod, ServerProofMethod };
