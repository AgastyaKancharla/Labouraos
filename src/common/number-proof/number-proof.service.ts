/* eslint-disable @typescript-eslint/no-unused-vars -- skeleton: bodies are built in the next commit of PR A1 */
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { NumberProof, ProofCheckAnswer, ProofStatus, ProofSubject, ServerProofMethod } from './number-proof.types';

/** SKELETON (PR A1, 13 Dec 2026): signatures only. The bodies arrive in the next commits of the same PR. */
const NOT_BUILT = 'number-proof is a skeleton: this body is built in the next commit of PR A1';

/** An inbound WhatsApp message proves the number for this long (Meta's free reply window). */
export const WHATSAPP_PROOF_WINDOW_MS = 24 * 60 * 60 * 1000;
/** An answered call by the same agent proves the number for this long (agent forms). */
export const CALL_PROOF_WINDOW_MS = 30 * 60 * 1000;
/** A recorded-call proof already linked to a record still opens that record's link pages for this long. */
export const LINKED_CALL_PROOF_WINDOW_MS = 48 * 60 * 60 * 1000;

export interface ResolveForSaveInput {
  /** The agent saving the form (a recorded call counts only for his own call). */
  staffId: string;
  /** The number being proved, any typed form. */
  phone: string;
  /** What the agent pressed: the Hi check or "No WhatsApp: use my call". Omitted: either is accepted. */
  method?: ServerProofMethod;
  now?: Date;
}

export interface ProofOnFileInput extends ProofSubject {
  /** The number the link goes to. */
  linkPhone: string;
  /** The record's main phone (a recorded call on it counts when the link goes to a family WhatsApp number). */
  mainPhone?: string;
  now?: Date;
}

@Injectable()
export class NumberProofService {
  constructor(protected readonly prisma: PrismaService) {}

  /** Keyed hash of a number (never the number itself) for PhoneProof and CallRecord.customerPhoneHash. */
  hashPhone(_phone: string): string {
    throw new Error(NOT_BUILT);
  }

  /** (1) The person's "Hi": reads the inbox's stored last inbound message of this number and records the proof. */
  async checkWhatsApp(_phone: string, _now?: Date): Promise<ProofStatus> {
    throw new Error(NOT_BUILT);
  }

  /** (2) The agent's own answered call to this number in the last 30 minutes (written only from the TeleCMI report). */
  async checkCall(_staffId: string, _phone: string, _now?: Date): Promise<ProofStatus> {
    throw new Error(NOT_BUILT);
  }

  /** The "Check" button of the agent forms: both answers in one call, so the screen can show either. */
  async checkForAgent(_staffId: string, _phone: string, _now?: Date): Promise<{ whatsapp: ProofCheckAnswer; call: ProofCheckAnswer }> {
    throw new Error(NOT_BUILT);
  }

  /** What a save needs: finds the proof again on the server (never trusts the screen) or refuses with 409 NUMBER_NOT_PROVED. */
  async resolveForSave(_input: ResolveForSaveInput): Promise<NumberProof> {
    throw new Error(NOT_BUILT);
  }

  /** On save: links the proof to the new record; for a WhatsApp proof also links the chat to the record and its agent. */
  async attachToSubject(_proof: NumberProof, _subject: ProofSubject, _staffId: string): Promise<void> {
    throw new Error(NOT_BUILT);
  }

  /** (3) "Is this number proved for this subject, and by what" (the server's question; never the screen's tick). */
  async proofOnFile(_input: ProofOnFileInput): Promise<ProofStatus> {
    throw new Error(NOT_BUILT);
  }

  /** The screen's answer for a status (no ids, no number). */
  toAnswer(_status: ProofStatus): ProofCheckAnswer {
    throw new Error(NOT_BUILT);
  }
}
