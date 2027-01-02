/**
 * Item 34 (3 Dec 2026): WhatsApp errors that stop messages for everyone, not just one person. Meta
 * answers these on a send; until now they were only in the server log. Each kind becomes one bell
 * for the CEO and Finance (one open bell per kind: it comes back only after "Done").
 * Per-person refusals (no WhatsApp on the number, 24-hour window, one person's rate) are not here.
 */
export interface WhatsAppProblem {
  /** One open bell per key. */
  key: string;
  title: string;
  body: string;
}

const TOKEN_CODES = new Set(['190', '0', '10', '3', '200']);

export function whatsappProblemOf(errorCode: string | null | undefined, template: string): WhatsAppProblem | null {
  const code = (errorCode ?? '').trim();
  if (!code) return null;
  if (code === '131042') {
    return { key: 'payment', title: 'WhatsApp: payment problem at Meta', body: 'Meta refused messages because of the WhatsApp account\'s payment method or balance. Add money or fix the card in Meta Business, or no WhatsApp messages (codes included) go out.' };
  }
  if (code === '132001') {
    return { key: `template:${template}`, title: `WhatsApp: template "${template}" is not approved`, body: `Meta has no approved "${template}" template, so this message goes by SMS or not at all. Check its status in WhatsApp Manager.` };
  }
  if (code === '132015' || code === '132016') {
    return { key: `template:${template}`, title: `WhatsApp: template "${template}" is ${code === '132015' ? 'paused' : 'disabled'}`, body: `Meta ${code === '132015' ? 'paused' : 'disabled'} "${template}" (usually after people blocked or reported it). Check it in WhatsApp Manager.` };
  }
  if (TOKEN_CODES.has(code)) {
    return { key: 'token', title: 'WhatsApp: Laboura\'s access to Meta stopped', body: 'Meta refused the access token (expired or missing permission). No WhatsApp messages go out until the token in the server settings is renewed.' };
  }
  if (code === '131031' || code === '368') {
    return { key: 'account', title: 'WhatsApp: the account is blocked or locked', body: 'Meta blocked or locked the WhatsApp Business account. Check Meta Business Support for the reason.' };
  }
  if (code === '131048' || code === '130429') {
    return { key: 'limit', title: 'WhatsApp: sending limit reached', body: 'Meta is limiting how many messages Laboura can send right now (daily limit or too many at once). Automatic messages and Inyora wait and go when Meta takes messages again. Agents should call instead of pressing Retry.' };
  }
  return null;
}
