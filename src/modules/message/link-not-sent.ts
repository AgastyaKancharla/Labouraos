/**
 * Why a link a person pressed "Send" for did not go (28 Dec 2026), in terms the agent's screen can say plainly.
 * Nothing is added when the reason is not known.
 */
export type NotSentReason = 'window_closed' | 'meta_refused' | 'blocked' | 'no_whatsapp';

export interface NotSent {
  notSentReason?: NotSentReason;
  /** Meta's error code, only with `meta_refused`. */
  metaCode?: string;
}

export function whyNotSent(result: { channel: string | null; status?: string; errorCode?: string | null }): NotSent {
  if (result.channel) return {};
  if (result.status === 'blocked') return { notSentReason: 'blocked' };
  const code = result.errorCode;
  if (!code) return {};
  // 131026: the number cannot get WhatsApp. 131047: more than 24 hours since their last message.
  if (code === '131026') return { notSentReason: 'no_whatsapp' };
  if (code === 'WINDOW_CLOSED' || code === '131047') return { notSentReason: 'window_closed' };
  return { notSentReason: 'meta_refused', metaCode: code };
}
