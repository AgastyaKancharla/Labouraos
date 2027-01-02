/**
 * The closed list of runtime switches (owner, 21 Dec 2026). The CEO turns a new feature on or off from the app; nothing
 * outside this list can be set. Keys that start with "_" are internal (job cursors): never listed, never set by the API.
 */
export type SwitchRole = 'ceo' | 'manager';

export interface SwitchDefinition {
  key: string;
  /** Plain words for the CEO screen. */
  label: string;
  description: string;
  /** Values the API accepts. 'codes' means a comma list of staff codes (inbox_screen only). */
  allowed: readonly string[];
  allowsCodes?: boolean;
  default: string;
  /** Who may change it. */
  changeableBy: readonly SwitchRole[];
}

/** The Laboura app's "Jobs for me", "People for my vacancy" and "Interested" (`jobsAndPeople` in the customer app's GET /config). */
export const APP_JOBS_AND_PEOPLE_SWITCH = 'app_jobs_and_people';

/** Paying by UPI inside the Laboura app (`appPayments` in the customer app's GET /config; common/customer-auth/app-payment.ts). */
export const APP_UPI_PAYMENT_SWITCH = 'app_upi_payment';

/** PIN sign-in: a WhatsApp code proves the number once, before the PIN is set (customer-pin.service.ts). */
export const APP_SIGNUP_CODE_SWITCH = 'app_signup_code';

/** Paid interviews in the Laboura app: free matching, the business pays first, then the job seeker (modules/app-meeting). */
export const APP_INTERVIEWS_SWITCH = 'app_interviews';

/** Job seekers pay nothing for interviews fixed in the Laboura app (in case the lawyer says the fee may not be taken). */
export const APP_FREE_JOB_SEEKERS_SWITCH = 'app_job_seekers_free';

/** Is a new business checked before it fixes and pays for an interview in the Laboura app? */
export const APP_BUSINESS_CHECK_SWITCH = 'app_business_check';

// The new Laboura app (docs/customer-app-api.md §30). Every one is off until the CEO turns it on.
/** PIN sign-in on the server, but the app signs in with a WhatsApp code every time. */
export const APP_CODE_SIGN_IN_SWITCH = 'app_code_sign_in';
/** A job seeker applies only after the fee and the ID check; businesses get "People who applied". */
export const APP_PAY_TO_APPLY_SWITCH = 'app_pay_to_apply';
/** A blurred photo before the business pays, the clear one after. */
export const APP_BLURRED_PHOTOS_SWITCH = 'app_blurred_photos';
/** Permissions asked one by one, at the moment each is needed. */
export const APP_STAGED_PERMISSIONS_SWITCH = 'app_staged_permissions';
/** The app's own data notice, job seeker terms and business agreement 2.0. */
export const APP_BLUE_TERMS_SWITCH = 'app_blue_terms';
/** A fixed interview's two sides reach each other through Laboura. */
export const APP_CALLS_SWITCH = 'app_calls';
/** Complaints, "money back" and "none of these times suit me" from the app. */
export const APP_REQUESTS_SWITCH = 'app_requests';

/** How many waiting people each call agent is given a day (telephony/missed-call-assigner.service.ts). */
export const MISSED_CALLS_A_DAY_SWITCH = 'missed_calls_a_day';

export const RUNTIME_SWITCHES: readonly SwitchDefinition[] = [
  {
    key: 'automatic_hits',
    label: 'Automatic hits and the 3-hit switch-off',
    description: 'Off (paused, owner 26 Dec 2026): the software records no hit by itself (no pickup, no-show, offer declined, no reply to an offer) and a hit never switches a profile off at 3. A hit a staff member records by hand is still kept, but never switches a profile off either. Declined offers and no-shows are still saved on the interview. On: the rule works as in the terms (3 hits switch the profile off). Turn it on only when the owner says so.',
    allowed: ['on', 'off'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: 'outcome_gate',
    label: 'Outcome screen after a call',
    description: 'After an answered call the agent must choose how it went before the next call. Off removes the full-screen step.',
    allowed: ['on', 'off'],
    default: 'on',
    changeableBy: ['ceo'],
  },
  {
    key: 'inbox_items',
    label: 'Inbox items (watching only)',
    description: 'Shadow mode: the server fills the one-line-per-person Inbox table from calls and chats. Nobody sees it and nothing changes for agents.',
    allowed: ['off', 'shadow'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: 'inbox_screen',
    label: 'Inbox screen for agents',
    description: 'Shows the new Inbox screen. On is for everyone; or type staff codes separated by commas to show it to those people only.',
    allowed: ['off', 'on'],
    allowsCodes: true,
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: 'inbox_assign',
    label: 'One hand-out of chats and calls',
    description: 'The new way of giving chats and missed calls to agents (at most 15 each, priority order). Off keeps today\'s way.',
    allowed: ['off', 'on'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: 'flood_mode',
    label: 'Flood mode',
    description: 'For a day with far more leads than usual: the board shows the waiting line and Team Leads can give out the next 20.',
    allowed: ['off', 'on'],
    default: 'off',
    changeableBy: ['ceo', 'manager'],
  },
  {
    key: 'flood_texts',
    label: 'Flood reply text',
    description: 'During a flood the bot tells new people that we will message or call within 1 working day (English and Kannada).',
    allowed: ['off', 'on'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: 'keep_in_line',
    label: 'Keep-in-line message',
    description: 'One short message to people still waiting after 20 hours, so the 24-hour WhatsApp window does not close on them.',
    allowed: ['off', 'on'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: 'registration_selfie_id',
    label: 'Selfie and ID check on call-centre links',
    description: 'Off: links sent from the call centre ask only for consent (terms). The payment link is sent separately. On: the selfie and ID check come back. Field agent links are not affected.',
    allowed: ['off', 'on'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: 'link_chat_only',
    label: 'Links go as a chat message',
    description: 'For the registration, agreement, partner and payment links. On: a normal chat message when the person wrote in the last 24 hours, otherwise the approved template. Off: always the template.',
    allowed: ['on', 'off'],
    default: 'on',
    changeableBy: ['ceo'],
  },
  {
    key: 'auto_messages',
    label: 'Automatic messages',
    description: 'On: the software sends reminders and replies by itself (missed-call replies, "registration stopped" and other steps-left reminders, "we tried to call you", scheduled follow-ups). Off: none of these go; a message an agent sends by pressing a button or typing in a chat, a receipt, an interview message and a verification code still go. Owner, 22 Dec 2026: Meta lets us start about 250 conversations a day.',
    allowed: ['on', 'off'],
    default: 'on',
    changeableBy: ['ceo'],
  },
  {
    key: 'old_form_bot',
    label: 'Old form bot (before Inyora)',
    description: 'Owner, 30 Dec 2026: turned off, to be removed later. Off: the old question list ("send these in one message", "our team will call you") goes to nobody, also when Inyora is off; the chat simply waits for the agent. On: a new person gets the old list again when Inyora does not answer them.',
    allowed: ['on', 'off'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: 'bot_one_message',
    label: 'WhatsApp bot asks everything in one message',
    description: 'On: a new person gets all the questions in one WhatsApp message (fewer messages to pay for). Off: the old way, one question at a time. Chats already started carry on the way they began.',
    allowed: ['on', 'off'],
    default: 'on',
    changeableBy: ['ceo'],
  },
  {
    key: 'all_chats_to',
    label: 'All WhatsApp chats to',
    description: 'Type the staff codes of call agents (for example CA-00005, or CA-00005,CA-00006). A chat of a person a call agent has called, or whose call that agent took, stays with / goes to that agent (whoever talked with them comes first; calls from 28 Dec 2026 only). An agent gets no other chat. Everything else goes to the chosen accounts, shared equally, within about 3 minutes, old chats too. A chat you hand to someone else by hand after that stays there. Off: new chats are shared among the agents as usual; chats already moved stay where they are.',
    allowed: ['off'],
    allowsCodes: true,
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: 'two_part_fee',
    label: 'Job seeker fee in two parts (₹99 now, ₹400 later)',
    description: 'On: the ₹499 is taken in two parts. ₹99 up front, and ₹400 later when the job is finalised, which the agent sends with the "₹400 balance" button. The 30 days start on the day the ₹99 is received and the ₹400 never restarts them. A refund gives back only what the person paid. Off: the ₹400 button is hidden and refused, and everything works as before.',
    allowed: ['on', 'off'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: 'terms_two_part',
    label: 'Terms and agreement match the payment taken',
    description: 'On: the job seeker terms explain the ₹99 + ₹400 payment and show a "Your payment" box that matches the link sent (₹99, ₹499 or consent only); the business agreement shows a "Your plan" section that matches the plan chosen (₹499 starter, 15% guarantee, 15% at selection). Nobody who already accepted the terms is asked again. Off: the terms and the agreement read exactly as before. Keep it off until the lawyer has read the new wording.',
    allowed: ['on', 'off'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: 'reach_rule',
    label: 'Missed call is done only when we reach the person',
    description: 'On: one person is one row however many times they rang. A missed call closes only when they pick up our call back, or reply on WhatsApp after a message from our staff (bot and automatic messages never count). An unanswered try stays "Tried, no answer"; a staff message with no reply is "Waiting for their reply" and comes back after 24 hours (9 AM next working day if that is outside office hours); three tries over two days with no answer closes it as "Could not reach" until they ring again. The pile is handed out by priority and score. Off: today\'s way, where any call back closes the missed call.',
    allowed: ['off', 'on'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: MISSED_CALLS_A_DAY_SWITCH,
    label: 'Waiting calls given to each agent a day',
    description: 'Each call agent gets at most this many people a day from the waiting pile (evening and night callers first, then older ones), so they stay free for live calls. A call missed during office hours is given at once and does not count. At the end of the shift everyone not called back goes back to the pile for the next morning, also those given by hand. Off: the old way, the whole pile is shared out every morning.',
    allowed: ['20', '30', '40', '50', '60', 'off'],
    default: '30',
    changeableBy: ['ceo'],
  },
  {
    key: 'night_reply',
    label: 'One reply at night',
    description: 'On: when a person writes to us on WhatsApp outside office hours (Mon-Sat 9 AM-7 PM), they get ONE plain message that night saying our hours and that we will call back. Never a template, never more than one per person per night, never to someone who only rang. Off: no night reply.',
    allowed: ['off', 'on'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: 'pay_before_interview',
    label: 'Pay before interview',
    description: 'On: a job seeker who has not paid the first ₹99 (or the full ₹499) is still listed in Matches, marked Unpaid, but cannot be booked for an interview or shown to a business. The business name, address and contact person go to the job seeker only after the ₹400 balance (or the full ₹499) is received; until then that message is held and goes by itself once it is paid. Phone numbers are exchanged only when both sides have paid. Interviews already booked are not touched. Off: everything works as before.',
    allowed: ['on', 'off'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: APP_JOBS_AND_PEOPLE_SWITCH,
    label: 'Jobs and people in the Laboura app',
    description: 'On: in the Laboura app a job seeker sees the jobs that suit them and a business sees the people who suit its vacancy (first name, age, trade, experience, languages, distance and shift only; never a surname, phone number, address, photo or business name), and each can tap Interested. When both did, the agent gets a follow-up "Both said Interested: call both and fix the interview". The app books nothing, shares no numbers and counts no hits. Matching and booking by staff do not change. Off: the app shows none of this.',
    allowed: ['on', 'off'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: APP_UPI_PAYMENT_SWITCH,
    label: 'Paying by UPI in the Laboura app',
    description: 'On: in the Laboura app a job seeker can pay the registration fee and a business owner can pay the first hire fee and any fee already asked, by UPI into the company account. Finance matches the money by hand, as for the links staff send; nothing counts as paid before that. Amounts, GST and refund rules do not change. Off: the app makes no payment request and shows no UPI link or QR code. Links staff send and the web pages work the same either way. Turn it on only after the new terms are read by the lawyer and are live.',
    allowed: ['on', 'off'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: APP_SIGNUP_CODE_SWITCH,
    label: 'WhatsApp code when signing up in the Laboura app',
    description: 'On: a person signing up in the Laboura app gets a 6-digit code on WhatsApp once, types it, and then makes a PIN. After that they sign in with the PIN only. A person who forgot the PIN gets a code too. Records we made on a call with that number join their app by themselves. A person with no WhatsApp calls us, and a Team Lead, Manager or you open "App sign-in help" for them. Off: no code is sent, and anyone who types a number can make its first PIN. Turn it on only after a real code has reached a phone, and after people have the app version that asks for the code.',
    allowed: ['on', 'off'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: APP_INTERVIEWS_SWITCH,
    label: 'Paid interviews in the Laboura app',
    description: 'Works only while "Jobs and people in the Laboura app" is on. On: looking, tapping Interested and matching are free on both sides, before any fee or ID check. When both said Interested the business picks times and pays for that position, then the job seeker picks a time, pays the registration fee once and passes the ID check. Only then do both see the name, the time and the place; phone numbers are never shown. The interview shows on your screens like any other. Afterwards both tap Selected or Not selected, and staff look only when the answers differ. No "Both said Interested" task is made. How many people one payment covers, free rebookings and the hours to pay are in Pricing. Off: Interested works as before and agents fix the interview. Turn it on only after the lawyer has read the new terms and they are live.',
    allowed: ['on', 'off'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: APP_BUSINESS_CHECK_SWITCH,
    label: 'Check a business before its first interview in the Laboura app',
    description: 'Works only with paid interviews in the Laboura app. Nobody waits to enter the app, look, post a vacancy or tap Interested, whatever this says. On: before its first payment the owner takes a live photo at the shop and picks it on Google Maps; the app passes it by itself, and only a shop it cannot pass gets one call from staff. An unusual vacancy is looked at by the Team Lead before that vacancy\'s first payment. Off: no check. Banned, suspended and paused businesses stay blocked.',
    allowed: ['on', 'off'],
    default: 'on',
    changeableBy: ['ceo'],
  },
  {
    key: APP_FREE_JOB_SEEKERS_SWITCH,
    label: 'Job seekers pay nothing in the Laboura app',
    description: 'On: a job seeker is not asked for the registration fee before an interview fixed in the Laboura app; only the ID check is needed. The business still pays. Off: the job seeker pays the registration fee once.',
    allowed: ['on', 'off'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: 'app_assistant',
    label: 'The assistant in the Laboura app (computer answers)',
    description: 'On: in the app\'s Contact page a computer (Anthropic\'s Claude) answers simple questions from Laboura\'s own answer sheet and the person\'s own status, in six languages, day and night. It changes nothing and promises nothing. Money, complaints, and anything it is not sure of go to your team in "App chats". It answers only after the person says yes to it. Off: every message goes straight to the team. It needs the key ANTHROPIC_API_KEY on the server.',
    allowed: ['on', 'off'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: APP_CODE_SIGN_IN_SWITCH,
    label: 'Laboura app: sign in with a WhatsApp code every time',
    description: 'For the new Laboura app, while the server uses PIN sign-in. On: the app signs people in with the mobile number and a 6-digit WhatsApp code, no PIN. A sign-in lasts 90 days on that phone. Sensitive steps ask for a code too. People with an older app keep their PIN. Off: PIN only, as before. Turn it on only when real codes reach phones, and together with the new app.',
    allowed: ['on', 'off'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: APP_PAY_TO_APPLY_SWITCH,
    label: 'Laboura app: pay and ID check before applying',
    description: 'Works only with paid interviews in the Laboura app. On: looking stays free, but a job seeker applies only after the registration fee (one payment, in full) and a passed ID check; the application then goes to the business by itself. The fee is not asked again for an interview. A business sees "People who applied" apart from people who suit, and can also invite someone who did not apply. Off: Interested stays free on both sides. Turn it on only after the lawyer has read the new terms.',
    allowed: ['on', 'off'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: APP_BLURRED_PHOTOS_SWITCH,
    label: 'Laboura app: blurred photo until the business pays',
    description: 'On: a job seeker may add a photo in the app, and a business sees only a small, strongly blurred copy of it. The clear photo and the full name come only after the business paid for that person, and only while the person allows it. Off: the app shows a business no photo in these lists.',
    allowed: ['on', 'off'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: APP_STAGED_PERMISSIONS_SWITCH,
    label: 'Laboura app: permissions asked one by one',
    description: 'On: the new app asks each permission at the moment it is needed (use my details, show my profile, check my ID, record calls, offers) and keeps the exact words, language and time. Record calls and offers are the person\'s free choice and can be switched off with no effect on anything else. A business can hide itself from job seekers the same way. The consent page on links staff send does not change. Off: the app uses the old consent step.',
    allowed: ['on', 'off'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: APP_BLUE_TERMS_SWITCH,
    label: 'Laboura app: new data notice, terms and agreement (draft 2.0)',
    description: 'DRAFT texts. On: the new app shows its own data notice, job seeker terms and business agreement 2.0, and people agree to those. Links staff send and the texts in use today do not change. Off: the texts in use today. Turn it on only after the lawyer has approved the new texts and the open places in them are filled.',
    allowed: ['on', 'off'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: APP_CALLS_SWITCH,
    label: 'Laboura app: call each other through Laboura',
    description: 'On: once an interview is fixed, both sides can press Call in the app. Nobody sees a number. If the calling company can join two people, Laboura rings both. If not (TeleCMI today), the team gets a follow-up to call both. Nothing is recorded unless both sides allowed it. Off: no Call button.',
    allowed: ['on', 'off'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: APP_REQUESTS_SWITCH,
    label: 'Laboura app: complaints, money back and free times',
    description: 'On: in the app a person can write a complaint and follow it (it comes to your Complaints page), ask for the money back when it is due (Finance still decides and pays), and send free times when no offered interview time suits. If the two still find no time, the team gets a follow-up to call both. Off: the app sends these to Help.',
    allowed: ['on', 'off'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: 'sales_bot',
    label: 'Inyora, the WhatsApp sales bot',
    description: 'A computer (Anthropic\'s Claude) talks to people on WhatsApp like a person in the office: finds out what they need, answers doubts, tells the full charge and refund, and sends the registration or agreement link. Test: only the numbers written on the server (SALES_BOT_TEST_PHONES) get it. On: new and old chats get it when the person writes, also in the middle of the details bot\'s questions, up to the number of people chosen below. It hands the chat to your team when someone asks for a person, has paid, is angry, or needs 5 or more staff. Off: it says nothing. It needs the key ANTHROPIC_API_KEY on the server, uses only the cheap model from $80 and stops at $95.',
    allowed: ['off', 'test', 'on'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: 'sales_bot_waiting',
    label: 'Inyora: people already waiting',
    description: 'Works only while the WhatsApp sales bot is on for real people. On: every 2 minutes it also answers up to 50 new people (5 at the same time) who wrote in the last 23 hours and are still waiting for us, newest first, day and night. Not registered people, not a chat where our staff wrote or called in the last day. These messages are free and do not use Meta\'s daily limit. Off: it answers only when a person writes.',
    allowed: ['off', 'on'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: 'sales_bot_follow_ups',
    label: 'Inyora: remind people who went quiet',
    description: 'On: when a person stops answering the bot, or has a link and has not finished it, the bot writes one short friendly line after 3 hours and one last line the next day, then never again. Only within 24 hours of their last message (free), from 9 AM to 9 PM, and never to someone who said stop. Off: it waits for them to write (unless Automatic messages is on).',
    allowed: ['off', 'on'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: 'sales_bot_cv',
    label: 'Inyora reads CVs',
    description: 'Works only while the WhatsApp sales bot is on. On: when a new person sends a CV (PDF, Word or photo) before registering, the file is sent to the AI company (Anthropic) to be read: name, work, years, area and date of birth. She then asks only for what is missing. What a person types always wins over the CV. Any other file or photo they send at that stage is looked at too, but nothing of it is kept. Off: no file goes to the AI company, and she asks them to type.',
    allowed: ['off', 'on'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: 'sales_bot_photos',
    label: 'Inyora reads payment photos',
    description: 'Works only while the WhatsApp sales bot is on. On: when a person whose payment is waiting sends a photo on WhatsApp, the photo is sent to the AI company (Anthropic) to be read: amount, UPI number, names, date. The photo then stands in "Payments to check" for you, and the person gets one message that we are checking with our bank. A photo never marks anyone paid: only money in the bank does. When the photo is not a payment but a page where they are stuck, she hears in a few words what stands on it and helps them. An ID card, a bank card or any other photo is sent to be looked at too, but nothing on it is kept. Off: no photo goes to the AI company: she thanks them, asks what the photo is, and your team is told.',
    allowed: ['off', 'on'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: 'sales_bot_reviews',
    label: 'Inyora: review her own chats',
    description: 'Works only while the WhatsApp sales bot is on. On: after a chat has ended, or nobody wrote in it for 3 hours, the chat is sent to the AI company (Anthropic) once more, without phone numbers and long numbers, and the cheap model writes down why the person did not register, what they doubted and what the bot did wrong. You see it in "What to improve", and once a day after 9 AM you get a bell about yesterday. One chat costs far less than one cent. It stops when less than $5 is left before the bot\'s own limit, so it never uses the money she needs to answer people. It changes nothing in how she talks. Off: no chat is reviewed and no bell comes.',
    allowed: ['off', 'on'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: 'sales_bot_learning',
    label: 'Inyora: learn by herself',
    description: 'Works only while the WhatsApp sales bot is on. On: every chat that ended or went quiet is read again by the AI company (Anthropic), without phone numbers and long numbers, also when the switch above is off. After every 60 chats read she writes herself a few short lessons on how to talk better, before the price, at the price and after the payment, and uses them at once. You see each lesson and why she wrote it in "What to improve", you get a bell, and you can take any lesson out. When clearly fewer people go on after new lessons, the software takes them back by itself. A lesson can never change a price, a rule, the refund or the link, and never promise a job. It never uses the last $5 of the money she needs to answer people. Off: she talks only by her script, without the lessons.',
    allowed: ['off', 'on'],
    default: 'off',
    changeableBy: ['ceo'],
  },
  {
    key: 'sales_bot_people',
    label: 'Inyora: how many people in all',
    description: 'The bot takes no new person after this many. People it is already talking to go on. Raise it after reading its chats.',
    allowed: ['50', '250', '1000', '5000'],
    default: '50',
    changeableBy: ['ceo'],
  },
];

export const SWITCH_BY_KEY: ReadonlyMap<string, SwitchDefinition> = new Map(RUNTIME_SWITCHES.map((s) => [s.key, s]));

export const STAFF_CODES_PATTERN = /^[A-Za-z0-9_-]{1,40}(,[A-Za-z0-9_-]{1,40}){0,49}$/;

/** True for an internal key (job cursors); those are never listed and never set by the API. */
export function isInternalKey(key: string): boolean {
  return key.startsWith('_');
}

/** Environment kill: RUNTIME_SWITCH_<KEY>=off forces the value 'off' whatever the database says. */
export function envKillName(key: string): string {
  return `RUNTIME_SWITCH_${key.toUpperCase()}`;
}

/** Why a value is not allowed for this switch, or null when it is fine. */
export function invalidValueReason(def: SwitchDefinition, value: string): string | null {
  if (def.allowed.includes(value)) return null;
  if (def.allowsCodes && STAFF_CODES_PATTERN.test(value)) return null;
  return def.allowsCodes ? `Use ${def.allowed.join(' or ')}, or staff codes separated by commas` : `Use ${def.allowed.join(' or ')}`;
}
