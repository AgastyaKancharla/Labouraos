/**
 * 3 Dec 2026 (deep check item 34): Meta error codes that mean WhatsApp itself is
 * broken for everyone (not one person's phone), in plain words, with what to do.
 * Codes from Meta's Cloud API error list. A failure with one of these raises a
 * whatsapp_problem flag for the CEO; per-person codes (131026 not on WhatsApp,
 * 131049 Meta chose not to deliver one marketing message) never do.
 */
export interface WhatsAppProblem {
  title: string;
  action: string;
  /** Template codes are kept per template (one flag for each broken template). */
  perTemplate?: boolean;
}

export const WHATSAPP_PROBLEMS: Record<string, WhatsAppProblem> = {
  '190': { title: 'The WhatsApp access token stopped working', action: 'Make a new permanent token in Meta Business settings (System users) and put it in Render as WHATSAPP_ACCESS_TOKEN.' },
  '131042': { title: 'Meta has a payment problem with the WhatsApp account', action: 'Open Meta Business Suite, Billing and payments, and fix the payment method or add funds.' },
  '131031': { title: 'The WhatsApp business account is locked by Meta', action: 'Open WhatsApp Manager and follow the notice from Meta.' },
  '368': { title: 'Meta has temporarily blocked sending for a policy reason', action: 'Open WhatsApp Manager, Account quality, and follow the notice from Meta.' },
  '131048': { title: 'Meta is limiting messages because people marked them as spam', action: 'Check the quality rating in WhatsApp Manager; send fewer reminders until it recovers.' },
  '130429': { title: 'Too many messages too fast (Meta\'s limit)', action: 'Usually clears by itself in a few minutes. If it keeps coming back, tell the developer.' },
  '131056': { title: 'Too many messages to the same number', action: 'Usually clears by itself. If it keeps coming back, tell the developer.' },
  '132001': { title: 'A message template does not exist at Meta', action: 'Submit the template in WhatsApp Manager (or check its name and language), then wait for approval.', perTemplate: true },
  '132015': { title: 'Meta paused a message template (low quality)', action: 'Open WhatsApp Manager, Message templates; edit the template or wait for Meta to unpause it.', perTemplate: true },
  '132016': { title: 'Meta disabled a message template', action: 'Open WhatsApp Manager, Message templates; make a new version of the template and submit it.', perTemplate: true },
  '132000': { title: 'A template was sent with the wrong number of details', action: 'Tell the developer which template; the software and Meta disagree.', perTemplate: true },
  '132012': { title: 'A template was sent with details in the wrong format', action: 'Tell the developer which template; the software and Meta disagree.', perTemplate: true },
  '132005': { title: 'A template\'s text became too long with the details filled in', action: 'Tell the developer which template.', perTemplate: true },
};

/** Failures with no Meta code (Meta not reachable) in one sweep window that count as an outage. */
export const UNREACHABLE_FAILURES = 5;

export function problemKey(code: string, template: string): string {
  return WHATSAPP_PROBLEMS[code]?.perTemplate ? `${code}:${template}` : code;
}
