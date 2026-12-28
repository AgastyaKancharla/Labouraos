import { BadRequestException } from '@nestjs/common';
import { assertSmsCodeAllowed } from '../../common/otp/sms-availability';

/**
 * The two send buttons wherever staff send a link (Master Guide rev 211):
 * "Send on WhatsApp" (`whatsapp`, the default: WhatsApp first with SMS as
 * backup) and the small "Send by SMS" (`sms`). Owner, 21 Dec 2026: every senior
 * (Team Lead, Manager, CEO) and every agent may press them; HR and Finance
 * still may not (Finance sends payout details links).
 */
export type LinkChannel = 'whatsapp' | 'sms';

/** The roles that may press a send button for a person's link (21 Dec 2026: seniors too). */
export const LINK_SENDING_ROLES = ['call_agent', 'field_agent', 'team_lead', 'manager', 'ceo'] as const;

/**
 * 4 Dec 2026 (live test): the seniors who may send one link — the terms link to a job seeker on
 * older terms (POST /consent/links; ConsentLinkService.sendTermsLinkAsSenior refuses any other).
 */
export const TERMS_LINK_SENIOR_ROLES = ['team_lead', 'manager', 'ceo'] as const;

/** The channel a send route was asked for: undefined (WhatsApp first), 'whatsapp' or 'sms'; anything else is 400, and 'sms' while SMS is off is 409 SMS_NOT_AVAILABLE. */
export function linkChannel(value: unknown): LinkChannel | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (value === 'whatsapp' || value === 'sms') {
    assertSmsCodeAllowed(value);
    return value;
  }
  throw new BadRequestException('channel must be whatsapp or sms');
}
