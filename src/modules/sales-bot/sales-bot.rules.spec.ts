import { PRACTICE_CHATS, practiceChatsText } from './sales-bot-examples';
import {
  BIG_MODEL, SMALL_MODEL, amountsIn, ageToConfirm, birthDateLooksWrong, callBackSlots, callBackWasOffered, correctedDetails, costMicros, isTestPhone, isUnderAge, maxPeople, missingForLink, moneyTooSoon, needsCarefulModel, pickModel, readDetails, readReply, replyProblem, saysStop, spellOutDates, spendLimits, saysFreeToday, saysNotInterested, saysProfileMade, termsWereTold, tiringQuestion, versionOf, wantsUsAgain,
} from './sales-bot.rules';
import { withoutPrivateNumbers } from '../app-chat/app-chat.constants';
import { SalesPrices, linkMessage, salesPlaybook } from './sales-bot-prompt';

const NOW = new Date('2027-03-03T05:30:00.000Z');
const facts = { prices: [499, 99, 400], known: 'Minimum 18k\n4 years', vacancyCodes: ['VC-00001'], paid: false, ownPhone: '080 4831 8000' };
const problem = (text: string, extra: Partial<typeof facts> = {}, vacancyCode = '') => replyProblem({ messages: [text], vacancyCode }, { ...facts, ...extra });

describe('Sales bot rules (owner, 28 Dec 2026)', () => {
  describe('what may never go out', () => {
    it.each([
      ['a promise of a job', 'Pay and you will surely get the job.'],
      ['a guaranteed job', 'We give a guaranteed job in 7 days.'],
      ['a promise after "don\'t worry"', 'Don\'t worry, you will definitely get an interview.'],
      ['100% job', '100% job, come fast'],
      ['"verified" people', 'We have verified cooks near you.'],
      ['asking for an OTP', 'Please send me the OTP you got.'],
      ['asking for Aadhaar', 'Share your Aadhaar number here.'],
      ['a payment nobody confirmed', 'Got your ₹99, Ravi.'],
      ['a web address', 'Open https://pay.example.com now'],
      ['somebody else\'s number', 'Call 91803 12719 now'],
      ['a wrong price', 'You pay only ₹199 now.'],
      ['a price nobody said', 'This job gives ₹25,000 a month.'],
    ])('%s', (_what, text) => expect(problem(text)).not.toBeNull());

    it.each([
      'That I can\'t promise, no agency can give a job guarantee.',
      'Total is ₹499. You pay ₹99 now. The other ₹400 is only after your job is finalised.',
      'Nobody from Laboura will ask you to send the OTP.',
      'So ₹18,000 a month, near Jayanagar. Did I get it right?',
      'Our office number is 080 4831 8000.',
      'ಒಟ್ಟು ₹499. ಈಗ ₹99 ಮಾತ್ರ. ಉಳಿದ ₹400 ನಿಮ್ಮ ಕೆಲಸ ಫೈನಲ್ ಆದ್ಮೇಲೆ.',
    ])('lets a true line through: %s', (text) => expect(problem(text)).toBeNull());

    it('a vacancy only from the list, and "received" only once the bank said so', () => {
      expect(problem('There is one in JP Nagar.', {}, 'VC-09999')).not.toBeNull();
      expect(problem('There is one in JP Nagar.', {}, 'VC-00001')).toBeNull();
      expect(problem('Got your ₹99, Ravi.', { paid: true })).toBeNull();
    });

    it('reads amounts in the ways people write them', () => {
      expect(amountsIn('₹2,000, Rs. 99, 499 rupees, ₹18k and 4 years')).toEqual([2000, 99, 18000, 499]);
    });
  });

  describe('when the link may go', () => {
    const full = { name: 'Ravi', work: 'driver', yearsExperience: 4, area: 'Jayanagar', salaryRupees: 18000, dateOfBirth: '1997-08-15' };
    it('needs every detail, and a fresher\'s 0 years counts as an answer', () => {
      expect(missingForLink('job_seeker', full)).toEqual([]);
      expect(missingForLink('job_seeker', { ...full, yearsExperience: 0 })).toEqual([]);
      expect(missingForLink('job_seeker', { name: 'Ravi', work: 'driver' })).toHaveLength(4);
      expect(missingForLink('unknown', full)).toHaveLength(1);
      expect(missingForLink('business', { name: 'Suma', contactRole: 'owner', businessName: 'Suma Mess', area: 'Koramangala', work: 'cook', headcount: 1 })).toEqual([]);
    });
    it('needs the total, the first part and the refund days to have been told', () => {
      const t = { totalRupees: 499, firstRupees: 99, refundDays: 30 };
      expect(termsWereTold('Total ₹499, ₹99 now. No suitable interview in 30 days, it comes back.', t)).toBe(true);
      expect(termsWereTold('Pay ₹99 now, back in 30 days', t)).toBe(false);
      expect(termsWereTold('Total ₹499, 30 days', t)).toBe(false);
    });
    it('stops a person under 18 by a believable date of birth only', () => {
      expect(isUnderAge({ dateOfBirth: '2009-03-04' }, 18, NOW)).toBe(true);
      expect(isUnderAge({ dateOfBirth: '2009-03-03' }, 18, NOW)).toBe(false);
      expect(isUnderAge({}, 18, NOW)).toBe(false);
      // A bare number can be years of work ("16+", 29 Dec 2026): the date of birth is asked before anyone is refused.
      expect(isUnderAge({ age: 17 }, 18, NOW)).toBe(false);
      expect(ageToConfirm({ age: 17 }, 18)).toBe(true);
      expect(ageToConfirm({ age: 17, dateOfBirth: '2009-03-04' }, 18)).toBe(false);
      expect(ageToConfirm({ age: 40 }, 18)).toBe(false);
    });
    it('a joining date, this year, or a minor with 8 years of work is asked again, never refused', () => {
      for (const d of [{ dateOfBirth: '2018-10-25' }, { dateOfBirth: '2026-11-16' }, { dateOfBirth: '2010-01-01', yearsExperience: 8 }]) {
        expect(birthDateLooksWrong(d, 18, NOW)).toBe(true);
        expect(isUnderAge(d, 18, NOW)).toBe(false);
      }
      expect(birthDateLooksWrong({ dateOfBirth: '1997-08-15', yearsExperience: 4 }, 18, NOW)).toBe(false);
      expect(birthDateLooksWrong({ dateOfBirth: '2010-01-01' }, 18, NOW)).toBe(false);
    });
    it('half years of work count: 1.10, 2.5 and 3.5 are known, nonsense is not', () => {
      for (const [said, years] of [['1.10', 1], ['2.5', 2], [3.5, 3], ['0.5', 0], ['14', 14], [7, 7]] as const) expect(readDetails({ yearsExperience: said }).yearsExperience).toBe(years);
      for (const said of ['', 'two', '.5', '2.5.1', '61']) expect(readDetails({ yearsExperience: said }).yearsExperience).toBeUndefined();
    });
  });

  describe('who answers and what it costs', () => {
    const limits = spendLimits({} as NodeJS.ProcessEnv);
    it('the small model by default, the careful one for money, doubt and anger', () => {
      expect(needsCarefulModel('Hi need driver job in Jayanagar')).toBe(false);
      for (const m of ['Any charges?', 'is this fake', 'one agency cheated me', 'ದುಡ್ಡು ಎಷ್ಟು', 'duddu yeshtu', 'पैसा लगेगा?']) expect(needsCarefulModel(m)).toBe(true);
      expect(pickModel({ careful: false, spentMicros: 0, limits })).toBe(SMALL_MODEL);
      expect(pickModel({ careful: true, spentMicros: 0, limits })).toBe(BIG_MODEL);
    });
    it('from $80 everyone gets the small model, at $95 nobody is answered', () => {
      expect(pickModel({ careful: true, spentMicros: 79_999_999, limits })).toBe(BIG_MODEL);
      expect(pickModel({ careful: true, spentMicros: 80_000_000, limits })).toBe(SMALL_MODEL);
      expect(pickModel({ careful: true, spentMicros: 94_999_999, limits })).toBe(SMALL_MODEL);
      expect(pickModel({ careful: false, spentMicros: 95_000_000, limits })).toBeNull();
    });
    it('counts cost in millionths of a dollar; an unknown model is counted high', () => {
      const usage = { input: 1000, cacheWrite: 0, cacheRead: 5000, output: 300 };
      expect(costMicros(SMALL_MODEL, usage)).toBe(300);
      expect(costMicros(BIG_MODEL, usage)).toBe(5500);
      expect(costMicros('something-new', usage)).toBeGreaterThan(costMicros(BIG_MODEL, usage));
    });
    it('a wrong limit on the server keeps the safe one', () => {
      expect(spendLimits({ SALES_BOT_STOP_USD: 'lots', SALES_BOT_SMALL_ONLY_USD: '-4' } as unknown as NodeJS.ProcessEnv)).toEqual(limits);
      expect(spendLimits({ SALES_BOT_STOP_USD: '10' } as unknown as NodeJS.ProcessEnv)).toEqual({ smallOnlyMicros: 10_000_000, stopMicros: 10_000_000 });
    });
  });

  it('"stop" and "not interested" alone end it; inside a sentence they do not', () => {
    for (const m of ['Stop', 'not interested.', 'ಬೇಡ', 'pls stop', "don't message me again"]) expect(saysStop(m)).toBe(true);
    for (const m of ['near the bus stop', 'my last job stopped paying', 'not interested in night shift']) expect(saysStop(m)).toBe(false);
  });

  it('a bare "beda" to our own question is an answer; a real stop stays a stop', () => {
    expect(saysStop('ಬೇಡ', 'ಲಿಂಕ್ ಕಳಿಸಲಾ?')).toBe(false);
    expect(saysStop('beda', 'Shall I send the link?')).toBe(false);
    expect(saysStop('beda', 'Open the link when you are free.')).toBe(true);
    for (const m of ['stop', 'not interested', "don't message me"]) expect(saysStop(m, 'Shall I send the link?')).toBe(true);
  });

  it('who is answered again after a stop or an age refusal', () => {
    for (const m of ['ಬೇಕು', 'ಏನು ಅಂತ', 'Hii', "I don't have money"]) expect(wantsUsAgain(m, 'stopped')).toBe(true);
    for (const m of ['ok', 'Thank you.', 'ಸರಿ', 'stop', '']) expect(wantsUsAgain(m, 'stopped')).toBe(false);
    for (const m of ['Sir age ala ri, experience 16+', 'Company joining date 25 October 2018']) expect(wantsUsAgain(m, 'under_age')).toBe(true);
    expect(wantsUsAgain('ok sir', 'under_age')).toBe(false);
    // A staff member took it over: never hers again. (The team only heard of it, or they paid: sales-bot-stay.rules.spec.ts.)
    expect(wantsUsAgain('hello 18', 'handed_over')).toBe(false);
    for (const m of ['ok send me the link', 'ಇಲ್ಲೇ ಮಾಡೋಣ', 'I will register here']) expect(wantsUsAgain(m, 'handed_over', 'asked_for_person')).toBe(true);
    for (const m of ['when will you call', 'hello']) expect(wantsUsAgain(m, 'handed_over', 'asked_for_person')).toBe(true);
    expect(wantsUsAgain('ok', 'handed_over', 'asked_for_person')).toBe(false);
    expect(wantsUsAgain('the link did not take my money', 'handed_over', 'says_paid')).toBe(true);
  });

  it('knows when the call back was already offered, in her languages', () => {
    for (const m of ['I will arrange a call back.', 'ಕಾಲ್ ಬ್ಯಾಕ್ ವ್ಯವಸ್ಥೆ ಮಾಡ್ತೀನಿ', 'call-back maadistini', 'मैं कॉल बैक करवा दूँगी']) expect(callBackWasOffered(['hi', m])).toBe(true);
    expect(callBackWasOffered(['Our team will call you.', 'Shall I send the link?'])).toBe(false);
  });

  it('the profile first, the money after their answer; asked for the price, she tells it at once', () => {
    const t = { totalRupees: 499, firstRupees: 99, refundDays: 30 };
    expect(moneyTooSoon(['Profile is created. Pay ₹99 now.'], true, '1 Jan 2000', t)).toBe(true);
    expect(moneyTooSoon(['Profile is created. Lowest ₹30,000, noted.'], true, '1 Jan 2000', t)).toBe(false);
    expect(moneyTooSoon(['It is ₹99 now.'], true, '1 Jan 2000, how much do you charge?', t)).toBe(false);
    expect(moneyTooSoon(['It is ₹99 now.'], false, 'yes', t)).toBe(false);
    for (const m of ['your profile is created', 'I have created your profile', 'Your profile is ready, Ravi', 'ನಿಮ್ಮ ಪ್ರೊಫೈಲ್ ರೆಡಿ', 'आपकी प्रोफाइल तैयार है']) expect(saysProfileMade(m)).toBe(true);
    for (const m of ['Shall I create a profile for you?', 'We start once your profile is active.', 'Your interview is ready']) expect(saysProfileMade(m)).toBe(false);
  });

  it('a correction after the profile is made: only what they typed now, never a different spelling of the old', () => {
    const had = { name: 'Dish', area: 'Tumkur', salaryRupees: 80000, dateOfBirth: '2000-01-01', work: 'driver' };
    expect(correctedDetails(had, had, { ...had, salaryRupees: 30000 }, 'no, 30000 is ok')).toEqual({ salaryRupees: 30000 });
    expect(correctedDetails(had, had, { ...had, dateOfBirth: '2010-01-01' }, 'sorry 1 jan 2010')).toEqual({ dateOfBirth: '2010-01-01' });
    expect(correctedDetails(had, had, { ...had, area: 'Tumakuru', name: 'Dish K' }, 'ok send')).toEqual({});
    expect(correctedDetails(had, {}, { ...had, salaryRupees: 1 }, '5')).toEqual({});
  });

  it('"free today" to somebody who pays now is caught; the true story and a correction are not', () => {
    for (const m of [
      'Registering is free for you today, nothing is paid now.', 'Shall I send you the link now? Registration is free for you today.', 'Our registration is free for you today, nothing is paid now.',
      'You don\'t need any money today.', 'ರಿಜಿಸ್ಟ್ರೇಷನ್ ಉಚಿತ, ಈಗ ಯಾವ ಹಣವೂ ಕಟ್ಟಬೇಕಾಗಿಲ್ಲ.', 'आज रजिस्टर करना फ्री है.', 'The free registration link is coming next.',
    ]) expect([m, saysFreeToday(m)]).toEqual([m, true]);
    for (const m of [
      'Registering is not free: ₹99 is paid now.', 'Arun, earlier we registered people for free. We found jobs and called them first.', 'ಇಲ್ಲಿ ರಿಜಿಸ್ಟರ್ ಮಾಡೋಕೆ ಈಗ ₹99 ಕೊಡಬೇಕು, ಅದು ಫ್ರೀ ಅಲ್ಲ.',
      'ಯಾಕಂದ್ರೆ ಮೊದಲು ಫ್ರೀ ಮಾಡಿದಾಗ ತುಂಬಾ ಜನ ಫೋನ್ ಎತ್ತಲಿಲ್ಲ.', 'Up to 2 free replacements in 60 days.', 'Only ₹99 today, and ₹400 after your job is final.',
    ]) expect([m, saysFreeToday(m)]).toEqual([m, false]);
  });

  it('the name comes first for everybody', () => {
    for (const side of ['job_seeker', 'business', 'unknown'] as const) {
      expect(missingForLink(side, {})[0]).toMatch(/^(full name|name of)/);
      expect(missingForLink(side, { name: 'Ravi' }).some((m) => /^(full name|name of)/.test(m))).toBe(false);
    }
  });

  it("the owner's practice chats are in her script, and her own lines there keep her own rules", () => {
    const amounts = { first: '₹99', rest: '₹400', total: '₹499', days: '30' };
    const script = practiceChatsText(amounts);
    expect(script).not.toMatch(/[{}]/);
    for (const chat of PRACTICE_CHATS) {
      const mine = chat.lines.filter(([who]) => who === 'You').map(([, words]) => words);
      expect(new Set(mine).size).toBe(mine.length);
      for (const words of mine) {
        expect(script).toContain(words.replace(/\{(\w+)\}/g, (_, k: keyof typeof amounts) => amounts[k]));
        expect(words.length).toBeLessThanOrEqual(450);
        expect(words).not.toMatch(/https?:|\d{10}/);
      }
      for (const words of mine) expect(tiringQuestion([words], [])).toBeNull();
    }
  });

  it('"not interested" is not yet a stop; idle and double questions are written again', () => {
    for (const m of ['Not interested', 'I am not interested sir', "No, I'm not interested", 'ಆಸಕ್ತಿ ಇಲ್ಲ', 'interest illa bro']) expect(saysNotInterested(m)).toBe(true);
    for (const m of ['stop', 'I am interested', 'not interested in night shift', 'no']) expect(saysNotInterested(m)).toBe(false);
    expect(tiringQuestion(['Why did you leave that job?'], ['full name'])).toContain('NEXT QUESTION');
    expect(tiringQuestion(['ಈಗ ನೀವು ಹೇಗೆ ಹುಡುಕುತ್ತಿದ್ದೀರಿ?'], [])).not.toBeNull();
    expect(tiringQuestion(['Which work? Which area?'], [])).not.toBeNull();
    expect(tiringQuestion(['Do you know what kind of business they run? A shop, a hotel, a factory? That is enough.'], [])).toBeNull();
    expect(tiringQuestion(['Good. Your full name and date of birth?'], ['full name'])).toBeNull();
  });

  it('call back hours: at 3 PM it is 4 to 5; evenings, Sundays and the last half hour move on', () => {
    const ist = (text: string) => new Date(`${text}+05:30`);
    const first = (text: string) => callBackSlots(ist(text), 1)[0];
    expect(first('2026-12-30T15:00:00')).toEqual({ start: ist('2026-12-30T16:00:00'), words: 'today between 4 PM and 5 PM' });
    expect(first('2026-12-30T15:40:00').words).toBe('today between 5 PM and 6 PM');
    expect(first('2026-12-30T11:10:00').words).toBe('today between 12 PM and 1 PM');
    expect(first('2026-12-30T17:20:00').words).toBe('today between 6 PM and 7 PM');
    expect(first('2026-12-30T18:00:00').words).toBe('tomorrow between 9 AM and 10 AM');
    expect(first('2026-12-30T02:00:00').words).toBe('today between 9 AM and 10 AM');
    expect(first('2027-01-02T20:00:00').words).toBe('on Monday between 9 AM and 10 AM');
    expect(callBackSlots(ist('2026-12-30T17:20:00'), 3).map((s) => s.words)).toEqual(['today between 6 PM and 7 PM', 'tomorrow between 9 AM and 10 AM', 'tomorrow between 10 AM and 11 AM']);
  });

  it('each person has one of five versions, always the same one', () => {
    const seen = new Set(Array.from({ length: 200 }, (_, i) => versionOf(`chat-${i}`)));
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5]);
    expect(versionOf('a')).toBe(versionOf('a'));
  });

  it('keeps only sensible details and a usable reply', () => {
    expect(readDetails({ name: ' Ravi  K ', salaryRupees: '18,000', dateOfBirth: '1997-02-31', age: '', yearsExperience: '0', shift: 'evening', headcount: 'two' })).toEqual({ name: 'Ravi K', salaryRupees: 18000, yearsExperience: 0 });
    expect(readReply({ messages: [], action: 'none' })).toBeNull();
    expect(readReply({ messages: ['Hi'], action: 'delete_everything' })).toBeNull();
    expect(readReply({ messages: ['a', 'b', 'c'], action: 'none', side: 'martian' })).toMatchObject({ messages: ['a', 'b'], side: 'unknown' });
  });

  it('a birth date next to a salary is still read; phone and Aadhaar numbers stay hidden', () => {
    const sent = (m: string) => withoutPrivateNumbers(spellOutDates(m));
    expect(sent('Ravi 15-08-1997 18000')).toBe('Ravi 15 Aug 1997, 18000');
    expect(sent('5/3/1990')).toBe('5 Mar 1990,');
    expect(sent('98765 43210')).toBe('[hidden number]');
    expect(sent('1234 5678 9012')).toBe('[hidden number]');
    expect(sent('1234-5678-1990')).not.toContain('5678');
  });

  it('only the numbers on the server\'s test list, and 50 people unless raised', () => {
    const env = { SALES_BOT_TEST_PHONES: '98765 43210, +91 9000000001' } as unknown as NodeJS.ProcessEnv;
    expect(isTestPhone('+919876543210', env)).toBe(true);
    expect(isTestPhone('+919876543211', env)).toBe(false);
    expect(isTestPhone('+919876543210', {} as NodeJS.ProcessEnv)).toBe(false);
    expect(maxPeople(undefined, {} as NodeJS.ProcessEnv)).toBe(50);
    expect(maxPeople('250', { SALES_BOT_MAX_PEOPLE: 'all' } as unknown as NodeJS.ProcessEnv)).toBe(250);
    expect(maxPeople('250', { SALES_BOT_MAX_PEOPLE: '20' } as unknown as NodeJS.ProcessEnv)).toBe(20);
  });

  it('every price in the playbook and the link message comes from the pricing policy', () => {
    const p: SalesPrices = {
      activationFeePaise: 60000, firstPaymentPaise: 15000, jobSeekerGuaranteeDays: 21, adultMinimumAge: 18, firstHireFeePaise: 70000, firstHireRefundDays: 12, firstHireRefundTurnDowns: 3, placementFeePercent: 11, replacementWindowDays: 45, maxFreeReplacements: 4, gstPercent: 0,
    };
    const words = salesPlaybook(p);
    expect(words).toContain('Total service charge ₹600. ₹150 first, the other ₹450');
    expect(words).toContain('₹700 for the first hire');
    expect(words).not.toMatch(/₹(499|99|400)\b/);
    expect(words).not.toContain('GST');
    expect(salesPlaybook({ ...p, gstPercent: 18 })).toContain('18% GST is added to what a business pays');
    for (const language of ['en', 'kn', 'hi'] as const) {
      for (const kind of ['payment', 'registration'] as const) {
        const m = linkMessage(kind, 'LINK', p, language);
        for (const part of ['LINK', '₹600', '₹150', '₹450', '21']) expect(m).toContain(part);
      }
    }
  });
});
