import { formatINR } from '../../common/money/money';
import { istDateTimeLabel } from '../../common/time/ist-text';
import { istMinuteOfDay } from '../customer-notification/quiet-hours';

/**
 * In-app live chat with a button bot first (owner, 21 Dec 2026; docs/plans/app-chat-2026-12-21.md).
 * The names here are the contract the app (customer/) and the office console (web/) build against:
 * button ids, message keys and their params. Do not add a key without adding it to the plan.
 */

/** The app languages a chat may start in (the bot speaks every one; the app translates the keys). */
export const APP_CHAT_LANGUAGES = ['en', 'kn', 'hi', 'te', 'ta', 'ml'] as const;
export type AppChatLanguage = (typeof APP_CHAT_LANGUAGES)[number];

export const APP_CHAT_STATUSES = ['bot', 'waiting', 'with_agent', 'closed'] as const;
export type AppChatStatus = (typeof APP_CHAT_STATUSES)[number];

/** Why a chat went to a person. */
export const APP_CHAT_HANDOFF_TOPICS = ['talk_to_person', 'refund', 'fraud', 'locked_detail', 'other'] as const;
export type AppChatHandoffTopic = (typeof APP_CHAT_HANDOFF_TOPICS)[number];

/** Free text (customer or agent): 1 to 1000 characters. */
export const APP_CHAT_TEXT_MAX = 1000;
/** Messages a customer screen gets at once (oldest first). */
export const APP_CHAT_PAGE = 100;

export type AppChatProfileKind = 'job_seeker' | 'business' | 'referral';

export type ChatButtonKind = 'action' | 'route' | 'confirm' | 'cancel';
export interface ChatButton {
  id: string;
  labelKey: string;
  kind: ChatButtonKind;
  /** An app route the app opens itself (kind 'route'). */
  route?: string;
}

export type ChatParams = Record<string, string | number>;

// ─── Button ids ────────────────────────────────────────────────────────────

export const COMMON_BUTTONS = ['talk_to_person', 'call_me_back', 'menu'] as const;
export const JOB_SEEKER_BUTTONS = ['js_signup_status', 'js_interview', 'js_guarantee', 'js_hits', 'js_change_name', 'js_change_other', 'js_refund'] as const;
export const BUSINESS_BUTTONS = ['biz_status', 'biz_interviews', 'biz_vacancies', 'biz_change_details', 'biz_pay_fee'] as const;
export const PARTNER_BUTTONS = ['ref_earnings', 'ref_people', 'ref_change_upi', 'ref_change_name'] as const;
export const FRAUD_BUTTON = 'report_fraud';
/** 21 Dec 2026: under "Did you already pay?" before the bot sends him to pay. */
export const PAID_YES_BUTTON = 'js_paid_yes';
export const PAID_NO_BUTTON = 'js_paid_no';
export const CONFIRM_BUTTON = 'confirm';
export const CANCEL_BUTTON = 'cancel';
export const OPEN_SCREEN_BUTTON = 'open_screen';

/** English labels of every button, for the console (a customer's tap shows as its label). */
export const BUTTON_LABELS_EN: Record<string, string> = {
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

export function actionButton(id: string): ChatButton {
  return { id, labelKey: `appchat.btn.${id}`, kind: 'action' };
}

export function routeButton(route: string): ChatButton {
  return { id: OPEN_SCREEN_BUTTON, labelKey: `appchat.btn.${OPEN_SCREEN_BUTTON}`, kind: 'route', route };
}

export const confirmButton = (): ChatButton => ({ id: CONFIRM_BUTTON, labelKey: `appchat.btn.${CONFIRM_BUTTON}`, kind: 'confirm' });
export const cancelButton = (): ChatButton => ({ id: CANCEL_BUTTON, labelKey: `appchat.btn.${CANCEL_BUTTON}`, kind: 'cancel' });

/** The main menu for a profile kind: its own questions, then Call me back, Report fraud and Talk to a person. */
export function mainMenu(kind: AppChatProfileKind): ChatButton[] {
  const own: readonly string[] = kind === 'job_seeker' ? JOB_SEEKER_BUTTONS : kind === 'business' ? BUSINESS_BUTTONS : PARTNER_BUTTONS;
  return [...own, 'call_me_back', FRAUD_BUTTON, 'talk_to_person'].map(actionButton);
}

/** Under an answer: an optional screen to open, then back to the menu, and Talk to a person (always one tap away). */
export function afterAnswer(route?: string | null): ChatButton[] {
  return [...(route ? [routeButton(route)] : []), actionButton('menu'), actionButton('talk_to_person')];
}

/** Every button id a menu of this kind offers (for the "is this tap allowed" check). */
export function menuIds(kind: AppChatProfileKind): string[] {
  return mainMenu(kind).map((b) => b.id);
}

// ─── Message keys ──────────────────────────────────────────────────────────

/** A registration step as the app names it (appchat.step.<step>). */
export type ChatStep = 'phone' | 'profile' | 'consent' | 'selfie' | 'payment' | 'idCheck';
/** A refund state as the app names it (appchat.refund.<refund>). */
export type ChatRefund = 'none' | 'due' | 'approved' | 'paid' | 'rejected';

const STEP_EN: Record<ChatStep, string> = {
  phone: 'verify your mobile number',
  profile: 'fill in your details',
  consent: 'give your consent',
  selfie: 'take your selfie',
  payment: 'make the payment',
  idCheck: 'finish your ID check',
};

const REFUND_EN: Record<ChatRefund, string> = {
  none: 'no refund is due',
  due: 'your refund is due',
  approved: 'your refund is with our finance team',
  paid: 'your refund is paid',
  rejected: 'no refund is owed',
};

/** The keys the server stores (textKey). The app translates them in all six languages. */
export const BOT_KEYS = [
  'appchat.bot.greeting',
  'appchat.bot.menuPrompt',
  'appchat.bot.notUnderstood',
  'appchat.bot.cancelled',
  'appchat.bot.openScreen',
  'appchat.bot.js.signupNext',
  'appchat.bot.js.signupDone',
  'appchat.bot.js.paidConfirming',
  'appchat.bot.js.askPaid',
  'appchat.bot.js.paidNoted',
  'appchat.bot.js.paidNoRequest',
  'appchat.bot.js.interview',
  'appchat.bot.js.offer',
  'appchat.bot.js.noInterview',
  'appchat.bot.js.guaranteeDay',
  'appchat.bot.js.guaranteeNotStarted',
  'appchat.bot.js.hits',
  'appchat.bot.js.refundStatus',
  'appchat.bot.askName',
  'appchat.bot.confirmName',
  'appchat.bot.nameChanged',
  'appchat.bot.nameSentForCheck',
  'appchat.bot.nameLocked',
  'appchat.bot.nameInvalid',
  'appchat.bot.biz.signAgreement',
  'appchat.bot.biz.waitingCheck',
  'appchat.bot.biz.payFirstHire',
  'appchat.bot.biz.ready',
  'appchat.bot.biz.resultsDue',
  'appchat.bot.biz.nextInterview',
  'appchat.bot.biz.noInterviews',
  'appchat.bot.biz.vacancies',
  'appchat.bot.ref.earnings',
  'appchat.bot.ref.payoutFailed',
  'appchat.bot.ref.upiInfo',
  'appchat.bot.fraud',
] as const;
export const SYSTEM_KEYS = [
  'appchat.sys.handoffNow',
  'appchat.sys.handoffLater',
  'appchat.sys.agentJoined',
  'appchat.sys.closedByAgent',
  'appchat.sys.closedByYou',
  'appchat.sys.callbackBooked',
] as const;
export type BotKey = (typeof BOT_KEYS)[number];
export type SystemKey = (typeof SYSTEM_KEYS)[number];
export type ChatKey = BotKey | SystemKey;

function dayAndTime(iso: unknown): { day: string; time: string } {
  const at = typeof iso === 'string' ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return { day: '', time: '' };
  const [day, time] = istDateTimeLabel(at).split(', ');
  return { day: day ?? '', time: time ?? '' };
}

function rupees(value: unknown): string {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? formatINR(value) : '';
}

function text(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

/** "10 AM", "6 PM", "9:30 AM" from "HH:MM". */
export function clockLabel(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const hour = ((h + 11) % 12) + 1;
  return `${m ? `${hour}:${String(m).padStart(2, '0')}` : hour} ${h < 12 ? 'AM' : 'PM'}`;
}

/**
 * The English of a bot or system message, for the console (agents read English) and as the stored `englishText`.
 * Short and plain. Amounts are written with ₹ so a Manager's answers have them hidden (money-visibility.ts).
 */
export function englishText(key: ChatKey, params: ChatParams | null | undefined): string {
  const p = params ?? {};
  switch (key) {
    case 'appchat.bot.greeting':
      return `Hello ${text(p.name) || 'there'}! I am Laboura's helper. Tap a button below.`;
    case 'appchat.bot.menuPrompt':
      return 'What would you like help with?';
    case 'appchat.bot.notUnderstood':
      return 'Sorry, for now I understand only the buttons. Pick one below, or tap Talk to a person.';
    case 'appchat.bot.cancelled':
      return 'Okay, nothing was changed.';
    case 'appchat.bot.openScreen':
      return 'Tap the button below to open the screen.';
    case 'appchat.bot.js.signupNext':
      return `Your next sign-up step: ${STEP_EN[p.step as ChatStep] ?? text(p.step)}. Tap below to continue.`;
    case 'appchat.bot.js.signupDone':
      return 'Your sign-up is complete.';
    case 'appchat.bot.js.paidConfirming':
      return 'You told us you paid. We are checking it with the bank. This can take up to 1 working day. We will message you when it is confirmed.';
    case 'appchat.bot.js.askPaid':
      return 'Your next step is the ₹499 payment. Did you already pay?';
    case 'appchat.bot.js.paidNoted':
      return 'Thank you. We are checking your payment with the bank. This can take up to 1 working day. We will message you when it is confirmed. Please do not pay again.';
    case 'appchat.bot.js.paidNoRequest':
      return 'We cannot find a payment request for you yet. Tap Talk to a person and our team will check it.';
    case 'appchat.bot.js.interview': {
      const { day, time } = dayAndTime(p.at);
      return `Your interview at ${text(p.business)} is on ${day} at ${time}.`;
    }
    case 'appchat.bot.js.offer': {
      const { day, time } = dayAndTime(p.at);
      const where = text(p.area) ? ` in ${text(p.area)}` : '';
      return `You have an interview offer: ${text(p.job)}${where}, on ${day} at ${time}. Reply in My jobs.`;
    }
    case 'appchat.bot.js.noInterview':
      return 'You have no interview or offer right now.';
    case 'appchat.bot.js.guaranteeDay':
      return `Day ${text(p.day)} of your ${text(p.total)}-day guarantee.`;
    case 'appchat.bot.js.guaranteeNotStarted':
      return 'Your guarantee has not started yet. It starts when your payment and your ID check are both done.';
    case 'appchat.bot.js.hits':
      return `You have ${text(p.count)} hits. A hit is a day of missed calls, an offer you said no to or did not answer, or an interview you missed.`;
    case 'appchat.bot.js.refundStatus':
      return `Refund: ${REFUND_EN[p.refund as ChatRefund] ?? text(p.refund)}.`;
    case 'appchat.bot.askName':
      return 'Please type your correct full name, as it is on your ID.';
    case 'appchat.bot.confirmName':
      return `Change your name to "${text(p.value)}"?`;
    case 'appchat.bot.nameChanged':
      return 'Done. Your name is changed.';
    case 'appchat.bot.nameSentForCheck':
      return 'Thank you. Our team will check this change and then update it.';
    case 'appchat.bot.nameLocked':
      return 'Your name cannot be changed in the app. Tap Talk to a person and our team will help.';
    case 'appchat.bot.nameInvalid':
      return 'That does not look like a full name. Please type it again, with no numbers.';
    case 'appchat.bot.biz.signAgreement':
      return 'Your next step is to sign the agreement.';
    case 'appchat.bot.biz.waitingCheck':
      return 'Your agreement is signed. Our team is checking your business.';
    case 'appchat.bot.biz.payFirstHire':
      return 'The first-hire payment is due before we can show you candidates.';
    case 'appchat.bot.biz.ready':
      return 'Your business is all set.';
    case 'appchat.bot.biz.resultsDue':
      return `${text(p.count)} interview results are waiting for you.`;
    case 'appchat.bot.biz.nextInterview': {
      const { day, time } = dayAndTime(p.at);
      return `Next interview: ${text(p.name)} on ${day} at ${time}.`;
    }
    case 'appchat.bot.biz.noInterviews':
      return 'You have no interviews right now.';
    case 'appchat.bot.biz.vacancies':
      return `Open vacancies: ${text(p.open)}. Drafts: ${text(p.draft)}.`;
    case 'appchat.bot.ref.earnings':
      return `Earnings. Due: ${rupees(p.duePaise)}. Approved: ${rupees(p.approvedPaise)}. Paid: ${rupees(p.paidPaise)}.`;
    case 'appchat.bot.ref.payoutFailed':
      return `Payment failed: ${rupees(p.amountPaise)} could not be paid to your UPI. Check your UPI details in Earnings. We pay it again once they are right.`;
    case 'appchat.bot.ref.upiInfo':
      return 'To change your UPI ID or bank account, open Earnings. We send a code to your number, and the change works after 48 hours.';
    case 'appchat.bot.fraud':
      return 'Thank you for telling us. A person from our team will look into it.';
    case 'appchat.sys.handoffNow':
      return 'An agent will reply soon.';
    case 'appchat.sys.handoffLater':
      return `Our team is online ${clockLabel(text(p.from) || '10:00')} to ${clockLabel(text(p.to) || '18:00')}. We will reply after ${clockLabel(text(p.from) || '10:00')}.`;
    case 'appchat.sys.agentJoined':
      return `${text(p.name)} from Laboura joined the chat.`;
    case 'appchat.sys.closedByAgent':
      return 'Laboura closed this chat. You can start a new chat any time.';
    case 'appchat.sys.closedByYou':
      return 'You closed this chat.';
    case 'appchat.sys.callbackBooked':
      return 'We will call you back soon.';
  }
}

// ─── Agent hours ───────────────────────────────────────────────────────────

/** Read by name so the setting-names check sees it. */
const HOURS_SETTING = 'APP_CHAT_HOURS';
export const DEFAULT_APP_CHAT_HOURS = { from: '10:00', to: '18:00' } as const;

export interface AppChatHours {
  from: string;
  to: string;
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * When agents answer app chats, in IST: APP_CHAT_HOURS ("10:00-18:00", the default; owner 21 Dec 2026).
 * A value that does not read as two times, the first before the second, is ignored (the default holds).
 */
export function appChatHours(env: NodeJS.ProcessEnv = process.env): AppChatHours {
  const raw = env[HOURS_SETTING]?.trim() ?? '';
  const match = /^(\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})$/.exec(raw);
  if (!match || !HHMM.test(match[1]) || !HHMM.test(match[2])) return { ...DEFAULT_APP_CHAT_HOURS };
  const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
  if (minutes(match[1]) >= minutes(match[2])) return { ...DEFAULT_APP_CHAT_HOURS };
  return { from: match[1], to: match[2] };
}

/** Inside the agents' hours now (IST; from inclusive, to exclusive). */
export function agentsOnline(now: Date, hours: AppChatHours): boolean {
  const minute = istMinuteOfDay(now);
  const at = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
  return minute >= at(hours.from) && minute < at(hours.to);
}
