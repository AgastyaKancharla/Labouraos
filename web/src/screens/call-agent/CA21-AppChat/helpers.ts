import type { AppChatMessage, ChatButton } from './api';

/** Team Lead, Manager and CEO: they see their scope, can answer any chat in it and give a chat to an agent. */
export const isSeniorRole = (role: string | undefined) => role === 'ceo' || role === 'manager' || role === 'team_lead';

/** The app's languages (plan: en, kn, hi, te, ta, ml), named in English: the console is English. */
const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  kn: 'Kannada',
  hi: 'Hindi',
  te: 'Telugu',
  ta: 'Tamil',
  ml: 'Malayalam',
};

export const languageChip = (code: string) => (code || 'en').slice(0, 2).toUpperCase();
export const languageName = (code: string) => LANGUAGE_NAMES[(code || 'en').toLowerCase()] ?? languageChip(code);

/** Topics we show a known label for; anything else shows as "Other". */
export const KNOWN_TOPICS = ['talk_to_person', 'refund', 'fraud', 'locked_detail', 'other'] as const;
export type KnownTopic = (typeof KNOWN_TOPICS)[number];
export const topicKey = (topic: string | null): KnownTopic | null =>
  topic ? ((KNOWN_TOPICS as readonly string[]).includes(topic) ? (topic as KnownTopic) : 'other') : null;

/**
 * English labels of the bot's buttons (plan, "Bot menu"; the same words as the server's BUTTON_LABELS_EN in
 * src/modules/app-chat/app-chat.constants.ts), for "tapped: <label>". The server may send its own
 * English label (`label` on a button, `tappedButtonLabel` on the customer message); that wins when present.
 */
export const BUTTON_LABELS: Record<string, string> = {
  talk_to_person: 'Talk to a person',
  call_me_back: 'Call me back',
  menu: 'Main menu',
  js_signup_status: 'Where is my sign-up?',
  js_interview: 'My interview or offer',
  js_guarantee: 'My 30-day guarantee',
  js_hits: 'My hits',
  js_change_name: 'Change my name',
  js_change_other: 'Change other details',
  js_refund: 'My refund',
  biz_status: 'My business status',
  biz_interviews: 'Interviews',
  biz_vacancies: 'My vacancies',
  biz_change_details: 'Change business details',
  biz_pay_fee: 'Pay a fee',
  ref_earnings: 'My earnings',
  ref_people: 'My people',
  ref_change_upi: 'Change my UPI or bank',
  ref_change_name: 'Change my name',
  report_fraud: 'Report fraud',
  js_paid_yes: 'Yes, I paid',
  js_paid_no: 'No, pay now',
  confirm: 'Confirm',
  cancel: 'Cancel',
  open_screen: 'Open',
};

/** "js_signup_status" → "Js signup status" for a button we have no label for. */
const humanise = (id: string) => {
  const words = id.replace(/[_-]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : id;
};

/** A button's English label: the server's own, ours by id (also from `appchat.btn.<id>`), else the id in words. */
export function buttonLabel(button: Pick<ChatButton, 'id' | 'label' | 'labelKey'>): string {
  if (button.label) return button.label;
  const fromKey = button.labelKey?.startsWith('appchat.btn.') ? button.labelKey.slice('appchat.btn.'.length) : null;
  return BUTTON_LABELS[button.id] ?? (fromKey ? BUTTON_LABELS[fromKey] : undefined) ?? humanise(fromKey ?? button.id);
}

/**
 * The label of the button a customer message tapped: the label the server sent with the message, else the label
 * on the latest bot message before it that offered that button, else our own English label.
 */
export function tappedLabel(messages: readonly AppChatMessage[], index: number): string | null {
  const m = messages[index];
  if (!m?.tappedButtonId) return null;
  if (m.tappedLabel) return m.tappedLabel;
  for (let i = index - 1; i >= 0; i -= 1) {
    const offered = messages[i]?.buttons.find((b) => b.id === m.tappedButtonId);
    if (offered) return buttonLabel(offered);
  }
  return buttonLabel({ id: m.tappedButtonId, label: null, labelKey: null });
}
