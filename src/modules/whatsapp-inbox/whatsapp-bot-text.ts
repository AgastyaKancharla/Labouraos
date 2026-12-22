import { OFFICE_CLOSE_MINUTE, OFFICE_HOURS_TEXT, OFFICE_OPEN_MINUTE } from '../../common/office-hours';

/**
 * EVERY word the WhatsApp details bot sends (details bot v2, owner, 18 Dec 2026): each message,
 * each button title, the voice-note, nudge, under-18, call-me and closing texts. Change the words
 * here and nowhere else; the rules (whatsapp-bot.ts) only pick which message goes.
 *
 * Language: Kannada first, then a short English line (the owner's recommended choice, still to be
 * confirmed). To switch, change BOT_LANGUAGES only: ['kn', 'en'] (today), ['en'] English only,
 * ['kn'] Kannada only, ['en', 'kn'] English first.
 *
 * Button titles: Meta allows at most 20 characters (whatsapp-bot.spec.ts checks every title in
 * every language setting). Each button has its Kannada title, its English title, and `both`, the
 * title used when both languages show.
 */
export type BotLanguage = 'kn' | 'en';

/** The languages of every bot message, in order. */
export const BOT_LANGUAGES: readonly BotLanguage[] = ['kn', 'en'];

/** Between the Kannada part and the English part of one message. */
export const LANGUAGE_GAP = '\n\n';

/** One message in each language. */
export interface Words {
  kn: string;
  en: string;
}

/** One reply button: its id (comes back as interactiveId when tapped) and its title in each language. */
export interface ButtonWords {
  id: string;
  kn: string;
  en: string;
  /** The title when both languages show. */
  both: string;
}

/** Meta's limit for a reply button's title. */
export const BUTTON_TITLE_MAX = 20;

/** The message as sent: the languages of BOT_LANGUAGES in order, with LANGUAGE_GAP between them. */
export function render(words: Words, languages: readonly BotLanguage[] = BOT_LANGUAGES): string {
  return languages.map((l) => words[l]).join(LANGUAGE_GAP);
}

/** A button's title as sent. */
export function buttonTitle(button: ButtonWords, languages: readonly BotLanguage[] = BOT_LANGUAGES): string {
  return languages.length > 1 ? button.both : button[languages[0] ?? 'en'];
}

/** Two messages as one (an opening line and the first question): each language keeps its own lines together. */
export function joinWords(first: Words, second: Words): Words {
  return { kn: `${first.kn}\n${second.kn}`, en: `${first.en} ${second.en}` };
}

/** The office number given to businesses at the end (owner, 18 Dec 2026). */
export const OFFICE_PHONE_TEXT = '080 4831 8000';

/**
 * Office hours in Kannada. Keep in step with OFFICE_HOURS_TEXT (src/common/office-hours.ts):
 * whatsapp-bot.spec.ts fails when the hours there change, so this line is not forgotten.
 */
export const OFFICE_HOURS_KN = 'ಸೋಮವಾರ–ಶನಿವಾರ, ಬೆಳಿಗ್ಗೆ 9 ರಿಂದ ಸಂಜೆ 7';
/** The hours the Kannada line above was written for (checked by the spec). */
export const OFFICE_HOURS_WRITTEN_FOR = { text: OFFICE_HOURS_TEXT, open: OFFICE_OPEN_MINUTE, close: OFFICE_CLOSE_MINUTE };

function hello(first: string | null): Words {
  return { kn: first ? `ಧನ್ಯವಾದ ${first}!` : 'ಧನ್ಯವಾದ!', en: first ? `Thank you, ${first}!` : 'Thank you!' };
}

const KEEP_MESSAGING: Words = {
  kn: 'ಇನ್ನೇನಾದ್ರೂ ಹೇಳೋದಿದ್ರೆ ಇಲ್ಲೇ ಮೆಸೇಜ್ ಮಾಡಿ.',
  en: 'You can keep messaging here.',
};

const WE_WILL_CALL: Words = {
  kn: 'ನಿಮ್ಮ ವಿವರ ನಮಗೆ ಸಿಕ್ತು. ನಮ್ಮ ಟೀಮ್ ಕಡೆಯಿಂದ ಬೇಗ ಕಾಲ್ ಬರುತ್ತೆ.',
  en: 'Our team will call you soon.',
};

const WE_ARE_CLOSED: Words = {
  kn: `ನಿಮ್ಮ ವಿವರ ನಮಗೆ ಸಿಕ್ತು. ಈಗ ಆಫೀಸ್ ಮುಚ್ಚಿದೆ (${OFFICE_HOURS_KN}). ಆಫೀಸ್ ತೆಗೆದ ಮೇಲೆ ನಮ್ಮ ಟೀಮ್ ಕಡೆಯಿಂದ ಕಾಲ್ ಬರುತ್ತೆ.`,
  en: `We are closed now (${OFFICE_HOURS_TEXT}). Our team will call you when we open.`,
};

const OFFICE_NUMBER: Words = {
  kn: `ಏನಾದ್ರೂ ಬೇಕಿದ್ರೆ ಆಫೀಸ್ ನಂಬರ್ ${OFFICE_PHONE_TEXT} ಗೆ ಕಾಲ್ ಮಾಡಿ.`,
  en: `Office: ${OFFICE_PHONE_TEXT}.`,
};

function lines(...parts: Words[]): Words {
  return { kn: parts.map((p) => p.kn).join(' '), en: parts.map((p) => p.en).join(' ') };
}

export const BOT_WORDS = {
  // ---------------------------------------------------------------- start
  /** "hi" or anything unclear as the first message: welcome, then the Job / Staff buttons. */
  welcome: {
    kn: 'ನಮಸ್ಕಾರ! Laboura ಗೆ ಸ್ವಾಗತ. ನಿಮಗೆ ಕೆಲಸ ಬೇಕಾ? ಅಥವಾ ನಿಮ್ಮ ಅಂಗಡಿ, ಹೋಟೆಲ್, ಕಂಪನಿಗೆ ಸ್ಟಾಫ್ ಬೇಕಾ?',
    en: 'Welcome to Laboura! Do you want a job, or do you need staff?',
  },
  /** The Job / Staff question on its own (the nudge asks it again with this). */
  askKind: {
    kn: 'ನಿಮಗೆ ಕೆಲಸ ಬೇಕಾ, ಅಥವಾ ಸ್ಟಾಫ್ ಬೇಕಾ?',
    en: 'Do you want a job, or do you need staff?',
  },
  /** The first answer was not understood: asked once more, with the same buttons. */
  kindAgain: {
    kn: 'ಕ್ಷಮಿಸಿ, ಅರ್ಥ ಆಗಲಿಲ್ಲ. ನಿಮಗೆ ಕೆಲಸ ಬೇಕಾ, ಅಥವಾ ಸ್ಟಾಫ್ ಬೇಕಾ?',
    en: 'Sorry, we did not understand. Do you want a job, or do you need staff?',
  },
  /** Opening line when the job is known (from the ad or their words); the next question follows in the same message. */
  introJobKnown: (trade: string): Words => ({
    kn: `ನಮಸ್ಕಾರ! Laboura ಗೆ ಸ್ವಾಗತ. ${trade} ಕೆಲಸದ ಬಗ್ಗೆ ಮೆಸೇಜ್ ಮಾಡಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದ. ಕೆಲವು ಚಿಕ್ಕ ಪ್ರಶ್ನೆ ಕೇಳ್ತೀವಿ.`,
    en: `Welcome to Laboura! Thanks for asking about the ${trade} job. A few quick questions.`,
  }),
  /** Opening line for a job seeker whose kind of job is not known yet (an "all jobs" ad, "I want a job"). */
  introJob: {
    kn: 'ನಮಸ್ಕಾರ! Laboura ಗೆ ಸ್ವಾಗತ. ಕೆಲಸ ಹುಡುಕೋಕೆ ನಾವು ಸಹಾಯ ಮಾಡ್ತೀವಿ. ಕೆಲವು ಚಿಕ್ಕ ಪ್ರಶ್ನೆ ಕೇಳ್ತೀವಿ.',
    en: 'Welcome to Laboura! We will help you find a job. A few quick questions.',
  },
  /** Opening line for a business ("need 2 cooks", "I need staff"). */
  introStaff: {
    kn: 'ನಮಸ್ಕಾರ! Laboura ಗೆ ಸ್ವಾಗತ. ನಿಮಗೆ ಸ್ಟಾಫ್ ಹುಡುಕೋಕೆ ನಾವು ಸಹಾಯ ಮಾಡ್ತೀವಿ. ಕೆಲವು ಚಿಕ್ಕ ಪ್ರಶ್ನೆ ಕೇಳ್ತೀವಿ.',
    en: 'Welcome to Laboura! We will help you find staff. A few quick questions.',
  },

  // ---------------------------------------------------------------- job seeker
  askTrade: {
    kn: 'ನಿಮಗೆ ಯಾವ ಕೆಲಸ ಬೇಕು? ಉದಾಹರಣೆ: ಅಡುಗೆ, ಡ್ರೈವರ್, ಹೌಸ್ ಕೀಪಿಂಗ್, ಸೆಕ್ಯೂರಿಟಿ.',
    en: 'What kind of job do you want? For example: cook, driver, housekeeping, security.',
  },
  askName: {
    kn: 'ನಿಮ್ಮ ಹೆಸರು ಏನು?',
    en: 'What is your name?',
  },
  askAge: {
    kn: 'ನಿಮ್ಮ ವಯಸ್ಸು ಎಷ್ಟು? (ಉದಾ: 25)',
    en: 'How old are you? (for example 25)',
  },
  /** The age was not a number: asked once more, then the bot moves on. */
  ageAgain: {
    kn: 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ವಯಸ್ಸನ್ನು ನಂಬರ್ ಮಾತ್ರ ಕಳಿಸಿ (ಉದಾ: 25).',
    en: 'Please send your age as a number, for example 25.',
  },
  /** Under the adult age (PricingPolicy.adultMinimumAge, 18): one polite stop; the bot ends, the agent still sees the chat. */
  underAge: (minAge: number): Words => ({
    kn: `ಧನ್ಯವಾದ. ಕ್ಷಮಿಸಿ, ನಾವು ${minAge} ವರ್ಷ ತುಂಬಿದವರಿಗೆ ಮಾತ್ರ ಕೆಲಸ ಕೊಡಿಸ್ತೀವಿ. ${minAge} ವರ್ಷ ಆದಮೇಲೆ ದಯವಿಟ್ಟು ಮತ್ತೆ ಮೆಸೇಜ್ ಮಾಡಿ.`,
    en: `Thank you. Sorry, we can only find jobs for people aged ${minAge} or above. Please message us again when you are ${minAge}.`,
  }),
  askStayArea: {
    kn: 'ನೀವು ಈಗ ಯಾವ ಏರಿಯಾದಲ್ಲಿ ಇದ್ದೀರಿ? (ಉದಾ: ಜಯನಗರ)',
    en: 'Which area do you stay in now? (for example Jayanagar)',
  },
  askWorkArea: {
    kn: 'ನೀವು ಯಾವ ಏರಿಯಾದಲ್ಲಿ ಕೆಲಸ ಮಾಡೋಕೆ ಇಷ್ಟಪಡ್ತೀರಿ?',
    en: 'Which area would you like to work in?',
  },
  /** With the three "when can you start" buttons. */
  askStart: {
    kn: 'ಯಾವಾಗಿಂದ ಕೆಲಸಕ್ಕೆ ಬರಬಹುದು?',
    en: 'When can you start? Today or tomorrow, this week, or later?',
  },
  startAgain: {
    kn: 'ಕ್ಷಮಿಸಿ, ಅರ್ಥ ಆಗಲಿಲ್ಲ. ಯಾವಾಗಿಂದ ಕೆಲಸಕ್ಕೆ ಬರಬಹುದು?',
    en: 'Sorry, we did not understand. When can you start?',
  },
  /** The one details message (owner, 22 Dec 2026): this line, then the numbered items still needed. */
  sendTogether: {
    kn: 'ದಯವಿಟ್ಟು ಇವೆಲ್ಲಾ ಒಂದೇ ಮೆಸೇಜ್‌ನಲ್ಲಿ ಕಳಿಸಿ:',
    en: 'Please send these in one message:',
  },
  /** The end for a job seeker (and for someone who never said job or staff). */
  thanksJob: (firstName: string | null, officeOpen: boolean): Words =>
    lines(hello(firstName), officeOpen ? WE_WILL_CALL : WE_ARE_CLOSED, KEEP_MESSAGING),

  // ---------------------------------------------------------------- business
  askBusiness: {
    kn: 'ನಿಮ್ಮ ಬಿಸಿನೆಸ್ / ಅಂಗಡಿ ಹೆಸರು ಏನು?',
    en: 'What is your business name?',
  },
  askStaffNeeded: {
    kn: 'ನಿಮಗೆ ಯಾವ ಸ್ಟಾಫ್ ಬೇಕು, ಎಷ್ಟು ಜನ? (ಉದಾ: 2 ಅಡುಗೆಯವರು, 1 ಕ್ಲೀನರ್)',
    en: 'Which staff do you need, and how many? (for example 2 cooks, 1 cleaner)',
  },
  askBizArea: {
    kn: 'ನಿಮ್ಮ ಬಿಸಿನೆಸ್ ಯಾವ ಏರಿಯಾದಲ್ಲಿ ಇದೆ?',
    en: 'Which area is your business in?',
  },
  askOwnerName: {
    kn: 'ನಿಮ್ಮ ಹೆಸರು ಏನು?',
    en: 'And your name?',
  },
  /** The end for a business, with the office number. */
  thanksStaff: (firstName: string | null, officeOpen: boolean): Words =>
    lines(hello(firstName), officeOpen ? WE_WILL_CALL : WE_ARE_CLOSED, OFFICE_NUMBER),

  // ---------------------------------------------------------------- any time
  /** They asked for a call ("call me", "agent", "call madi"): the bot stops, the chat is marked "Wants a call". */
  callMeOk: (officeOpen: boolean): Words =>
    officeOpen
      ? { kn: 'ಸರಿ, ನಮ್ಮ ಟೀಮ್ ಕಡೆಯಿಂದ ಆದಷ್ಟು ಬೇಗ ಕಾಲ್ ಬರುತ್ತೆ.', en: 'Sure, our team will call you as soon as possible.' }
      : {
          kn: `ಸರಿ. ಈಗ ಆಫೀಸ್ ಮುಚ್ಚಿದೆ (${OFFICE_HOURS_KN}). ಆಫೀಸ್ ತೆಗೆದ ತಕ್ಷಣ ನಮ್ಮ ಟೀಮ್ ಕಡೆಯಿಂದ ಕಾಲ್ ಬರುತ್ತೆ.`,
          en: `Sure. We are closed now (${OFFICE_HOURS_TEXT}). Our team will call you when we open.`,
        },
  /** A voice note while the bot waits on an answer: one acknowledgement, then the bot waits on the same question. */
  voiceNote: {
    kn: 'ನಿಮ್ಮ ವಾಯ್ಸ್ ಮೆಸೇಜ್ ಸಿಕ್ತು, ಧನ್ಯವಾದ. ನಮ್ಮವರು ಅದನ್ನು ಕೇಳ್ತಾರೆ. ಈಗ ದಯವಿಟ್ಟು ಮೇಲಿನ ಪ್ರಶ್ನೆಗೆ ಟೈಪ್ ಮಾಡಿ ಉತ್ತರ ಕೊಡಿ.',
    en: 'Got your voice message, thank you. Our team will listen to it. Please type your answer to the question above.',
  },
  /** 30 minutes of quiet while the bot waits: once per chat, then the same question again in the same message. */
  nudge: {
    kn: 'ನಮಸ್ಕಾರ, ನಿಮ್ಮ ಉತ್ತರಕ್ಕೆ ಕಾಯ್ತಾ ಇದ್ದೀವಿ.',
    en: 'Hello, we are waiting for your answer.',
  },
  /** The nudge of the one details message: this line, then only the items still missing. */
  nudgeMissing: {
    kn: 'ಇವಿಷ್ಟು ವಿವರ ಇನ್ನೂ ಬೇಕು. ಒಂದೇ ಮೆಸೇಜ್‌ನಲ್ಲಿ ಕಳಿಸಿ:',
    en: 'We still need these. Please send them in one message:',
  },
  /** Only when the provider cannot send buttons: the numbered choices go as text, then this line. */
  replyWithNumber: (numbers: string): Words => ({
    kn: `ಉತ್ತರಕ್ಕೆ ನಂಬರ್ ಕಳಿಸಿ: ${numbers}`,
    en: `Reply ${numbers}`,
  }),
} as const;

/** The items of the one details message, by the field each one fills. The order is chosen in whatsapp-bot.ts. */
export const BOT_ITEMS = {
  job: {
    name: { kn: 'ನಿಮ್ಮ ಹೆಸರು', en: 'Name' },
    work: { kn: 'ಯಾವ ಕೆಲಸ ಬೇಕು', en: 'Which work you want' },
    age: { kn: 'ವಯಸ್ಸು', en: 'Age' },
    stayArea: { kn: 'ನೀವು ಇರೋ ಏರಿಯಾ', en: 'Area you stay in' },
    workArea: { kn: 'ಕೆಲಸ ಮಾಡೋಕೆ ಇಷ್ಟ ಇರೋ ಏರಿಯಾ', en: 'Area you want to work in' },
    start: { kn: 'ಯಾವಾಗಿಂದ ಕೆಲಸಕ್ಕೆ ಬರಬಹುದು', en: 'When you can start' },
  },
  staff: {
    businessName: { kn: 'ಬಿಸಿನೆಸ್ / ಅಂಗಡಿ ಹೆಸರು', en: 'Business name' },
    staffNeeded: { kn: 'ಯಾವ ಸ್ಟಾಫ್ ಬೇಕು, ಎಷ್ಟು ಜನ', en: 'Which staff and how many' },
    area: { kn: 'ಬಿಸಿನೆಸ್ ಇರೋ ಏರಿಯಾ', en: 'Area of the business' },
    name: { kn: 'ನಿಮ್ಮ ಹೆಸರು', en: 'Your name' },
  },
} as const satisfies Record<string, Record<string, Words>>;

/** A heading (one or two messages' worth of words) and a numbered list under it, each language keeping its own. */
export function numberedList(heading: Words, items: readonly Words[]): Words {
  const list = (l: BotLanguage) => items.map((item, i) => `${i + 1}. ${item[l]}`).join('\n');
  return { kn: `${heading.kn}\n${list('kn')}`, en: `${heading.en}\n${list('en')}` };
}

/** The opening lines say "a few quick questions": true when the bot asks one by one, wrong above the one list. */
const FEW_QUESTIONS: Words = { kn: ' ಕೆಲವು ಚಿಕ್ಕ ಪ್ರಶ್ನೆ ಕೇಳ್ತೀವಿ.', en: ' A few quick questions.' };

/** The opening line over the one list, with an empty line between them (owner, 22 Dec 2026: clean, spaced messages). */
export function stackWords(first: Words, second: Words): Words {
  return {
    kn: `${first.kn.replace(FEW_QUESTIONS.kn, '')}\n\n${second.kn}`,
    en: `${first.en.replace(FEW_QUESTIONS.en, '')}\n\n${second.en}`,
  };
}

export const BOT_BUTTONS = {
  /** The welcome's two buttons. */
  kind: [
    { id: 'kind_job', kn: 'ಕೆಲಸ ಬೇಕು', en: 'I want a job', both: 'ಕೆಲಸ ಬೇಕು (Job)' },
    { id: 'kind_staff', kn: 'ಸ್ಟಾಫ್ ಬೇಕು', en: 'I need staff', both: 'ಸ್ಟಾಫ್ ಬೇಕು (Staff)' },
  ],
  /** "When can you start?" */
  start: [
    { id: 'start_soon', kn: 'ಇಂದು/ನಾಳೆ', en: 'Today or tomorrow', both: 'ಇಂದು/ನಾಳೆ (1-2 days)' },
    { id: 'start_week', kn: 'ಈ ವಾರ', en: 'This week', both: 'ಈ ವಾರ (This week)' },
    { id: 'start_later', kn: 'ಆಮೇಲೆ', en: 'Later', both: 'ಆಮೇಲೆ (Later)' },
  ],
} as const satisfies Record<string, readonly ButtonWords[]>;

/** The choices as text, for a provider without buttons: "1. ಕೆಲಸ ಬೇಕು (Job)" lines and "Reply 1 / 2". */
export function numberedChoices(buttons: ReadonlyArray<{ title: string }>, languages: readonly BotLanguage[] = BOT_LANGUAGES): string {
  const list = buttons.map((b, i) => `${i + 1}. ${b.title}`).join('\n');
  const numbers = buttons.map((_, i) => String(i + 1)).join(' / ');
  return `${list}\n\n${render(BOT_WORDS.replyWithNumber(numbers), languages)}`;
}
