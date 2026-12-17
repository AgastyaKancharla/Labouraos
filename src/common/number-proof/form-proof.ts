import { BadRequestException } from '@nestjs/common';
import { HttpStatus } from '@nestjs/common';
import { codedError } from '../http/coded-error';
import { parseIndianMobile } from '../phone/indian-mobile';
import { resolveRegistrationPrefill } from '../../modules/whatsapp-inbox/lead-call.service';
import { maskedNumber, separateNumberWarning } from './link-target-phone';
import { numberCheckOff } from './no-code-proof';
import { isProofMethod, SERVER_PROOF_METHODS } from './proof-methods';
import type { ServerProofMethod } from './proof-methods';
import type { NumberProofService } from './number-proof.service';
import type { NumberProof, ProofSubject } from './number-proof.types';

/** What an agent form sends in place of a code: which button the agent used. The server finds the proof itself. */
export const FORM_PROOF_METHODS = SERVER_PROOF_METHODS;

export interface FormProofInput {
  staffId: string;
  /** The main mobile typed on the form. */
  phone: string;
  /** A separate WhatsApp number the link goes to (job seeker / partner `whatsappPhone`, business `contactWhatsAppPhone`), if any. */
  whatsappPhone?: string | null;
  /** `whatsapp_inbound` (the person's Hi) or `recorded_call` (the agent's own answered call): what the agent pressed. */
  proofMethod: unknown;
  /** Names the field in a 400, e.g. `proofMethod` or `branches[1].proofMethod`. */
  field?: string;
  now?: Date;
}

export interface FormProof {
  proof: NumberProof;
  /** Where the link will go (the WhatsApp number when one is set), and the plain warning when it is not the main phone. */
  linkGoesTo: { masked: string; separateWhatsApp: boolean; warning: string | null };
}

/** `proofMethod` of a form body: refused by name when missing or not one of the two. */
export function requireFormProofMethod(value: unknown, field = 'proofMethod'): ServerProofMethod {
  if (!isProofMethod(value) || !(SERVER_PROOF_METHODS as readonly string[]).includes(value)) {
    throw new BadRequestException({ statusCode: 400, error: 'Bad Request', message: `${field} must be whatsapp_inbound or recorded_call`, field });
  }
  return value as ServerProofMethod;
}

/**
 * The proof an agent form needs before it saves (NO_CODE_PROOF, gate agent_form), worked out again on the server:
 *   - no separate WhatsApp number: the Hi from the number, or the agent's own answered call to it;
 *   - a separate WhatsApp number: the Hi must come from THAT number; "no WhatsApp: use my call" is the agent's own
 *     answered call on the main phone (the person named a family member's WhatsApp number, the link goes there).
 * Refuses with 409 NUMBER_NOT_PROVED when there is none.
 */
export async function resolveFormProof(proofs: NumberProofService, input: FormProofInput): Promise<FormProof | null> {
  // NUMBER_CHECK=off (owner, 17 Dec 2026): no check at all, the agent's typed number is saved as it is.
  if (numberCheckOff()) {
    if (!parseIndianMobile(input.phone)) throw new BadRequestException('Enter a 10-digit mobile number');
    return null;
  }
  const method = requireFormProofMethod(input.proofMethod, input.field);
  const main = parseIndianMobile(input.phone);
  if (!main) throw new BadRequestException('Enter a 10-digit mobile number');
  const whatsapp = input.whatsappPhone ? parseIndianMobile(input.whatsappPhone) : null;
  const separate = Boolean(whatsapp) && whatsapp !== main;
  const linkPhone = separate ? (whatsapp as string) : main;
  const provedPhone = method === 'whatsapp_inbound' ? linkPhone : main;
  const proof = await proofs.resolveForSave({ staffId: input.staffId, phone: provedPhone, method, now: input.now });
  return {
    proof,
    linkGoesTo: { masked: maskedNumber(linkPhone), separateWhatsApp: separate, warning: separate ? separateNumberWarning(linkPhone) : null },
  };
}

/** What a save answer adds when a proof was used (never the number or any id of the chat or call). */
export function formProofAnswer(found: FormProof): { method: ServerProofMethod; label: string; provedAt: string; linkGoesTo: string; warning: string | null } {
  return {
    method: found.proof.method,
    label: found.proof.label,
    provedAt: found.proof.provedAt.toISOString(),
    linkGoesTo: found.linkGoesTo.masked,
    warning: found.linkGoesTo.warning,
  };
}

/** Attaches the proof to the record just saved (the Hi chat follows the record and the saving agent). */
export async function attachFormProof(proofs: NumberProofService, found: FormProof, subject: ProofSubject, staffId: string): Promise<void> {
  await proofs.attachToSubject(found.proof, subject, staffId);
}

export const PREFILL_EXPIRED_CODE = 'PREFILL_EXPIRED';

/**
 * A form opened from a call (the dial pad, a WhatsApp chat or a partner's lead) never holds the number: it holds the 30-minute
 * reference the server issued for this agent (`resolveRegistrationPrefill`). This is the number behind it, or a coded 400 when
 * the reference is not this agent's, not valid or too old.
 */
export function phoneFromPrefill(ref: unknown, staffId: string, now: Date = new Date()): string {
  const phone = resolveRegistrationPrefill(ref, staffId, now);
  if (!phone) {
    throw codedError(HttpStatus.BAD_REQUEST, PREFILL_EXPIRED_CODE, 'The number from the call is no longer available (30 minutes). Dial it again, or type the number.');
  }
  return phone;
}
