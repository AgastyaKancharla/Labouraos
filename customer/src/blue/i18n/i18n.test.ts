import { ACCOUNT } from './extra/account';
import { BUSINESS } from './extra/business';
import { DATA } from './extra/data';
import { KIT } from './extra/kit';
import { SEEKER } from './extra/seeker';
import { START } from './extra/start';
import { tIn } from './index';
import { en } from './lines/en';
import { hi } from './lines/hi';
import { kn } from './lines/kn';
import { ml } from './lines/ml';
import { ta } from './lines/ta';
import { te } from './lines/te';

const at = (line: string) => en.lastIndexOf(line);

describe('the words of the blue app', () => {
  it('has every approved line in six languages', () => {
    for (const list of [kn, hi, te, ta, ml]) {
      expect(list).toHaveLength(en.length);
      expect(list.filter((line) => !line)).toEqual([]);
    }
  });

  it('finds a sentence, whatever its capitals', () => {
    expect(tIn('kn', 'Choose your language')).toBe(kn[at('Choose your language')]);
    expect(tIn('hi', 'continue')).toBe(hi[at('Continue')]);
    expect(tIn('en', 'Choose your language')).toBe('Choose your language');
  });

  it('puts other numbers into a line that has numbers', () => {
    const line = kn[at('Code works for 4:32')] ?? '';
    expect(tIn('kn', 'Code works for 3:58')).toBe(line.replace('4:32', '3:58'));
    const fee = hi[at('No suitable offer? ₹499 comes back.')] ?? '';
    expect(tIn('hi', 'No suitable offer? {fee} comes back.', { fee: '₹549' })).toBe(fee.replace('499', '549'));
  });

  it('fills slots, and finds the line of a filled sentence', () => {
    const jobs = ta[at('{n} jobs')] ?? '';
    expect(tIn('ta', '{n} jobs', { n: 7 })).toBe(jobs.replace('{n}', '7'));
    expect(tIn('ta', '7 jobs')).toBe(jobs.replace('{n}', '7'));
    expect(tIn('te', '1 job')).toBe(te[at('1 job')]);
  });

  it('puts a short list together from known words', () => {
    expect(tIn('ml', 'Delivery, 9:00 AM')).toBe(`${ml[at('Delivery')]}, 9:00 AM`);
  });

  it('shows English when there is no line', () => {
    expect(tIn('kn', 'A sentence nobody wrote')).toBe('A sentence nobody wrote');
  });

  it('has five languages and the same slots in every extra line', () => {
    const slots = (s: string) => (s.match(/\{\w+\}|<\/?b>/g) ?? []).sort().join();
    for (const extra of [KIT, DATA, START, SEEKER, BUSINESS, ACCOUNT]) {
      for (const [from, words] of Object.entries(extra)) {
        expect([from, words.length, words.filter((w) => !w.trim())]).toEqual([from, 5, []]);
        expect([from, ...words.map(slots)]).toEqual([from, ...words.map(() => slots(from))]);
      }
    }
  });
});
