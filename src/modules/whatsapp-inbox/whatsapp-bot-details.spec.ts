import {
  BotAnswers,
  BotContext,
  BotTurn,
  DetailItem,
  MAX_DETAILS_TEXT,
  addDetailsText,
  botDetailsOf,
  botNext,
  botStart,
  detailsNudge,
  lateDetails,
  readDetails,
  upgradeV1,
} from './whatsapp-bot';
import { BOT_ITEMS, BOT_WORDS, numberedList, render, stackWords } from './whatsapp-bot-text';

const TRADES = ['Cook', 'Driver', 'Housekeeping', 'Security guard', 'Waiter', 'Helper / loader', 'Data entry', 'Tea maker', 'Cleaner'];
const NOW = new Date('2027-03-03T05:30:00.000Z');
const ctx = (over: Partial<BotContext> = {}): BotContext => ({ ad: null, trades: TRADES, officeOpen: true, minAge: 18, now: NOW, oneMessage: true, ...over });
const text = (body: string) => ({ kind: 'text' as const, body });
const JOB: DetailItem[] = ['name', 'work', 'age', 'stayArea', 'workArea', 'start'];
const STAFF: DetailItem[] = ['businessName', 'staffNeeded', 'area', 'name'];
const job = (body: string, asked: DetailItem[] = JOB) => readDetails(body, asked, 'job', TRADES, NOW);
const staff = (body: string, asked: DetailItem[] = STAFF) => readDetails(body, asked, 'staff', TRADES, NOW);

const SHILPA = { name: 'Shilpa', work: 'Data entry', age: 25, stayArea: 'Marathahalli', workArea: 'any', startWhen: 'soon' };
const SHILPA_LINES = ['1. Shilpa', '2. data entry', '3. 25', '4. Marathahalli', '5. any', '6. tomorrow'];

/** A new chat that says "I want a job", then these messages. Stops at the end of the bot. */
function chat(messages: string[], first = 'I want a job', c: BotContext = ctx()) {
  let turn: BotTurn = botStart(text(first), c);
  const sent = [...turn.replies];
  for (const m of messages) {
    if (!turn.step) break;
    turn = botNext(turn.step, turn.answers, text(m), c)!;
    sent.push(...turn.replies);
  }
  return { turn, sent };
}

describe('One details message: the wording', () => {
  it('a job seeker gets the welcome line and six numbered items, Kannada first', () => {
    const turn = botStart(text('I want a job'), ctx());
    expect(turn.step).toBe('job_details');
    expect(turn.answers).toMatchObject({ v: 3, kind: 'job', askedItems: JOB });
    expect(turn.replies).toHaveLength(1);
    expect(turn.replies[0].buttons).toBeUndefined();
    expect(turn.replies[0].text).toBe(render(stackWords(BOT_WORDS.introJob, numberedList(BOT_WORDS.sendTogether, JOB.map((i) => (BOT_ITEMS.job as Record<string, { kn: string; en: string }>)[i])))));
    // One list, so no "a few quick questions", and an empty line under the welcome.
    expect(turn.replies[0].text).not.toMatch(/quick questions|ಚಿಕ್ಕ ಪ್ರಶ್ನೆ/);
    expect(turn.replies[0].text).toContain('We will help you find a job.\n\nPlease send these in one message:\n1. Name');
    expect(turn.replies[0].text).toContain('Please send these in one message:\n1. Name\n2. Which work you want\n3. Age\n4. Area you stay in\n5. Area you want to work in\n6. When you can start');
  });

  it('work known from the words or the ad is left out and the list is renumbered', () => {
    for (const turn of [botStart(text('I want a cook job'), ctx()), botStart(text('hello'), ctx({ ad: { headline: 'Cook jobs', body: null } }))]) {
      expect(turn.answers.work).toBe('Cook');
      expect(turn.answers.askedItems).toEqual(['name', 'age', 'stayArea', 'workArea', 'start']);
      expect(turn.replies[0].text).toContain('1. Name\n2. Age\n3. Area you stay in');
      expect(turn.replies[0].text).not.toContain('Which work');
    }
  });

  it('a business gets four items; the staff they already named is left out', () => {
    expect(botStart(text('I need staff'), ctx()).answers.askedItems).toEqual(STAFF);
    const turn = botStart(text('need 2 cooks'), ctx());
    expect(turn.step).toBe('staff_details');
    expect(turn.answers.askedItems).toEqual(['businessName', 'area', 'name']);
    expect(turn.replies[0].text).toContain('1. Business name\n2. Area of the business\n3. Your name');
  });

  it('unclear: the same welcome with buttons, then the one details message', () => {
    const start = botStart(text('hi'), ctx());
    expect(start).toMatchObject({ step: 'kind', answers: { v: 3 } });
    expect(start.replies[0].buttons).toHaveLength(2);
    const turn = botNext('kind', start.answers, { kind: 'text', body: 'Job', interactiveId: 'kind_job' }, ctx())!;
    expect(turn.step).toBe('job_details');
    expect(turn.replies).toHaveLength(1);
    expect(turn.replies[0].text.startsWith('ದಯವಿಟ್ಟು')).toBe(true);
  });

  it('switch off: one question at a time, as before', () => {
    const turn = botStart(text('I want a job'), ctx({ oneMessage: false }));
    expect(turn).toMatchObject({ step: 'trade', answers: { v: 2 } });
    expect(botNext('trade', turn.answers, text('cook'), ctx({ oneMessage: false }))).toMatchObject({ step: 'name' });
  });

  it('a v2 or v1 chat in the middle carries on one at a time, whatever the switch says now', () => {
    const state = upgradeV1('name', { v: 2, kind: 'job', work: 'Cook' })!;
    expect(botNext(state.step, state.answers, text('Ravi'), ctx())).toMatchObject({ step: 'age', answers: { v: 2 } });
    expect(upgradeV1('work', { kind: 'job' })).toMatchObject({ step: 'trade', answers: { v: 2 } });
    expect(upgradeV1('job_details', { v: 3, kind: 'job' })).toMatchObject({ step: 'job_details' });
  });
});

describe('Reading the reply', () => {
  it('numbered lines in one message', () => {
    expect(job(SHILPA_LINES.join('\n'))).toEqual(SHILPA);
  });

  it('every mark, inline numbers and Kannada digits and words', () => {
    expect(job('1) Shilpa\n2- data entry\n3 . 25\n4 Marathahalli\n5:any\n6) tomorrow')).toEqual(SHILPA);
    expect(job('1) Ravi 2) cook 3) 25')).toEqual({ name: 'Ravi', work: 'Cook', age: 25 });
    expect(job('೧. ಶಿಲ್ಪಾ\n೨. ಅಡುಗೆ\n೩. ೨೫\n೪. ಜಯನಗರ\n೫. ಎಲ್ಲಾದರೂ\n೬. ನಾಳೆ')).toEqual({ name: 'ಶಿಲ್ಪಾ', work: 'Cook', age: 25, stayArea: 'ಜಯನಗರ', workArea: 'ಎಲ್ಲಾದರೂ', startWhen: 'soon' });
  });

  it('"1.manager" and "2.4" style', () => {
    expect(staff('1.manager\n2.4')).toEqual({ businessName: 'manager', staffNeeded: '4' });
  });

  it('labels', () => {
    expect(job('Name: Ravi\nAge - 25\nWork: driver\nArea: BTM\nWork area: HSR\nStart: next week')).toEqual({ name: 'Ravi', age: 25, work: 'Driver', stayArea: 'BTM', workArea: 'HSR', startWhen: 'later' });
    expect(job('ಹೆಸರು ರವಿ\nವಯಸ್ಸು ೨೫')).toEqual({ name: 'ರವಿ', age: 25 });
  });

  it('no numbers: by position when there are as many lines or comma parts as items', () => {
    expect(job('Shilpa\ndata entry\n25\nMarathahalli\nany\ntomorrow')).toEqual(SHILPA);
    expect(job('Shilpa, data entry, 25, Marathahalli, any, tomorrow')).toEqual(SHILPA);
    expect(job('hi sir\nShilpa\ndata entry\n25 years\nMarathahalli\nany\ntomorrow')).toEqual(SHILPA);
    expect(staff('Kote Cafe, 1 tea maker 1 cleaner, KR Market, Pavan')).toEqual({ businessName: 'Kote Cafe', staffNeeded: '1 tea maker 1 cleaner', area: 'KR Market', name: 'Pavan' });
    expect(staff('Sri Sai\n2 cooks\nJayanagar\nMeena')).toEqual({ businessName: 'Sri Sai', staffNeeded: '2 cooks', area: 'Jayanagar', name: 'Meena' });
    // A line of chatter shifts the places: not read by position, only what is certain.
    expect(job('I want job\nRavi\ncook\n25\nBTM\nHSR\ntoday')).toEqual({ work: 'Cook', age: 25, startWhen: 'soon' });
    // Counts of two kinds of staff are not item numbers.
    expect(staff('2 cooks\n3 waiters')).toEqual({ staffNeeded: '2 cooks, 3 waiters' });
    // Work known from the ad, written anyway.
    expect(job('Ravi, cook, 25, BTM, HSR, today', ['name', 'age', 'stayArea', 'workArea', 'start'])).toEqual({ name: 'Ravi', age: 25, stayArea: 'BTM', workArea: 'HSR', startWhen: 'soon' });
  });

  it('otherwise only what is certain: never a name or an area', () => {
    expect(job('Manasa Chikkalasandra 29 House keeping')).toEqual({ work: 'Housekeeping', age: 29 });
    expect(job('I have 2 years experience in cooking, stay in Kengeri')).toEqual({ work: 'Cook', stayArea: 'Kengeri' });
    for (const junk of ['hi', 'ok', '?', 'hello sir', 'what is the salary?', '👍']) expect(job(junk)).toEqual({});
  });

  it.each([
    'I have 2 years experience',
    '15 years experience in cooking',
    'cooking 15 years',
    '3 months',
    'salary 15000',
    'salary 16k',
    '₹ 17',
    'I stay 15 km away',
    'HSR sector 16',
    '15th cross',
    'can join after 15 days',
    'my number 98765 43210',
    '3. 2 years',
    '3) 1 year experience',
  ])('"%s" is not an age', (body) => {
    expect(job(body).age).toBeUndefined();
  });

  it('an age said in words or in its place', () => {
    for (const body of ['age 17', 'I am 17', '17 years old', '17', '3. 17', 'Age: 17']) expect(job(body).age).toBe(17);
    // A birth year in the age's place errs young.
    expect(job('3. 2009').age).toBe(17);
  });

  it('keeps the newest text up to the cap', () => {
    expect(addDetailsText('a'.repeat(MAX_DETAILS_TEXT), 'Ravi')).toHaveLength(MAX_DETAILS_TEXT);
    expect(addDetailsText('a'.repeat(MAX_DETAILS_TEXT), 'Ravi').endsWith('\nRavi')).toBe(true);
  });
});

describe('When the bot answers', () => {
  it('all in one message: one thank-you, two messages in all', () => {
    const { turn, sent } = chat([SHILPA_LINES.join('\n')]);
    expect(turn).toMatchObject({ step: null, end: 'done' });
    expect(turn.answers).toMatchObject(SHILPA);
    expect(sent).toHaveLength(2);
    expect(sent[1].text).toBe(render(BOT_WORDS.thanksJob('Shilpa', true)));
  });

  it('one per message: silent until all but one are there, and the last still fills in', () => {
    const { turn, sent } = chat(SHILPA_LINES);
    expect(turn.end).toBe('done');
    expect(sent).toHaveLength(2);
    expect(turn.answers.startWhen).toBeUndefined();
    expect(lateDetails(turn.answers, '6. tomorrow', ctx())).toMatchObject(SHILPA);
    expect(lateDetails(turn.answers, 'ok thanks', ctx())).toBeNull();
    // Unnumbered, one per message.
    expect(chat(['Shilpa', 'data entry', '25', 'Marathahalli', 'any', 'tomorrow']).turn.answers).toMatchObject(SHILPA);
    expect(chat(['Shilpa', 'data entry', '25', 'Marathahalli', 'any']).sent).toHaveLength(1);
  });

  it('"hi", "ok", "?" and a part answer send nothing', () => {
    const { turn, sent } = chat(['hi', 'ok', '?', 'Manasa Chikkalasandra 29 House keeping']);
    expect(sent).toHaveLength(1);
    expect(turn.step).toBe('job_details');
  });

  it('age 17 stops politely', () => {
    const { turn, sent } = chat(['I am 17']);
    expect(turn).toMatchObject({ end: 'under_age', answers: { ended: 'under_age', age: 17 } });
    expect(sent[1].text).toBe(render(BOT_WORDS.underAge(18)));
  });

  it('staff in one line', () => {
    const { turn, sent } = chat(['Kote Cafe, 1 tea maker 1 cleaner, KR Market, Pavan'], 'I need staff');
    expect(turn.answers).toMatchObject({ businessName: 'Kote Cafe', area: 'KR Market', name: 'Pavan' });
    expect(sent[1].text).toBe(render(BOT_WORDS.thanksStaff('Pavan', true)));
  });

  it('"call me" stops and keeps what came with it', () => {
    const { turn } = chat(['Name: Ravi, please call me']);
    expect(turn).toMatchObject({ end: 'call_me', answers: { name: 'Ravi', ended: 'call_me' } });
  });

  it('a voice note is acknowledged once; a tap on the old buttons is nothing', () => {
    const start = botStart(text('I want a job'), ctx());
    const voice = botNext('job_details', start.answers, { kind: 'other', body: '', mediaType: 'audio' }, ctx())!;
    expect(voice.replies[0].text).toBe(render(BOT_WORDS.voiceNote));
    expect(botNext('job_details', voice.answers, { kind: 'other', body: '', mediaType: 'audio' }, ctx())).toBeNull();
    expect(botNext('job_details', start.answers, { kind: 'text', body: 'Job', interactiveId: 'kind_job' }, ctx())).toBeNull();
  });

  it('the nudge asks only for what is missing, numbered afresh; the next usable answer closes', () => {
    const { turn } = chat(['1. Ravi\n2. cook\n3. 25']);
    const nudge = detailsNudge('job_details', turn.answers);
    expect(nudge.answers).toMatchObject({ askedItems: ['stayArea', 'workArea', 'start'], detailsText: '', detailsNudged: true });
    expect(nudge.reply.text).toContain('1. Area you stay in\n2. Area you want to work in\n3. When you can start');
    expect(botNext('job_details', nudge.answers, text('ok'), ctx())).toMatchObject({ step: 'job_details', replies: [] });
    const done = botNext('job_details', nudge.answers, text('1. BTM'), ctx())!;
    expect(done.end).toBe('done');
    expect(done.answers).toMatchObject({ name: 'Ravi', work: 'Cook', age: 25, stayArea: 'BTM' });
    // One item left: a plain answer is it; "hi" is not.
    const one = detailsNudge('job_details', { v: 3, kind: 'job', work: 'Cook', name: 'A', age: 30, stayArea: 'x', startWhen: 'soon', askedItems: JOB });
    expect(botNext('job_details', one.answers, text('hi'), ctx())!.replies).toEqual([]);
    expect(botNext('job_details', one.answers, text('Hebbal'), ctx())!.answers).toMatchObject({ workArea: 'Hebbal', name: 'A' });
  });

  it('agents see a v3 chat in the same fields', () => {
    const { turn } = chat([SHILPA_LINES.join('\n')]);
    expect(botDetailsOf(turn.answers as BotAnswers, NOW)).toMatchObject({ lookingFor: 'job', name: 'Shilpa', workOrBusiness: 'Data entry', age: '25', stayArea: 'Marathahalli', workArea: 'any', startWhen: 'soon', area: null });
    expect(botDetailsOf({ v: 3, kind: 'job', area: 'x' }, null)).toMatchObject({ stayArea: null, area: 'x' });
  });
});
