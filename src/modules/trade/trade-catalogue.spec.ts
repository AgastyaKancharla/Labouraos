import { readFileSync } from 'fs';
import { join } from 'path';
import { MINIMUM_WAGE_LEVELS } from './minimum-wage';
import { EXISTING_TRADES, NEW_TRADES, PROFESSIONAL_TRADES, TRADE_CATALOGUE, TRADE_CATEGORIES } from './trade-catalogue';
import { tradeNameKey, validatePayTip } from './trade.service';

/** Owner, 20 Dec 2026: the full blue/grey-collar list with fresher and experienced pay for the tip on every form. */
describe('trade catalogue', () => {
  const migration = readFileSync(join(__dirname, '../../../prisma/migrations/20270113000100_trade_pay_tips/migration.sql'), 'utf8');

  it('keeps the 16 trades already on the list, by their exact names', () => {
    expect(EXISTING_TRADES.map((t) => t.name)).toEqual([
      'Housekeeping', 'Cook', 'Kitchen helper', 'Waiter', 'Driver', 'Delivery rider', 'Security guard', 'Electrician',
      'Plumber', 'Carpenter', 'Painter', 'AC technician', 'Helper / loader', 'Warehouse packer', 'Retail staff', 'Caretaker / nanny',
    ]);
  });

  it('every trade has sane figures, a level, a group and passes the same checks as the CEO edit', () => {
    const keys = new Set<string>();
    for (const t of TRADE_CATALOGUE) {
      expect(keys.has(tradeNameKey(t.name))).toBe(false);
      keys.add(tradeNameKey(t.name));
      expect(MINIMUM_WAGE_LEVELS).toContain(t.level);
      expect(TRADE_CATEGORIES).toContain(t.category);
      expect(t.fresher[0]).toBeLessThanOrEqual(t.fresher[1]);
      expect(t.experienced[0]).toBeLessThanOrEqual(t.experienced[1]);
      // Experience never pays less than starting out, and nothing is silly (₹8,000–₹60,000 a month; doctors and IT more).
      expect(t.experienced[0]).toBeGreaterThanOrEqual(t.fresher[0]);
      expect(t.experienced[1]).toBeGreaterThanOrEqual(t.fresher[1]);
      for (const n of [...t.fresher, ...t.experienced]) {
        expect(n).toBeGreaterThanOrEqual(8000);
        expect(n).toBeLessThanOrEqual(t.category === 'Doctors' ? 180000 : t.category === 'IT & computer' ? 90000 : 60000);
      }
      expect(() =>
        validatePayTip({
          name: t.name, salaryMinPaise: 1, salaryMaxPaise: 1, category: t.category, collar: t.collar,
          fresherMinPaise: t.fresher[0] * 100, fresherMaxPaise: t.fresher[1] * 100,
          experiencedMinPaise: t.experienced[0] * 100, experiencedMaxPaise: t.experienced[1] * 100,
          experiencedFromYears: t.experiencedFromYears, alsoCalled: t.alsoCalled, payTip: t.tip,
        }),
      ).not.toThrow();
    }
  });

  it('an "also called" name points at one trade only and is never another trade\'s own name', () => {
    const owner = new Map<string, string>();
    const names = new Set(TRADE_CATALOGUE.map((t) => tradeNameKey(t.name)));
    for (const t of TRADE_CATALOGUE) {
      for (const a of t.alsoCalled) {
        const key = a.toLocaleLowerCase('en-IN');
        expect([key, owner.get(key) ?? t.name]).toEqual([key, t.name]);
        owner.set(key, t.name);
        expect(names.has(key)).toBe(false);
      }
    }
    // The case that started it: typing "cleaner" finds Housekeeping.
    expect(owner.get('cleaner')).toBe('Housekeeping');
  });

  it('the migration fills the 16 old trades and adds every new one, never overwriting what the CEO set', () => {
    for (const t of EXISTING_TRADES) expect(migration).toContain(`WHERE "nameKey" = '${tradeNameKey(t.name).replace(/'/g, "''")}' AND "fresherMinPaise" IS NULL;`);
    // Patient care attendant's experienced top was raised to ₹30,000 on 21 Dec 2026 (migration 20270116000300); this one inserted ₹28,000.
    const topWhenAdded = (t: { name: string; experienced: [number, number] }) => (t.name === 'Patient care attendant' ? 28000 : t.experienced[1]);
    for (const t of NEW_TRADES) expect(migration).toContain(`'${t.name.replace(/'/g, "''")}', '${tradeNameKey(t.name).replace(/'/g, "''")}', ${t.fresher[0] * 100}, ${topWhenAdded(t) * 100}`);
    expect(migration.match(/ON CONFLICT \("nameKey"\) DO NOTHING;/g)).toHaveLength(NEW_TRADES.length);
    expect(migration).not.toMatch(/DROP|DELETE|RENAME/i);
  });

  it('the 26 Dec migration adds every doctor, media, IT, teaching and engineer trade with the figures written here, and only fills rows nobody grouped', () => {
    const sql = readFileSync(join(__dirname, '../../../prisma/migrations/20270124090000_professional_trades/migration.sql'), 'utf8');
    for (const [i, t] of PROFESSIONAL_TRADES.entries()) {
      const [a, b, c, d] = [...t.fresher, ...t.experienced].map((n) => n * 100);
      expect(sql).toContain(`'${t.name}', '${tradeNameKey(t.name)}', ${a}, ${d}, '${t.level}', true, ${160 + i}, NOW(), NOW(), '${t.category}', '${t.collar}', ${a}, ${b}, ${c}, ${d}, ${t.experiencedFromYears}`);
    }
    expect(sql.match(/WHERE "Trade"\."category" IS NULL;/g)).toHaveLength(PROFESSIONAL_TRADES.length);
    expect(sql).not.toMatch(/DROP|DELETE FROM|TRUNCATE/);
  });

  it('validatePayTip refuses half a range, a range upside down, money as text and silly years', () => {
    const base = { name: 'X', salaryMinPaise: 1, salaryMaxPaise: 1 };
    expect(() => validatePayTip({ ...base, fresherMinPaise: 1500000 })).toThrow(/go together/);
    expect(() => validatePayTip({ ...base, fresherMinPaise: 2000000, fresherMaxPaise: 1500000 })).toThrow(/at least/);
    expect(() => validatePayTip({ ...base, experiencedMinPaise: 15000.5, experiencedMaxPaise: 2000000 })).toThrow(/integer/);
    expect(() => validatePayTip({ ...base, experiencedFromYears: 0 })).toThrow(/1 to 10/);
    expect(() => validatePayTip({ ...base, payTip: 'x'.repeat(301) })).toThrow(/too long/);
    expect(validatePayTip({ ...base, alsoCalled: [' Cleaner ', 'cleaner', 'Sweeper'] }).alsoCalled).toEqual(['cleaner', 'sweeper']);
    expect(validatePayTip(base)).toMatchObject({ fresherMinPaise: null, experiencedMaxPaise: null, experiencedFromYears: 2, collar: 'blue', payTip: null });
  });
});
