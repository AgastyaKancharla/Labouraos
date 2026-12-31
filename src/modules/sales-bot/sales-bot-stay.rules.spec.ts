import { agreedBefore, asksAboutLink, asksForLink, asksToSendLink, asksToStop, lakhsAMonth, leavesItThere, onlyPolite, saysNothingOpen, saysYes, talksAboutThem } from './sales-bot-stay.rules';
import { amountsIn, readDetails, replyProblem, wantsUsAgain } from './sales-bot.rules';

/** Words from the real chats of 29 and 30 December 2026. */
const ask = 'If we fix one and you don\'t go, there\'s no refund. Shall I send the link?';

describe('she stays with people (owner, 31 Dec 2026)', () => {
  it('salaries in lakhs become a month\'s salary', () => {
    expect(lakhsAMonth('1.5lac')).toBe(150_000);
    expect(lakhsAMonth('1.5 lacs')).toBe(150_000);
    expect(lakhsAMonth('18.5 LPA')).toBe(154_167);
    expect(lakhsAMonth('Between 12 - 15 LPA')).toBe(100_000);
    expect(lakhsAMonth('12 Lakh per year\n8 April 1981')).toBe(100_000);
    expect(lakhsAMonth('2.5 lakhs per month')).toBe(250_000);
    expect(lakhsAMonth('4 lakh')).toBe(33_333);
    expect(lakhsAMonth('My current is CTC is 9 LPA and I am looking for 12 LPA')).toBe(100_000);
    expect(lakhsAMonth('My current ctc is 24 LPA , hence need monthly salary minimum 2 lakhs')).toBe(200_000);
    expect(lakhsAMonth('Current CTC is 12lakh')).toBeUndefined();
    expect(lakhsAMonth('Minimum salary should be 1 lakh per month')).toBe(100_000);
    expect(lakhsAMonth('20to 25k')).toBeUndefined();
    expect(readDetails({ salaryRupees: '1.5 lac' }).salaryRupees).toBe(150_000);
    expect(readDetails({ salaryRupees: '18k' }).salaryRupees).toBe(18_000);
    expect(readDetails({ salaryRupees: '₹18,000' }).salaryRupees).toBe(18_000);
    expect(readDetails({ salaryRupees: '154166.67' }).salaryRupees).toBe(154_166);
  });

  it('an amount in lakhs that they named may be said back; another one may not', () => {
    const facts = { prices: [99, 400, 499], known: 'My CTC is 18.5 LPA', vacancyCodes: [], paid: false, ownPhone: '080 4831 8000' };
    const say = (text: string) => replyProblem({ messages: [text], vacancyCode: '' }, facts);
    expect(amountsIn('₹1.5 lakh')).toEqual([150_000]);
    expect(say('₹18.5 lakh a year, noted.')).toBeNull();
    expect(say('That is about ₹1,54,000 a month.')).toBeNull();
    expect(say('We can give ₹2,00,000 a month.')).toContain('200000');
  });

  it('a clear yes to the link', () => {
    expect(asksToSendLink(ask)).toBe(true);
    expect(asksToSendLink('Good. Shall I send you the registration link now, or would you like to see our office in Jayanagar first?')).toBe(true);
    expect(asksToSendLink('Did the link open for you?')).toBe(false);
    for (const yes of ['Yes', 'Ok', 'K', 'Ok sir', 'Ok send', 'Yes send link', 'Ok send\nYes', 'Tq...ok'.slice(5), 'ಸರಿ', 'ಕಳಿಸಿ ಸರ್', 'Ya', 'Haan', 'हाँ', 'Sure', 'Okayyy', 'Ya sure', '👍', 'I am ready']) expect([yes, saysYes(yes)]).toEqual([yes, true]);
    for (const no of ['No', 'Not now', 'Ok but tomorrow', 'What is it?', 'Ok I will think and tell', 'beda', 'Yes I have 3 years', 'Why should I pay', '']) expect([no, saysYes(no)]).toEqual([no, false]);
    for (const wants of ['Registration link?', 'And also registration link', 'Where is link', 'Link', 'K send the link', 'ಲಿಂಕ್ ಕೋಡಿ ಸರ್']) expect([wants, asksForLink(wants)]).toEqual([wants, true]);
    for (const other of ['Link not opening', 'What is this link', 'Don\'t send link', 'The link is fake', 'Send link of interview\nThen I will pay']) expect([other, asksForLink(other)]).toEqual([other, false]);
  });

  it('a yes from before still stands, until they take it back', () => {
    const talk = (...lines: ['person' | 'us', string][]) => agreedBefore(lines.map(([from, text]) => ({ from, text })), (t) => /free/.test(t));
    expect(talk(['us', ask], ['person', 'ok'], ['us', 'Your date of birth?'], ['person', '1 Jan 2000'])).toBe(true);
    expect(talk(['us', ask], ['us', 'It takes two minutes.'], ['person', 'ok'], ['person', '4 years'])).toBe(true);
    expect(talk(['us', 'Which area?'], ['person', 'send me the link'])).toBe(true);
    expect(talk(['us', ask], ['person', 'What is this?'], ['us', 'We find work.'], ['person', 'ok'])).toBe(false);
    expect(talk(['us', ask], ['person', 'ok'], ['us', 'Your date of birth?'], ['person', 'No i cant pay'])).toBe(false);
    expect(talk(['us', ask], ['person', 'ok'], ['us', 'Registering is free.'], ['person', '1 Jan 2000'])).toBe(false);
  });

  it('only a real stop closes a chat', () => {
    for (const kind of ['Thanks', 'Bye', '👍', 'No Sir thanks', 'OK sir', 'Business Helps', 'Okay thank you']) expect([kind, asksToStop(kind)]).toEqual([kind, false]);
    for (const stop of ['Stop', 'Please don\'t message me', 'Not interested', 'do not call me again', 'message madbedi']) expect([stop, asksToStop(stop)]).toEqual([stop, true]);
    for (const end of ['No', 'Bye', 'No i cant pay', 'I got a job', 'This is fraud']) expect([end, leavesItThere(end)]).toEqual([end, true]);
    for (const open of ['Yes', '25k', 'I will pay tomorrow', 'No experience, fresher']) expect([open, leavesItThere(open)]).toEqual([open, false]);
  });

  it('after the team has the chat: a real message is answered, "ok" is not; an angry person is theirs', () => {
    for (const real of ['How much time will you take to confirm?', 'Did you received', 'Hello', 'Can you send it in english']) {
      expect([real, wantsUsAgain(real, 'handed_over', 'says_paid')]).toEqual([real, true]);
      expect([real, wantsUsAgain(real, 'finished')]).toEqual([real, true]);
    }
    expect(wantsUsAgain('Registration link?', 'handed_over', 'unsure')).toBe(true);
    expect(wantsUsAgain('Okay', 'handed_over', 'says_paid')).toBe(false);
    expect(wantsUsAgain('Thank you sir 🙏', 'finished')).toBe(false);
    expect(onlyPolite('ok thank you so much')).toBe(true);
    expect(wantsUsAgain('You are cheats', 'handed_over', 'angry_or_unsafe')).toBe(false);
    expect(wantsUsAgain('K send the link', 'handed_over', 'angry_or_unsafe')).toBe(true);
  });

  it('drafts that went out by mistake', () => {
    expect(asksAboutLink('Did it open properly? I mean, did the link open on your phone?')).toBe(true);
    expect(asksAboutLink('ಸರ್, ಲಿಂಕ್ ಬಂದಿದ್ಯಾ?')).toBe(true);
    expect(asksAboutLink('Shall I send the link?')).toBe(false);
    expect(talksAboutThem('Ravi, they\'ve been quiet for a while, so here\'s where we stand')).toBe(true);
    expect(talksAboutThem('Owners call our people first, they have more trust in them.')).toBe(false);
    expect(saysNothingOpen('no cook job is open with us on the Hebbal side right now')).toBe(true);
    expect(saysNothingOpen('ಇವತ್ತು ಕಂಪ್ಯೂಟರ್ ಕೆಲಸ ಓಪನ್ ಇಲ್ಲ')).toBe(true);
    expect(saysNothingOpen('A cook job is open in Hebbal.')).toBe(false);
  });
});
