import { Injectable, Logger } from '@nestjs/common';
import type { OtherIdSubjectType } from './other-id-approval.service';

/** What follows an approved other ID (PAN, driving licence, voter ID), as the decider's answer shows it. */
export interface OtherIdFollowUp {
  /** sent: the next-step link went out; skipped: it did not (the reason says why); none: nothing to send. */
  status: 'sent' | 'skipped' | 'none';
  reason: string | null;
}

export interface OtherIdApproved {
  subjectType: OtherIdSubjectType;
  subjectId: string;
  actor: { id: string; role: string };
  now: Date;
}

type ApprovedListener = (event: OtherIdApproved) => Promise<OtherIdFollowUp>;

/**
 * Work that follows an approved other ID without the ID check depending on it
 * (22 Nov: the ₹499 payment link goes to a job seeker who hasn't paid). One
 * listener per subject type; a failing listener is logged and never undoes
 * the decision.
 */
@Injectable()
export class OtherIdDecisionHooks {
  private readonly logger = new Logger(OtherIdDecisionHooks.name);
  private readonly listeners = new Map<OtherIdSubjectType, ApprovedListener>();
  private anotherIdListener: ApprovedListener | null = null;

  onApproved(subjectType: OtherIdSubjectType, run: ApprovedListener): void {
    this.listeners.set(subjectType, run);
  }

  /**
   * 4 Dec 2026 (Aadhaar partly verified, §5 E): the Team Lead asked a job seeker for another ID. The
   * job seeker module sends him his registration link again and rings the agent who holds him.
   */
  onAnotherIdRequested(run: ApprovedListener): void {
    this.anotherIdListener = run;
  }

  async anotherIdRequested(event: OtherIdApproved): Promise<OtherIdFollowUp> {
    if (!this.anotherIdListener) return { status: 'none', reason: null };
    try {
      return await this.anotherIdListener(event);
    } catch (error) {
      this.logger.warn(`Follow-up after "ask for another ID" failed: ${(error as Error).message}`);
      return { status: 'skipped', reason: 'failed' };
    }
  }

  async approved(event: OtherIdApproved): Promise<OtherIdFollowUp> {
    const run = this.listeners.get(event.subjectType);
    if (!run) return { status: 'none', reason: null };
    try {
      return await run(event);
    } catch (error) {
      this.logger.warn(`Follow-up after an approved ID failed: ${(error as Error).message}`);
      return { status: 'skipped', reason: 'failed' };
    }
  }
}
