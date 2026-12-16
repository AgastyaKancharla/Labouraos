import { OFFICE_HOURS_TEXT } from '../../common/office-hours';

/**
 * The WhatsApp details bot (owner decision, 16 Dec 2026): a new person (no job
 * seeker, business or partner record on the number) writes to Laboura on
 * WhatsApp and a short bot asks one question at a time, day and night, so the
 * agent who calls back already knows who they are and what they want.
 *
 *   1. job or staff?          (1 / 2; unclear: asked once more, then "not sure")
 *   2. name
 *   3a. job:   work, area
 *   3b. staff: business name, staff needed and how many, area
 *   end: "we will call you shortly" in office hours, "we are closed" otherwise.
 *
 * This file is only the rules (no database, no clock): the service in
 * whatsapp-bot.service.ts stores the state and sends the messages.
 */
export type BotKind = 'job' | 'staff' | 'unsure';

export type BotStep = 'kind' | 'name' | 'work' | 'job_area' | 'business' | 'staff_needed' | 'biz_area';

/** What the person answered. Personal data: kept on the conversation only, never in the audit log. */
export interface BotAnswers {
  kind?: BotKind;
  /** How many times the first question was not understood. */
  kindTries?: number;
  name?: string;
  work?: string;
  businessName?: string;
  staffNeeded?: string;
  area?: string;
}

export const BOT_TEXT = {
  welcome: 'Welcome to Laboura! Are you looking for a job or looking for staff? Reply 1 for a job, 2 for staff.',
  kindAgain: 'Sorry, we did not understand. Are you looking for a job or looking for staff? Reply 1 for a job, 2 for staff.',
  name: 'What is your name?',
  work: 'What work do you do? For example: cook, waiter, driver, housekeeping, security guard.',
  jobArea: 'Which area of Bengaluru do you live in?',
  business: 'What is your business name?',
  staffNeeded: 'What staff do you need, and how many?',
  bizArea: 'Which area is your business in?',
  keepMessaging: 'You can keep messaging here if you want to add anything.',
} as const;

/** The longest answer kept (a name, a trade, an area). */
export const MAX_BOT_ANSWER = 120;

/** The first word of the name, or "there" when we have none. */
export function botFirstName(name: string | undefined): string {
  return (name ?? '').trim().split(/\s+/)[0] || 'there';
}

/** The closing message: office hours decide between "shortly" and "when we open". */
export function botEndText(name: string | undefined, officeOpen: boolean): string {
  const first = botFirstName(name);
  const line = officeOpen
    ? `Thank you, ${first}! Our team will call you shortly.`
    : `Thank you, ${first}! We are closed now (${OFFICE_HOURS_TEXT}). Our team will call you when we open.`;
  return `${line}\n\n${BOT_TEXT.keepMessaging}`;
}

/** 1 / 2 or a plain word for it. Null when it cannot be told (or when both are mentioned). */
export function parseKindAnswer(text: string): 'job' | 'staff' | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  if (/^(1|one)\b/.test(t)) return 'job';
  if (/^(2|two)\b/.test(t)) return 'staff';
  const job = /\b(jobs?|work|naukri|employment|vacancy)\b/.test(t);
  const staff = /\b(staff|workers?|employees?|hire|hiring|manpower|labou?rs?|recruit\w*)\b/.test(t);
  if (job && !staff) return 'job';
  if (staff && !job) return 'staff';
  return null;
}

/** One free-text answer: one line, single spaces, at most MAX_BOT_ANSWER characters. */
export function cleanAnswer(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, MAX_BOT_ANSWER);
}

export interface BotTurn {
  /** The step the bot now waits on; null when the questions are finished. */
  step: BotStep | null;
  answers: BotAnswers;
  /** What to send, in order. */
  replies: string[];
}

/** The very first message to a new person. */
export function botStart(): BotTurn {
  return { step: 'kind', answers: {}, replies: [BOT_TEXT.welcome] };
}

function finish(answers: BotAnswers, officeOpen: boolean): BotTurn {
  return { step: null, answers, replies: [botEndText(answers.name, officeOpen)] };
}

/**
 * The person answered the question the bot is waiting on. An empty answer
 * (nothing but spaces) changes nothing and asks nothing new.
 */
export function botNext(step: BotStep, previous: BotAnswers, text: string, officeOpen: boolean): BotTurn {
  const answers: BotAnswers = { ...previous };
  const value = cleanAnswer(text);
  if (!value) return { step, answers, replies: [] };
  switch (step) {
    case 'kind': {
      const kind = parseKindAnswer(text);
      if (kind) {
        answers.kind = kind;
        return { step: 'name', answers, replies: [BOT_TEXT.name] };
      }
      // Not understood: ask once more, then carry on as "not sure".
      if ((answers.kindTries ?? 0) < 1) {
        answers.kindTries = (answers.kindTries ?? 0) + 1;
        return { step: 'kind', answers, replies: [BOT_TEXT.kindAgain] };
      }
      answers.kind = 'unsure';
      return { step: 'name', answers, replies: [BOT_TEXT.name] };
    }
    case 'name':
      answers.name = value;
      if (answers.kind === 'job') return { step: 'work', answers, replies: [BOT_TEXT.work] };
      if (answers.kind === 'staff') return { step: 'business', answers, replies: [BOT_TEXT.business] };
      return finish(answers, officeOpen);
    case 'work':
      answers.work = value;
      return { step: 'job_area', answers, replies: [BOT_TEXT.jobArea] };
    case 'job_area':
      answers.area = value;
      return finish(answers, officeOpen);
    case 'business':
      answers.businessName = value;
      return { step: 'staff_needed', answers, replies: [BOT_TEXT.staffNeeded] };
    case 'staff_needed':
      answers.staffNeeded = value;
      return { step: 'biz_area', answers, replies: [BOT_TEXT.bizArea] };
    case 'biz_area':
      answers.area = value;
      return finish(answers, officeOpen);
  }
}

export function isBotStep(value: unknown): value is BotStep {
  return typeof value === 'string' && ['kind', 'name', 'work', 'job_area', 'business', 'staff_needed', 'biz_area'].includes(value);
}

/** What an agent sees ("Details from the bot"): null when the bot never asked anything or got no answer. */
export interface BotDetails {
  lookingFor: 'job' | 'staff' | 'unsure' | null;
  name: string | null;
  /** The work (a job seeker) or the business name (staff wanted). */
  workOrBusiness: string | null;
  /** How many and which staff, when staff is wanted. */
  staffNeeded: string | null;
  area: string | null;
  finished: boolean;
}

export function botDetailsOf(botAnswers: unknown, botDoneAt: Date | null): BotDetails | null {
  const a = (botAnswers && typeof botAnswers === 'object' && !Array.isArray(botAnswers) ? botAnswers : null) as BotAnswers | null;
  if (!a || !(a.kind || a.name || a.work || a.businessName || a.staffNeeded || a.area)) return null;
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, MAX_BOT_ANSWER) : null);
  return {
    lookingFor: a.kind === 'job' || a.kind === 'staff' || a.kind === 'unsure' ? a.kind : null,
    name: str(a.name),
    workOrBusiness: str(a.kind === 'staff' ? a.businessName : a.work),
    staffNeeded: str(a.staffNeeded),
    area: str(a.area),
    finished: botDoneAt !== null,
  };
}
