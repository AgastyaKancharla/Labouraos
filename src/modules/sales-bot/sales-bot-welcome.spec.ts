import { TRUST, WELCOME, welcomeText, wishLine } from './sales-bot-welcome';

const DISH = { firstName: 'Dish', code: 'JS-00001', work: 'stock supervisor', salaryRupees: 30000, salaryPeriod: 'monthly', area: 'Tumkur', yearsExperience: 2 };

describe('Welcome after the payment', () => {
  it('has five different versions in each language, and each one names the person, the ID and what we look for', () => {
    for (const language of ['en', 'kn', 'hi'] as const) {
      expect(WELCOME[language]).toHaveLength(5);
      const texts = [1, 2, 3, 4, 5].map((v) => welcomeText(DISH, language, v));
      expect(new Set(texts).size).toBe(5);
      for (const text of texts) {
        for (const part of ['Dish', 'JS-00001', 'stock supervisor', '₹30,000', 'Tumkur']) expect(text).toContain(part);
        expect(text).not.toMatch(/guarantee|promise|₹(99|499|400)\b|https?:/i);
        expect(text).toContain('FFK Tower');
      }
      expect(new Set(TRUST[language]).size).toBe(5);
      const paid = welcomeText({ ...DISH, amountRupees: 99, receiptLink: 'https://x.in/r' }, language, 3);
      expect(paid.endsWith('https://x.in/r')).toBe(true);
      expect(paid).toContain('₹99');
      expect(paid.length).toBeLessThan(900);
    }
  });

  it('leaves out what is not known', () => {
    expect(wishLine({ firstName: 'A', code: 'x', work: 'cook' }, 'en')).toBe('cook');
    expect(wishLine({ ...DISH, yearsExperience: 1, salaryPeriod: 'daily', salaryRupees: 800 }, 'en')).toBe('stock supervisor, from ₹800 a day, 1 year of experience, you stay in Tumkur');
  });
});
