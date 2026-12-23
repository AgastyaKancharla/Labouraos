import { OFFICE_CLOSE_MINUTE, OFFICE_HOURS_TEXT, OFFICE_OPEN_MINUTE } from '../../common/office-hours';
import {
  BotAnswers,
  BotContext,
  BotInput,
  BotStep,
  BotTurn,
  asksForCall,
  botDetailsOf,
  botNext,
  botNudge,
  botStart,
  tradeOnlyIsJob,
  cleanAnswer,
  matchTrade,
  nextStep,
  parseAge,
  parseKindAnswer,
  parseStart,
  readIntent,
  upgradeV1,
} from './whatsapp-bot';
import {
  BOT_BUTTONS,
  BOT_LANGUAGES,
  BOT_WORDS,
  BUTTON_TITLE_MAX,
  BotLanguage,
  OFFICE_HOURS_WRITTEN_FOR,
  Words,
  buttonTitle,
  joinWords,
  numberedChoices,
  render,
} from './whatsapp-bot-text';
import { botSummaryOf } from './agent-waiting';

/** The software's trade list (the 16 of the trades migration) plus two the owner may add. */
const TRADES = ['Housekeeping', 'Cook', 'Kitchen helper', 'Waiter', 'Driver', 'Delivery rider', 'Security guard', 'Electrician', 'Plumber', 'Carpenter', 'Painter', 'AC technician', 'Helper / loader', 'Warehouse packer', 'Retail staff', 'Caretaker / nanny', 'Car wash', 'Hairstylist'];
const NOW = new Date('2027-03-03T05:30:00.000Z');
const ctx = (over: Partial<BotContext> = {}): BotContext => ({ ad: null, trades: TRADES, officeOpen: true, minAge: 18, now: NOW, ...over });
const text = (body: string, interactiveId?: string): BotInput => ({ kind: 'text', body, interactiveId: interactiveId ?? null });
const voice: BotInput = { kind: 'other', body: '🎤 Voice message', mediaType: 'audio' };
const photo: BotInput = { kind: 'other', body: '📷 Photo', mediaType: 'image' };
const say = (w: Words) => render(w);
type OneQuestion = Exclude<BotStep, 'job_details' | 'staff_details'>;
const QUESTIONS: Record<OneQuestion, Words> = {
  kind: BOT_WORDS.welcome,
  trade: BOT_WORDS.askTrade,
  name: BOT_WORDS.askName,
  age: BOT_WORDS.askAge,
  stay_area: BOT_WORDS.askStayArea,
  work_area: BOT_WORDS.askWorkArea,
  start: BOT_WORDS.askStart,
  business: BOT_WORDS.askBusiness,
  staff_needed: BOT_WORDS.askStaffNeeded,
  biz_area: BOT_WORDS.askBizArea,
  owner_name: BOT_WORDS.askOwnerName,
};
const ask = (step: OneQuestion, opening?: Words) => render(opening ? joinWords(opening, QUESTIONS[step]) : QUESTIONS[step]);
const KIND_BUTTONS = BOT_BUTTONS.kind.map((b) => ({ id: b.id, title: b.both }));
const START_BUTTONS = BOT_BUTTONS.start.map((b) => ({ id: b.id, title: b.both }));

/** Answers in order from a state; every turn must exist. */
function run(step: BotStep, answers: BotAnswers, inputs: BotInput[], c: BotContext = ctx()): BotTurn {
  let turn: BotTurn = { step, answers, replies: [] };
  for (const input of inputs) {
    expect(turn.step).not.toBeNull();
    const next = botNext(turn.step as BotStep, turn.answers, input, c);
    expect(next).not.toBeNull();
    turn = next as BotTurn;
  }
  return turn;
}

describe('Details bot v2: the wording file', () => {
  it('every message is Kannada first, then English, from one switch', () => {
    expect(BOT_LANGUAGES).toEqual(['kn', 'en']);
    expect(render(BOT_WORDS.askName)).toBe('ನಿಮ್ಮ ಹೆಸರು ಏನು?\n\nWhat is your name?');
    expect(render(BOT_WORDS.askName, ['en'])).toBe('What is your name?');
    expect(render(BOT_WORDS.askName, ['kn'])).toBe('ನಿಮ್ಮ ಹೆಸರು ಏನು?');
  });

  it('every button title fits Meta\'s 20 characters in every language setting', () => {
    const settings: BotLanguage[][] = [['kn', 'en'], ['en', 'kn'], ['kn'], ['en']];
    for (const button of [...BOT_BUTTONS.kind, ...BOT_BUTTONS.start]) {
      for (const languages of settings) {
        const title = buttonTitle(button, languages);
        expect(title.length).toBeGreaterThan(0);
        expect([...title].length).toBeLessThanOrEqual(BUTTON_TITLE_MAX);
        expect(title.length).toBeLessThanOrEqual(BUTTON_TITLE_MAX);
      }
    }
    expect(buttonTitle(BOT_BUTTONS.start[0], ['en'])).toBe('Today or tomorrow');
  });

  it('the Kannada office hours were written for today\'s office hours (change both together)', () => {
    expect(OFFICE_HOURS_WRITTEN_FOR).toEqual({ text: OFFICE_HOURS_TEXT, open: OFFICE_OPEN_MINUTE, close: OFFICE_CLOSE_MINUTE });
    expect(OFFICE_HOURS_TEXT).toBe('Mon–Sat, 9 AM–7 PM');
    expect([OFFICE_OPEN_MINUTE, OFFICE_CLOSE_MINUTE]).toEqual([9 * 60, 19 * 60]);
  });

  it('without buttons the choices go as numbered text with "Reply 1 / 2"', () => {
    expect(numberedChoices(KIND_BUTTONS)).toBe('1. ಕೆಲಸ ಬೇಕು (Job)\n2. ಸ್ಟಾಫ್ ಬೇಕು (Staff)\n\nಉತ್ತರಕ್ಕೆ ನಂಬರ್ ಕಳಿಸಿ: 1 / 2\n\nReply 1 / 2');
    expect(numberedChoices(START_BUTTONS)).toContain('Reply 1 / 2 / 3');
  });

  it('the business closing gives the office number; the closings in English', () => {
    expect(render(BOT_WORDS.thanksStaff('Meena', true))).toContain('080 4831 8000');
    expect(render(BOT_WORDS.thanksStaff('Meena', true), ['en'])).toBe('Thank you, Meena! Our team will call you soon. Office: 080 4831 8000.');
    expect(render(BOT_WORDS.thanksJob(null, false), ['en'])).toBe(`Thank you! We are closed now (${OFFICE_HOURS_TEXT}). Our team will call you when we open. You can keep messaging here.`);
  });
});

describe('Details bot v2: reading their words', () => {
  it('job or staff: numbers, English, Kannada, Kanglish; unclear or both is null', () => {
    for (const t of ['1', ' 1 ', '1.', '೧', 'one', 'job', 'I need a job', 'looking for work', 'kelasa beku', 'ಕೆಲಸ ಬೇಕು', 'ಕೆಲಸ ಬೇಕು (Job)', 'naukri chahiye', 'I am a worker looking for a job']) expect(parseKindAnswer(t)).toBe('job');
    for (const t of ['2', '2 please', 'two', 'staff', 'staff beku', 'ಸ್ಟಾಫ್ ಬೇಕು (Staff)', 'I want to hire', 'need employees', 'ಕೆಲಸದವರು ಬೇಕು', 'need 5 workers']) expect(parseKindAnswer(t)).toBe('staff');
    for (const t of ['', 'hi', 'hello', 'maybe', '3', 'job and staff', 'ok']) expect(parseKindAnswer(t)).toBeNull();
    // In a first message a number is no answer: "1 driver" is not "1 = job".
    expect(parseKindAnswer('1 driver', { numbers: false })).toBeNull();
  });

  it('the trade from the software\'s list: plurals, run-together words, Kannada, the longer name wins, two trades is none', () => {
    const t = (s: string) => matchTrade(s, TRADES)?.trade ?? null;
    expect(t('I want a car wash job')).toBe('Car wash');
    expect(t('carwash')).toBe('Car wash');
    expect(t('car washer')).toBe('Car wash');
    expect(t('hair stylist job')).toBe('Hairstylist');
    expect(t('need 2 cooks')).toBe('Cook');
    expect(t('ಅಡುಗೆ ಕೆಲಸ')).toBe('Cook');
    expect(t('security job')).toBe('Security guard');
    expect(t('kitchen helper')).toBe('Kitchen helper');
    expect(t('loader')).toBe('Helper / loader');
    expect(t('cook and waiter')).toBeNull();
    expect(t('please help me')).toBeNull();
    expect(t('hi')).toBeNull();
    // A word for a trade that is not on the list counts for nothing.
    expect(matchTrade('car wash', ['Cook'])).toBeNull();
  });

  it('a first message: job, staff and which trade', () => {
    expect(readIntent('I want a car wash job', TRADES)).toEqual({ kind: 'job', trade: 'Car wash', saysStaff: false });
    expect(readIntent('need 2 cooks', TRADES)).toEqual({ kind: 'staff', trade: 'Cook', saysStaff: true });
    expect(readIntent('I need staff', TRADES)).toEqual({ kind: 'staff', trade: null, saysStaff: false });
    expect(readIntent('hi', TRADES)).toEqual({ kind: null, trade: null, saysStaff: false });
    expect(readIntent('driver?', TRADES)).toEqual({ kind: null, trade: 'Driver', saysStaff: false });
  });

  it('"call me" and "agent" in English, Kannada and Kanglish; not "delivery agent job"', () => {
    for (const t of ['call me', 'Call me please', 'pls call me back', 'callback', 'call madi', 'Call maadi', 'phone madi', 'call beku', 'agent', 'Agent beku', 'need agent', 'talk to an agent', 'ಕಾಲ್ ಮಾಡಿ', 'ದಯವಿಟ್ಟು ಕರೆ ಮಾಡಿ', 'call karo', 'ಏಜೆಂಟ್ ಬೇಕು']) expect(asksForCall(t)).toBe(true);
    for (const t of ['hi', 'delivery agent job', 'I want a job', 'Ravi', 'calling about job?']) expect(asksForCall(t)).toBe(false);
  });

  it('the age: numbers, words around it, Kannada digits, a birth year; nothing believable is null', () => {
    expect(parseAge('25', NOW)).toBe(25);
    expect(parseAge('I am 25 years old', NOW)).toBe(25);
    expect(parseAge('೨೫', NOW)).toBe(25);
    // A birth year errs young: this year's birthday may not have come yet.
    expect(parseAge('1999', NOW)).toBe(27);
    expect(parseAge('2009', NOW)).toBe(17);
    expect(parseAge('17', NOW)).toBe(17);
    // A small number stays an age (it stops the bot as under age), never "not understood".
    expect(parseAge('8', NOW)).toBe(8);
    expect(parseAge('1', NOW)).toBe(1);
    for (const t of ['twenty', 'abc', '250', '']) expect(parseAge(t, NOW)).toBeNull();
  });

  it('fails closed on a minor: a small number or a birth year that may be under 18 ends the bot as under age', () => {
    const a = { v: 2 as const, kind: 'job' as const, work: 'Cook', name: 'Kiran' };
    expect(botNext('age', a, text('8'), ctx())?.end).toBe('under_age');
    expect(botNext('age', a, text('2009'), ctx())?.end).toBe('under_age');
    expect(botNext('age', a, text('born in 2009'), ctx())?.end).toBe('under_age');
  });

  it('when they can start: the buttons, 1 / 2 / 3 and words', () => {
    expect(parseStart('ಇಂದು/ನಾಳೆ (1-2 days)', 'start_soon')).toBe('soon');
    expect(parseStart('x', 'start_week')).toBe('this_week');
    expect(parseStart('x', 'start_later')).toBe('later');
    for (const t of ['1', 'today', 'tomorrow', 'naale', 'ನಾಳೆ', 'immediately']) expect(parseStart(t, null)).toBe('soon');
    for (const t of ['2', 'this week', 'ee vaara', 'ಈ ವಾರ']) expect(parseStart(t, null)).toBe('this_week');
    for (const t of ['3', 'later', 'next week', 'next month', 'ಆಮೇಲೆ']) expect(parseStart(t, null)).toBe('later');
    expect(parseStart('not sure', null)).toBeNull();
  });

  it('cleans an answer to one short line', () => {
    expect(cleanAnswer('  JP \n  Nagar  ')).toBe('JP Nagar');
    expect(cleanAnswer('x'.repeat(500))).toHaveLength(120);
  });
});

describe('Details bot v2: how it starts', () => {
  it('"hi": welcome with the Job / Staff buttons', () => {
    const turn = botStart(text('hi'), ctx());
    expect(turn).toEqual({ step: 'kind', answers: { v: 2 }, replies: [{ text: say(BOT_WORDS.welcome), buttons: KIND_BUTTONS }] });
  });

  it('a voice note or a photo as the first message: the welcome too', () => {
    expect(botStart(voice, ctx()).step).toBe('kind');
    expect(botStart(photo, ctx()).replies[0].buttons).toEqual(KIND_BUTTONS);
  });

  it('from an ad: the job comes from the ad, and the first question is the name', () => {
    const turn = botStart(text('hi'), ctx({ ad: { headline: 'Car wash jobs in Bengaluru', body: 'Join our car wash team, good salary' } }));
    expect(turn.step).toBe('name');
    expect(turn.answers).toEqual({ v: 2, kind: 'job', work: 'Car wash', fromAd: true });
    expect(turn.replies).toEqual([{ text: ask('name', BOT_WORDS.introJobKnown('Car wash')) }]);
  });

  it('an "all jobs" or unclear ad asks what kind of job', () => {
    const turn = botStart(text('Hello'), ctx({ ad: { headline: 'Jobs for everyone', body: 'Many jobs: cook, driver, waiter' } }));
    expect(turn.step).toBe('trade');
    expect(turn.answers).toEqual({ v: 2, kind: 'job' });
    expect(turn.replies[0].text).toBe(ask('trade', BOT_WORDS.introJob));
  });

  it('their own words come before the ad\'s', () => {
    const own = botStart(text('I want a driver job'), ctx({ ad: { headline: 'Car wash jobs', body: null } }));
    expect(own.answers).toEqual({ v: 2, kind: 'job', work: 'Driver' });
    const business = botStart(text('I need 3 cooks'), ctx({ ad: { headline: 'Car wash jobs', body: null } }));
    expect(business.answers).toMatchObject({ kind: 'staff', staffNeeded: 'I need 3 cooks' });
  });

  it('an ad for businesses starts the business questions', () => {
    const turn = botStart(text('hi'), ctx({ ad: { headline: 'Need staff? Hire with Laboura', body: 'Staff for your restaurant' } }));
    expect(turn).toMatchObject({ step: 'business', answers: { v: 2, kind: 'staff' } });
    expect(turn.replies[0].text).toBe(ask('business', BOT_WORDS.introStaff));
  });

  it('typed text: "I want a car wash job" skips the kind of job; "need 2 cooks" skips which staff', () => {
    const job = botStart(text('I want a car wash job'), ctx());
    expect(job).toMatchObject({ step: 'name', answers: { v: 2, kind: 'job', work: 'Car wash' } });
    expect(job.answers.fromAd).toBeUndefined();
    const staff = botStart(text('need 2 cooks'), ctx());
    expect(staff).toMatchObject({ step: 'business', answers: { v: 2, kind: 'staff', staffNeeded: 'need 2 cooks' } });
    expect(botStart(text('kelasa beku'), ctx())).toMatchObject({ step: 'trade', answers: { v: 2, kind: 'job' } });
  });

  it('"call me" as the very first message: no questions, marked urgent', () => {
    const turn = botStart(text('Please call me'), ctx());
    expect(turn).toEqual({ step: null, end: 'call_me', answers: { v: 2, ended: 'call_me' }, replies: [{ text: say(BOT_WORDS.callMeOk(true)) }], urgent: true });
  });
});

describe('Details bot v2: the job seeker', () => {
  it('Job button → kind of job → name → age → stay → work area → start (buttons) → thank you', () => {
    let turn = botNext('kind', { v: 2 }, text('ಕೆಲಸ ಬೇಕು (Job)', 'kind_job'), ctx()) as BotTurn;
    expect(turn).toEqual({ step: 'trade', answers: { v: 2, kind: 'job' }, replies: [{ text: ask('trade') }] });
    turn = run('trade', turn.answers, [text('car washing')]);
    expect(turn).toMatchObject({ step: 'name', answers: { work: 'Car wash' }, replies: [{ text: ask('name') }] });
    turn = run('name', turn.answers, [text('  ravi   kumar ')]);
    expect(turn).toMatchObject({ step: 'age', replies: [{ text: ask('age') }] });
    turn = run('age', turn.answers, [text('24 years')]);
    expect(turn).toMatchObject({ step: 'stay_area', replies: [{ text: ask('stay_area') }] });
    turn = run('stay_area', turn.answers, [text('HSR Layout')]);
    expect(turn).toMatchObject({ step: 'work_area', replies: [{ text: ask('work_area') }] });
    turn = run('work_area', turn.answers, [text('Koramangala')]);
    expect(turn.step).toBe('start');
    expect(turn.replies).toEqual([{ text: ask('start'), buttons: START_BUTTONS }]);
    turn = run('start', turn.answers, [text('ಈ ವಾರ (This week)', 'start_week')]);
    expect(turn.step).toBeNull();
    expect(turn.end).toBe('done');
    expect(turn.answers).toEqual({ v: 2, kind: 'job', work: 'Car wash', name: 'ravi kumar', age: 24, stayArea: 'HSR Layout', workArea: 'Koramangala', startWhen: 'this_week' });
    expect(turn.replies).toEqual([{ text: say(BOT_WORDS.thanksJob('ravi', true)) }]);
  });

  it('typed answers work as well as taps: "1", "job", "kelasa", and "2" for this week', () => {
    for (const t of ['1', 'job', 'kelasa', 'Kelasa beku']) expect(botNext('kind', { v: 2 }, text(t), ctx())?.answers.kind).toBe('job');
    for (const t of ['2', 'staff', 'staff beku']) expect(botNext('kind', { v: 2 }, text(t), ctx())?.answers.kind).toBe('staff');
    const start = botNext('start', { v: 2, kind: 'job', work: 'Cook', name: 'A', age: 30, stayArea: 'x', workArea: 'y' }, text('2'), ctx()) as BotTurn;
    expect(start.answers.startWhen).toBe('this_week');
    expect(start.end).toBe('done');
  });

  it('a typed "car wash job" at the Job / Staff question also skips the kind of job; a trade named first is kept', () => {
    expect(botNext('kind', { v: 2 }, text('car wash job'), ctx())).toMatchObject({ step: 'name', answers: { kind: 'job', work: 'Car wash' } });
    const hint = botStart(text('driver?'), ctx());
    expect(hint).toMatchObject({ step: 'kind', answers: { tradeHint: 'Driver' } });
    expect(botNext('kind', hint.answers, text('x', 'kind_job'), ctx())).toMatchObject({ step: 'name', answers: { kind: 'job', work: 'Driver' } });
    expect(botNext('kind', hint.answers, text('x', 'kind_staff'), ctx())?.answers).toEqual({ v: 2, kind: 'staff' });
  });

  it('a kind of job not on the list is kept in their words', () => {
    expect(botNext('trade', { v: 2, kind: 'job' }, text('Tailoring work'), ctx())?.answers.work).toBe('Tailoring work');
  });

  it('under 18: one polite stop, the bot ends (the adult age comes from the policy)', () => {
    const turn = botNext('age', { v: 2, kind: 'job', work: 'Cook', name: 'Kiran' }, text('16'), ctx()) as BotTurn;
    expect(turn).toEqual({ step: null, end: 'under_age', answers: { v: 2, kind: 'job', work: 'Cook', name: 'Kiran', age: 16, ended: 'under_age' }, replies: [{ text: say(BOT_WORDS.underAge(18)) }] });
    expect(turn.replies[0].text).toContain('18 ವರ್ಷ ತುಂಬಿದವರಿಗೆ');
    expect(botNext('age', { v: 2, kind: 'job', work: 'Cook', name: 'Kiran' }, text('18'), ctx())?.step).toBe('stay_area');
    expect(botNext('age', { v: 2, kind: 'job', work: 'Cook', name: 'Kiran' }, text('19'), ctx({ minAge: 21 }))?.end).toBe('under_age');
  });

  it('an age that is not a number is asked once more, then kept in their words', () => {
    const first = botNext('age', { v: 2, kind: 'job', work: 'Cook', name: 'A' }, text('twenty'), ctx()) as BotTurn;
    expect(first).toEqual({ step: 'age', answers: { v: 2, kind: 'job', work: 'Cook', name: 'A', tries: 1 }, replies: [{ text: say(BOT_WORDS.ageAgain) }] });
    const second = botNext('age', first.answers, text('twenty two'), ctx()) as BotTurn;
    expect(second).toMatchObject({ step: 'stay_area', answers: { ageText: 'twenty two' } });
    expect(second.answers.tries).toBeUndefined();
  });

  it('an unclear start is asked once more (with the buttons), then kept in their words', () => {
    const before: BotAnswers = { v: 2, kind: 'job', work: 'Cook', name: 'A', age: 30, stayArea: 'x', workArea: 'y' };
    const first = botNext('start', before, text('not sure'), ctx()) as BotTurn;
    expect(first).toMatchObject({ step: 'start', replies: [{ text: say(BOT_WORDS.startAgain), buttons: START_BUTTONS }] });
    const second = botNext('start', first.answers, text('depends'), ctx()) as BotTurn;
    expect(second).toMatchObject({ end: 'done', answers: { startText: 'depends' } });
  });

  it('an unclear Job / Staff answer is asked once more, then "not sure": name only, then the end', () => {
    const first = botNext('kind', { v: 2 }, text('hmm'), ctx()) as BotTurn;
    expect(first).toEqual({ step: 'kind', answers: { v: 2, tries: 1 }, replies: [{ text: say(BOT_WORDS.kindAgain), buttons: KIND_BUTTONS }] });
    const second = botNext('kind', first.answers, text('what?'), ctx()) as BotTurn;
    expect(second).toMatchObject({ step: 'name', answers: { kind: 'unsure' }, replies: [{ text: ask('name') }] });
    const done = botNext('name', second.answers, text('Kiran S'), ctx()) as BotTurn;
    expect(done).toMatchObject({ step: null, end: 'done', replies: [{ text: say(BOT_WORDS.thanksJob('Kiran', true)) }] });
  });

  it('the closing follows office hours', () => {
    const turn = run('work_area', { v: 2, kind: 'job', work: 'Cook', name: 'Asha', age: 30, stayArea: 'BTM' }, [text('BTM'), text('later')], ctx({ officeOpen: false }));
    expect(turn.replies[0].text).toBe(say(BOT_WORDS.thanksJob('Asha', false)));
    expect(turn.replies[0].text).toContain('ಈಗ ಆಫೀಸ್ ಮುಚ್ಚಿದೆ');
  });
});

describe('Details bot v2: the business', () => {
  it('Staff → business name → which staff and how many → area → your name → thank you with the office number', () => {
    let turn = botNext('kind', { v: 2 }, text('x', 'kind_staff'), ctx()) as BotTurn;
    expect(turn).toEqual({ step: 'business', answers: { v: 2, kind: 'staff' }, replies: [{ text: ask('business') }] });
    turn = run('business', turn.answers, [text('Sri Sai Restaurant')]);
    expect(turn).toMatchObject({ step: 'staff_needed', replies: [{ text: ask('staff_needed') }] });
    turn = run('staff_needed', turn.answers, [text('3 cooks and 2 waiters')]);
    expect(turn).toMatchObject({ step: 'biz_area', replies: [{ text: ask('biz_area') }] });
    turn = run('biz_area', turn.answers, [text('Jayanagar')]);
    expect(turn).toMatchObject({ step: 'owner_name', replies: [{ text: ask('owner_name') }] });
    turn = run('owner_name', turn.answers, [text('Meena Rao')]);
    expect(turn.end).toBe('done');
    expect(turn.answers).toEqual({ v: 2, kind: 'staff', businessName: 'Sri Sai Restaurant', staffNeeded: '3 cooks and 2 waiters', area: 'Jayanagar', name: 'Meena Rao' });
    expect(turn.replies).toEqual([{ text: say(BOT_WORDS.thanksStaff('Meena', true)) }]);
    expect(turn.replies[0].text).toContain('080 4831 8000');
  });
});

describe('Details bot v2: any time', () => {
  it('"call me" or "agent" (English and Kannada) at any question stops the bot and marks it urgent', () => {
    const states: Array<[BotStep, BotAnswers]> = [['name', { v: 2, kind: 'job', work: 'Cook' }], ['age', { v: 2, kind: 'job', work: 'Cook', name: 'A' }], ['business', { v: 2, kind: 'staff' }]];
    for (const [step, answers] of states) {
      for (const t of ['call me', 'agent beku', 'ಕಾಲ್ ಮಾಡಿ', 'call madi']) {
        const turn = botNext(step, answers, text(t), ctx()) as BotTurn;
        expect(turn).toMatchObject({ step: null, end: 'call_me', urgent: true, answers: { ...answers, ended: 'call_me' } });
        expect(turn.replies).toEqual([{ text: say(BOT_WORDS.callMeOk(true)) }]);
      }
    }
    expect(botNext('name', { v: 2, kind: 'job', work: 'Cook' }, text('agent'), ctx({ officeOpen: false }))?.replies[0].text).toBe(say(BOT_WORDS.callMeOk(false)));
  });

  it('a voice note is acknowledged once per question, then the bot waits on the same question', () => {
    const answers: BotAnswers = { v: 2, kind: 'job', work: 'Cook' };
    const first = botNext('name', answers, voice, ctx()) as BotTurn;
    expect(first).toEqual({ step: 'name', answers: { ...answers, voiceAckStep: 'name' }, replies: [{ text: say(BOT_WORDS.voiceNote) }] });
    expect(botNext('name', first.answers, voice, ctx())).toBeNull();
    const named = botNext('name', first.answers, text('Ravi'), ctx()) as BotTurn;
    expect(named.step).toBe('age');
    // A new question: a voice note is acknowledged again.
    expect(botNext('age', named.answers, voice, ctx())?.replies).toEqual([{ text: say(BOT_WORDS.voiceNote) }]);
  });

  it('a photo, an empty message, or a tap on an earlier question\'s button changes nothing', () => {
    expect(botNext('name', { v: 2, kind: 'job', work: 'Cook' }, photo, ctx())).toBeNull();
    expect(botNext('name', { v: 2, kind: 'job', work: 'Cook' }, text('   '), ctx())).toBeNull();
    expect(botNext('trade', { v: 2, kind: 'job' }, text('ಕೆಲಸ ಬೇಕು (Job)', 'kind_job'), ctx())).toBeNull();
    expect(botNext('kind', { v: 2 }, text('ಈ ವಾರ (This week)', 'start_week'), ctx())).toBeNull();
  });

  it('the nudge: a short line, then the waiting question again with its buttons', () => {
    expect(botNudge('age')).toEqual({ text: render(joinWords(BOT_WORDS.nudge, BOT_WORDS.askAge)) });
    expect(botNudge('start')).toEqual({ text: render(joinWords(BOT_WORDS.nudge, BOT_WORDS.askStart)), buttons: START_BUTTONS });
    expect(botNudge('kind')).toEqual({ text: render(joinWords(BOT_WORDS.nudge, BOT_WORDS.askKind)), buttons: KIND_BUTTONS });
  });
});

describe('Details bot v2: chats in the middle of a v1 flow', () => {
  it('each v1 step is mapped to its v2 step; v1 answers stay readable', () => {
    expect(upgradeV1('kind', { kindTries: 1 })).toEqual({ step: 'kind', answers: { v: 2, tries: 1 } });
    expect(upgradeV1('name', { kind: 'job' })).toEqual({ step: 'name', answers: { v: 2, kind: 'job' } });
    expect(upgradeV1('work', { kind: 'job', name: 'Ravi' })).toEqual({ step: 'trade', answers: { v: 2, kind: 'job', name: 'Ravi' } });
    expect(upgradeV1('job_area', { kind: 'job', name: 'Ravi', work: 'Cook' })).toEqual({ step: 'stay_area', answers: { v: 2, kind: 'job', name: 'Ravi', work: 'Cook' } });
    expect(upgradeV1('biz_area', { kind: 'staff', name: 'Meena', businessName: 'Sri', staffNeeded: '2' })).toEqual({ step: 'biz_area', answers: { v: 2, kind: 'staff', name: 'Meena', businessName: 'Sri', staffNeeded: '2' } });
    expect(upgradeV1('done', { kind: 'job' })).toBeNull();
    expect(upgradeV1('stopped', { v: 2 })).toBeNull();
    expect(upgradeV1('age', { v: 2, kind: 'job' })).toEqual({ step: 'age', answers: { v: 2, kind: 'job' } });
  });

  it('a v1 job seeker waiting on "which area do you live in" carries on with the v2 questions left', () => {
    const state = upgradeV1('job_area', { kind: 'job', name: 'Ravi', work: 'Cook' });
    const turn = botNext(state!.step, state!.answers, text('JP Nagar'), ctx());
    expect(turn).toMatchObject({ step: 'age', answers: { v: 2, kind: 'job', name: 'Ravi', work: 'Cook', stayArea: 'JP Nagar' } });
  });

  it('a v1 business waiting on its area ends with the v2 thank-you (v1 asked the name first)', () => {
    const state = upgradeV1('biz_area', { kind: 'staff', name: 'Meena Rao', businessName: 'Sri Foods', staffNeeded: '2 cooks' });
    const turn = botNext(state!.step, state!.answers, text('Jayanagar'), ctx());
    expect(turn).toMatchObject({ step: null, end: 'done', replies: [{ text: say(BOT_WORDS.thanksStaff('Meena', true)) }] });
  });

  it('a v1 "1 for a job" answer still works', () => {
    const state = upgradeV1('kind', {});
    expect(botNext(state!.step, state!.answers, text('1'), ctx())).toMatchObject({ step: 'trade', answers: { kind: 'job' } });
  });
});

describe('Details bot v2: what agents see', () => {
  it('the card: the new fields, v1 answers still readable, nothing answered is no card', () => {
    expect(botDetailsOf(null, null)).toBeNull();
    expect(botDetailsOf({}, null)).toBeNull();
    expect(botDetailsOf({ v: 2 }, null)).toBeNull();
    expect(botDetailsOf({ v: 2, kind: 'job', work: 'Car wash', fromAd: true, name: 'Ravi', age: 24, stayArea: 'HSR', workArea: 'Koramangala', startWhen: 'soon' }, new Date())).toEqual({
      lookingFor: 'job', name: 'Ravi', workOrBusiness: 'Car wash', staffNeeded: null, area: null, finished: true,
      age: '24', stayArea: 'HSR', workArea: 'Koramangala', startWhen: 'soon', startText: null, fromAd: true, ended: null,
    });
    // v1 (16 Dec): a job seeker's area is where they live.
    expect(botDetailsOf({ kind: 'job', name: 'Ravi', work: 'Cook', area: 'BTM' }, new Date())).toMatchObject({ lookingFor: 'job', workOrBusiness: 'Cook', area: null, stayArea: 'BTM' });
    expect(botDetailsOf({ kind: 'staff', name: 'Meena', businessName: 'Sri Foods', staffNeeded: '2 cooks', area: 'Jayanagar' }, null)).toMatchObject({ lookingFor: 'staff', workOrBusiness: 'Sri Foods', staffNeeded: '2 cooks', area: 'Jayanagar', stayArea: null, finished: false });
    expect(botDetailsOf({ v: 2, kind: 'job', work: 'Cook', name: 'K', age: 16, ended: 'under_age' }, new Date())).toMatchObject({ age: '16', ended: 'under_age' });
    expect(botDetailsOf({ v: 2, ended: 'call_me' }, new Date())).toMatchObject({ lookingFor: null, ended: 'call_me' });
    expect(botDetailsOf({ v: 2, kind: 'job', work: 'Cook', name: 'K', ageText: 'twenty two', startText: 'depends' }, null)).toMatchObject({ age: 'twenty two', startText: 'depends' });
  });

  it('the one-line summary for the waiting lists', () => {
    expect(botSummaryOf({ v: 2, kind: 'job', work: 'Car wash', name: 'Ravi', age: 24, stayArea: 'HSR', workArea: 'Koramangala', startWhen: 'this_week' }, new Date())).toEqual({
      lookingFor: 'job',
      botSummary: 'Job · Ravi · Car wash · Age 24 · Stays in HSR · Work in Koramangala · Start: This week',
    });
    expect(botSummaryOf({ v: 2, kind: 'staff', businessName: 'Sri Foods', staffNeeded: '3 cooks', area: 'JP Nagar', name: 'Meena' }, null).botSummary).toBe('Staff · Meena · Sri Foods · 3 cooks · JP Nagar');
    expect(botSummaryOf({ kind: 'job', name: 'Ravi', work: 'Cook', area: 'BTM' }, null).botSummary).toBe('Job · Ravi · Cook · Stays in BTM');
    expect(botSummaryOf({ v: 2, ended: 'call_me' }, new Date()).botSummary).toBe('Wants a call');
  });

  it('the flow order: anything known is skipped', () => {
    expect(nextStep({})).toBe('kind');
    expect(nextStep({ kind: 'job', work: 'Cook', name: 'A' })).toBe('age');
    expect(nextStep({ kind: 'staff', businessName: 'B', staffNeeded: '2', area: 'X' })).toBe('owner_name');
    expect(nextStep({ kind: 'unsure', name: 'A' })).toBeNull();
  });
});

describe('Details bot v2: a job seeker who answers Job / Staff with his details (owner, 19 Dec 2026)', () => {
  const kindStep = () => botStart({ kind: 'text', body: 'Hi' }, ctx());

  it('"Manasa Chikkalasandra 29 House keeping" is a job seeker for housekeeping, not "did not understand"', () => {
    const turn = botNext('kind', kindStep().answers, { kind: 'text', body: 'Manasa Chikkalasandra 29 House keeping' }, ctx())!;
    expect(turn.answers.kind).toBe('job');
    expect(turn.answers.work).toBe('Housekeeping');
    expect(turn.step).toBe('name');
  });

  it('a trade with a small count, or with "need", is not read as a job', () => {
    expect(tradeOnlyIsJob('2 cooks', TRADES)).toBe('staff');
    expect(tradeOnlyIsJob('need cook', TRADES)).toBeNull();
    expect(tradeOnlyIsJob('cook staff', TRADES)).toBeNull();
    expect(tradeOnlyIsJob('driver', TRADES)).toBe('job');
    expect(tradeOnlyIsJob('ok', TRADES)).toBeNull();
  });

  it('"Hi, I want a job" as the first message goes straight to the kind of job', () => {
    const turn = botStart({ kind: 'text', body: 'Hi, I want a job' }, ctx());
    expect(turn.answers.kind).toBe('job');
    expect(turn.step).toBe('trade');
  });
});
