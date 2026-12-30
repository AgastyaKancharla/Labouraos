import { Global, Injectable, Logger, Module } from '@nestjs/common';

/**
 * What happened on a job seeker's registration (Master Guide rev 211, 25 Nov), for work that
 * follows it without the step itself depending on it: the selfie, the payment, the Aadhaar QR check
 * and the other-ID decision raise these; the job seeker module listens (starts the 30 days, sends
 * "payment received, only your ID check is left", "your 30 days have started", "your ID check
 * did not pass"). A failing listener is logged and never undoes the payment or the check.
 *
 * A module with no imports, so the payment and ID-check modules can raise events without a
 * dependency cycle on the job seeker module.
 */
export interface JobSeekerPaidMessageEvent {
  jobSeekerId: string;
  amountPaise: number;
  receiptLink: string;
}

export interface JobSeekerPaidEvent {
  jobSeekerId: string;
  paymentId: string;
  /** True when his ID had already passed: the 30 days started at this payment. */
  guaranteeStarted: boolean;
  now: Date;
}

export interface JobSeekerIdPassedEvent {
  jobSeekerId: string;
  /** Who passed it: the field agent who scanned, or null when he scanned on his own link. */
  actor: { id: string; role: string } | null;
  now: Date;
}

export interface JobSeekerIdFailedEvent {
  jobSeekerId: string;
  verificationId: string;
  /** under_18, name_mismatch or rejected (another ID the Team Lead turned down). */
  result: 'under_18' | 'name_mismatch' | 'rejected';
  now: Date;
}

export interface JobSeekerSelfieSavedEvent {
  jobSeekerId: string;
  now: Date;
}

/** He gave every required permission on his link (owner, 29 Dec 2026): on a call-centre link that is the whole registration. */
export interface JobSeekerConsentGivenEvent {
  jobSeekerId: string;
  now: Date;
}

type Listener<T> = (event: T) => Promise<void>;

@Injectable()
export class JobSeekerFlowEvents {
  private readonly logger = new Logger(JobSeekerFlowEvents.name);
  private paidListener: Listener<JobSeekerPaidEvent> | null = null;
  private paidMessageSender: ((event: JobSeekerPaidMessageEvent) => Promise<boolean>) | null = null;
  private idPassedListener: Listener<JobSeekerIdPassedEvent> | null = null;
  private idFailedListener: Listener<JobSeekerIdFailedEvent> | null = null;
  private selfieListener: Listener<JobSeekerSelfieSavedEvent> | null = null;

  private consentListener: Listener<JobSeekerConsentGivenEvent> | null = null;

  onConsentGiven(run: Listener<JobSeekerConsentGivenEvent>): void {
    this.consentListener = run;
  }

  async consentGiven(event: JobSeekerConsentGivenEvent): Promise<void> {
    await this.run('consentGiven', this.consentListener, event);
  }

  onSelfieSaved(run: Listener<JobSeekerSelfieSavedEvent>): void {
    this.selfieListener = run;
  }

  async selfieSaved(event: JobSeekerSelfieSavedEvent): Promise<void> {
    await this.run('selfieSaved', this.selfieListener, event);
  }

  onPaid(run: Listener<JobSeekerPaidEvent>): void {
    this.paidListener = run;
  }

  /** Who sends the one message after a confirmed payment, with the receipt in it (Inyora; owner, 30 Dec 2026). */
  onPaidMessage(run: (event: JobSeekerPaidMessageEvent) => Promise<boolean>): void {
    this.paidMessageSender = run;
  }

  /** True when that message went out: then the plain receipt message is not needed. */
  async paidMessage(event: JobSeekerPaidMessageEvent): Promise<boolean> {
    try {
      return (await this.paidMessageSender?.(event)) ?? false;
    } catch (error) {
      this.logger.warn(`Message after a payment failed: ${(error as Error).name}`);
      return false;
    }
  }

  onIdPassed(run: Listener<JobSeekerIdPassedEvent>): void {
    this.idPassedListener = run;
  }

  onIdFailed(run: Listener<JobSeekerIdFailedEvent>): void {
    this.idFailedListener = run;
  }

  async paid(event: JobSeekerPaidEvent): Promise<void> {
    await this.run('paid', this.paidListener, event);
  }

  async idPassed(event: JobSeekerIdPassedEvent): Promise<void> {
    await this.run('idPassed', this.idPassedListener, event);
  }

  async idFailed(event: JobSeekerIdFailedEvent): Promise<void> {
    await this.run('idFailed', this.idFailedListener, event);
  }

  private async run<T>(name: string, listener: Listener<T> | null, event: T): Promise<void> {
    if (!listener) return;
    try {
      await listener(event);
    } catch (error) {
      this.logger.warn(`Job seeker ${name} follow-up failed: ${(error as Error).message}`);
    }
  }
}

/** Global so the payment and ID-check services can take it as an optional dependency anywhere. */
@Global()
@Module({
  providers: [JobSeekerFlowEvents],
  exports: [JobSeekerFlowEvents],
})
export class JobSeekerFlowEventsModule {}
