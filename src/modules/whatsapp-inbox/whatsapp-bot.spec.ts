import { BOT_TEXT, botDetailsOf, botEndText, botNext, botStart, cleanAnswer, parseKindAnswer } from './whatsapp-bot';

describe('WhatsApp details bot rules', () => {
  it('starts with the welcome question', () => {
    expect(botStart()).toEqual({ step: 'kind', answers: {}, replies: [BOT_TEXT.welcome] });
  });

  it('reads 1 / 2 and plain words, and says "unclear" for anything else or for both at once', () => {
    for (const text of ['1', ' 1 ', '1.', 'one', 'job', 'I need a job', 'looking for work']) expect(parseKindAnswer(text)).toBe('job');
    for (const text of ['2', '2 please', 'two', 'staff', 'I want to hire workers', 'need employees']) expect(parseKindAnswer(text)).toBe('staff');
    for (const text of ['', 'hi', 'maybe', '3', '10', 'job and staff', 'I am a worker looking for a job']) expect(parseKindAnswer(text)).toBeNull();
  });

  it('cleans an answer to one short line', () => {
    expect(cleanAnswer('  JP \n  Nagar  ')).toBe('JP Nagar');
    expect(cleanAnswer('x'.repeat(500))).toHaveLength(120);
  });

  it('the job path: name, work, area, end', () => {
    let turn = botNext('kind', {}, '1', true);
    expect(turn).toMatchObject({ step: 'name', replies: [BOT_TEXT.name] });
    turn = botNext('name', turn.answers, 'Ravi Kumar', true);
    expect(turn).toMatchObject({ step: 'work', replies: [BOT_TEXT.work] });
    turn = botNext('work', turn.answers, 'cook', true);
    expect(turn).toMatchObject({ step: 'job_area', replies: [BOT_TEXT.jobArea] });
    turn = botNext('job_area', turn.answers, 'JP Nagar', true);
    expect(turn.step).toBeNull();
    expect(turn.answers).toEqual({ kind: 'job', name: 'Ravi Kumar', work: 'cook', area: 'JP Nagar' });
    expect(turn.replies).toEqual([botEndText('Ravi Kumar', true)]);
  });

  it('the staff path: name, business, staff and how many, area, end', () => {
    let turn = botNext('kind', {}, '2', false);
    turn = botNext('name', turn.answers, 'Meena', false);
    expect(turn).toMatchObject({ step: 'business', replies: [BOT_TEXT.business] });
    turn = botNext('business', turn.answers, 'Sri Foods', false);
    expect(turn).toMatchObject({ step: 'staff_needed', replies: [BOT_TEXT.staffNeeded] });
    turn = botNext('staff_needed', turn.answers, '2 cooks', false);
    expect(turn).toMatchObject({ step: 'biz_area', replies: [BOT_TEXT.bizArea] });
    turn = botNext('biz_area', turn.answers, 'Jayanagar', false);
    expect(turn.step).toBeNull();
    expect(turn.answers).toEqual({ kind: 'staff', name: 'Meena', businessName: 'Sri Foods', staffNeeded: '2 cooks', area: 'Jayanagar' });
    expect(turn.replies[0]).toContain('We are closed now (Mon–Sat, 9 AM–7 PM). Our team will call you when we open.');
  });

  it('an unclear first answer repeats the question once, then moves on as "unsure" and ends after the name', () => {
    const first = botNext('kind', {}, 'hmm', true);
    expect(first).toMatchObject({ step: 'kind', replies: [BOT_TEXT.kindAgain] });
    const second = botNext('kind', first.answers, 'what?', true);
    expect(second).toMatchObject({ step: 'name', replies: [BOT_TEXT.name] });
    expect(second.answers.kind).toBe('unsure');
    const done = botNext('name', second.answers, 'Kiran S', true);
    expect(done.step).toBeNull();
    expect(done.replies).toEqual([botEndText('Kiran S', true)]);
  });

  it('an empty answer changes nothing', () => {
    expect(botNext('name', { kind: 'job' }, '   ', true)).toEqual({ step: 'name', answers: { kind: 'job' }, replies: [] });
  });

  it('the end message names the first word of the name, in and out of office hours', () => {
    expect(botEndText('Ravi Kumar', true)).toBe('Thank you, Ravi! Our team will call you shortly.\n\nYou can keep messaging here if you want to add anything.');
    expect(botEndText('Ravi Kumar', false)).toBe('Thank you, Ravi! We are closed now (Mon–Sat, 9 AM–7 PM). Our team will call you when we open.\n\nYou can keep messaging here if you want to add anything.');
    expect(botEndText(undefined, true)).toContain('Thank you, there!');
  });

  it('the agent card: workOrBusiness is the work for a job seeker and the business for staff; nothing answered is no card', () => {
    expect(botDetailsOf(null, null)).toBeNull();
    expect(botDetailsOf({}, null)).toBeNull();
    expect(botDetailsOf({ kind: 'job', name: 'Ravi', work: 'Cook', area: 'BTM' }, new Date())).toEqual({ lookingFor: 'job', name: 'Ravi', workOrBusiness: 'Cook', staffNeeded: null, area: 'BTM', finished: true });
    expect(botDetailsOf({ kind: 'staff', name: 'Meena', businessName: 'Sri Foods', staffNeeded: '2 cooks' }, null)).toEqual({ lookingFor: 'staff', name: 'Meena', workOrBusiness: 'Sri Foods', staffNeeded: '2 cooks', area: null, finished: false });
  });
});
