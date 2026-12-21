import { Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { JOB_SEEKER_REQUIRED_CONSENT_PURPOSES } from '../consent/consent.constants';
import { isCallCentreLink } from '../job-seeker/registration-journey';

export const REGISTRATION_SELFIE_ID_SWITCH = 'registration_selfie_id';

/**
 * Links the software makes by itself (reminders, nudges, a fresh link after "ask for another ID") copy the kind of the
 * person's latest link, and make a FREE link when there is none (consent-link.service.ts latestLinkIsRegistrationOnly).
 * They say nothing about what the person was first sent, so they never decide whether he skips the selfie and ID check.
 */
const SOFTWARE_ISSUED_TO = new Set(['whatsapp_nudge', 'another_id_requested', 'steps_left_message', 'details_saved_message', 'payment_received_message', 'id_check_reminder']);

/** A business agreement link sent by the call centre (same rule as isOnboardingOnlyLink in consent-link.service.ts, kept here to avoid an import cycle). */
function isOnboardingOnlyMetadata(metadata: unknown): boolean {
  return Boolean(metadata && typeof metadata === 'object' && (metadata as { onboardingOnly?: unknown }).onboardingOnly === true);
}

/**
 * Owner, 21 Dec 2026: links sent from the call centre ask only for consent (terms) — no selfie, no ID
 * check — while the CEO switch `registration_selfie_id` is off (the default). Every other link
 * (field agents' "full" links, customer-app links, older links, partner links) keeps today's steps.
 * Anything unclear (switch unreadable, no link on file) means "required": the old behaviour is the safe side.
 */
@Injectable()
export class RegistrationStepsPolicy {
  private readonly logger = new Logger(RegistrationStepsPolicy.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly switches?: RuntimeSwitchService,
  ) {}

  /** True when the CEO has turned the selfie and ID check back on (or the switch cannot be read). */
  async switchOn(): Promise<boolean> {
    if (!this.switches) return true;
    try {
      return await this.switches.isOn(REGISTRATION_SELFIE_ID_SWITCH);
    } catch (error) {
      this.logger.warn(`registration_selfie_id could not be read; keeping the selfie and ID check: ${error instanceof Error ? error.message : String(error)}`);
      return true;
    }
  }

  isCallCentreLink(metadata: unknown): boolean {
    return isCallCentreLink(metadata);
  }

  /** Does the public link with this metadata still ask for the selfie and ID check? */
  async requiredForLink(metadata: unknown): Promise<boolean> {
    return (await this.switchOn()) || !isCallCentreLink(metadata);
  }

  /** Does this job seeker still need the selfie and ID check? Judged by his latest registration link. */
  async requiredForSeeker(jobSeekerId: string): Promise<boolean> {
    if (await this.switchOn()) return true;
    const map = await this.requiredForSeekers([jobSeekerId]);
    return map.get(jobSeekerId) ?? true;
  }

  /** The batch version for lists: one query for the latest links. People with no link at all are "required". */
  async requiredForSeekers(jobSeekerIds: string[]): Promise<Map<string, boolean>> {
    const result = new Map<string, boolean>();
    for (const id of jobSeekerIds) result.set(id, true);
    if (jobSeekerIds.length === 0 || (await this.switchOn())) return result;
    const latest = await this.latestLinkMetadata(jobSeekerIds);
    for (const id of jobSeekerIds) {
      const has = latest.has(id);
      result.set(id, !has || !isCallCentreLink(latest.get(id)));
    }
    return result;
  }

  /** Does the business agreement link still ask for the owner's selfie and shop photo? */
  async requiredForAgreementLink(metadata: unknown): Promise<boolean> {
    return (await this.switchOn()) || !isOnboardingOnlyMetadata(metadata);
  }

  /**
   * Owner, 21 Dec 2026 ("once the profile is saved he is in the pool ... the payment is collected before or
   * after the interview"): the job seekers who have only given consent on a call-centre link (status
   * 'consented', every required consent given, no standing under-18 stop, switch off) can be matched and
   * booked without paying. This is the ONE place that rule lives; the matcher and interview booking reuse it.
   * Their status stays 'consented': no guarantee clock runs and they are not shown as paid.
   * An optional `onlyIds` narrows the lookup.
   */
  async consentOnlyMatchableIds(onlyIds?: string[]): Promise<string[]> {
    if (onlyIds && onlyIds.length === 0) return [];
    if (await this.switchOn()) return [];
    const consented = await this.prisma.jobSeeker.findMany({
      where: { status: 'consented', ...(onlyIds ? { id: { in: onlyIds } } : {}) },
      select: { id: true },
    });
    if (consented.length === 0) return [];
    const ids = consented.map((row) => row.id);
    const required = JOB_SEEKER_REQUIRED_CONSENT_PURPOSES as readonly string[];
    const [consents, under18Stops, latestLinks] = await Promise.all([
      this.prisma.consent.findMany({
        where: { subjectType: 'job_seeker', subjectId: { in: ids }, purpose: { in: [...required] }, granted: true, withdrawnAt: null },
        select: { subjectId: true, purpose: true },
      }),
      this.prisma.identityVerification.findMany({
        where: { jobSeekerId: { in: ids }, method: 'aadhaar_qr', vendor: 'uidai_secure_qr', isAdult: false, under18LiftedAt: null },
        select: { jobSeekerId: true },
      }),
      this.latestLinkMetadata(ids),
    ]);
    const given = new Map<string, Set<string>>();
    for (const row of consents) {
      const set = given.get(row.subjectId) ?? new Set<string>();
      set.add(row.purpose);
      given.set(row.subjectId, set);
    }
    const stopped = new Set(under18Stops.map((row) => row.jobSeekerId));
    return ids.filter((id) => {
      const purposes = given.get(id);
      return Boolean(purposes && required.every((purpose) => purposes.has(purpose))) && !stopped.has(id) && latestLinks.has(id) && isCallCentreLink(latestLinks.get(id));
    });
  }

  /** The metadata of each person's latest registration link sent by a person (revoked and software-made ones do not count). */
  private async latestLinkMetadata(jobSeekerIds: string[]): Promise<Map<string, unknown>> {
    const links = await this.prisma.publicLink.findMany({
      where: { purpose: 'registration', subjectType: 'job_seeker', subjectId: { in: jobSeekerIds }, revokedAt: null },
      orderBy: { createdAt: 'desc' },
      select: { subjectId: true, metadata: true },
    });
    const latest = new Map<string, unknown>();
    for (const link of links) {
      const issuedTo = (link.metadata as { issuedTo?: unknown } | null)?.issuedTo;
      if (typeof issuedTo === 'string' && SOFTWARE_ISSUED_TO.has(issuedTo)) continue;
      if (!latest.has(link.subjectId)) latest.set(link.subjectId, link.metadata);
    }
    return latest;
  }
}
