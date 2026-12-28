import { smsCodesAvailable } from '../../common/otp/sms-availability';

/**
 * Why a link a person pressed "Send" for did not go (28 Dec 2026), in terms the agent's screen can say plainly.
 * Nothing is added when the reason is not known.
 */
export type NotSentReason = 'window_closed' | 'meta_refused' | 'blocked' | 'no_whatsapp';

/** The same, in the words of the pay-links contract (28 Dec 2026). */
export type NotSentWord = 'window_closed' | 'meta_limit' | 'not_on_whatsapp' | 'sms_off' | 'blocked';

/** Meta's "you have sent too many" codes. */
const LIMIT_CODES: ReadonlySet<string> = new Set(['80007', '130429', '131048', '131056']);

export interface NotSent {
  reason?: NotSentWord;
  notSentReason?: NotSentReason;
  /** Meta's error code, only with `meta_refused`. */
  metaCode?: string;
}

export function whyNotSent(result: { channel: string | null; status?: string; errorCode?: string | null }): NotSent {
  if (result.channel) return {};
  if (result.status === 'blocked') return { notSentReason: 'blocked', reason: 'blocked' };
  const code = result.errorCode;
  if (!code) return smsCodesAvailable() ? {} : { reason: 'sms_off' };
  // 131026: the number cannot get WhatsApp. 131047: more than 24 hours since their last message.
  if (code === '131026') return { notSentReason: 'no_whatsapp', reason: 'not_on_whatsapp' };
  if (code === 'WINDOW_CLOSED' || code === '131047') return { notSentReason: 'window_closed', reason: 'window_closed' };
  // Any other refusal: WhatsApp did not take it, and with SMS off there is no other way.
  return { notSentReason: 'meta_refused', metaCode: code, ...(LIMIT_CODES.has(String(code)) ? { reason: 'meta_limit' as const } : smsCodesAvailable() ? {} : { reason: 'sms_off' as const }) };
}
