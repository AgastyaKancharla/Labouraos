import {
  NO_STATUTORY,
  PROPOSED_DEFAULTS,
  StatutoryConfig,
  StatutoryInput,
  computeStatutory,
  parseStatutoryParams,
  shareOf,
} from './statutory-rules';

const ON: StatutoryConfig = { pf: PROPOSED_DEFAULTS.pf, esi: PROPOSED_DEFAULTS.esi, pt: PROPOSED_DEFAULTS.pt, lwf: PROPOSED_DEFAULTS.lwf };
const rs = (rupees: number) => rupees * 100;

/** A person on a full month: earned = monthly, basic is the payslip's 50%. */
function full(monthlyRupees: number, month = '2027-01', earnedRupees = monthlyRupees): StatutoryInput {
  return { month, monthlyPaise: rs(monthlyRupees), salaryDays: 26, earnedWagesPaise: rs(earnedRupees), basicMonthlyPaise: Math.round(rs(monthlyRupees) / 2) };
}

describe('statutory rules (pure, whole paise)', () => {
  it('deducts nothing when nothing is switched on, whatever the pay', () => {
    const r = computeStatutory(NO_STATUTORY, full(18_000));
    expect(r).toEqual({ pfPaise: 0, esiPaise: 0, professionalTaxPaise: 0, lwfPaise: 0, employerPfPaise: 0, employerEsiPaise: 0, employerLwfPaise: 0, pfWagesPaise: 0, esiWagesPaise: 0 });
  });

  describe('ESI (0.75% employee, 3.25% employer, covered up to the ceiling)', () => {
    const esiOnly: StatutoryConfig = { ...NO_STATUTORY, esi: PROPOSED_DEFAULTS.esi };
    it('at ₹20,999 and ₹21,000 the person is covered; at ₹21,001 not', () => {
      expect(computeStatutory(esiOnly, full(20_999)).esiPaise).toBe(rs(158)); // 157.4925 -> rounded up to a rupee
      expect(computeStatutory(esiOnly, full(21_000)).esiPaise).toBe(rs(158)); // 157.5 -> 158
      expect(computeStatutory(esiOnly, full(21_001)).esiPaise).toBe(0);
      expect(computeStatutory(esiOnly, full(21_001)).employerEsiPaise).toBe(0);
    });
    it('employer share is 3.25% rounded up to a rupee', () => {
      expect(computeStatutory(esiOnly, full(21_000)).employerEsiPaise).toBe(rs(683)); // 682.5 -> 683
    });
    it('is worked out on what was earned, while coverage follows the contract pay', () => {
      const r = computeStatutory(esiOnly, full(21_000, '2027-01', 10_000));
      expect(r.esiWagesPaise).toBe(rs(10_000));
      expect(r.esiPaise).toBe(rs(75));
    });
    it('no employee share when the day pay is at or under the exempt level (employer still pays)', () => {
      const r = computeStatutory(esiOnly, { month: '2027-01', monthlyPaise: rs(4_500), salaryDays: 26, earnedWagesPaise: rs(4_500), basicMonthlyPaise: rs(2_250) });
      expect(r.esiPaise).toBe(0);
      expect(r.employerEsiPaise).toBeGreaterThan(0);
    });
    it('keeps paise when rounding up is off', () => {
      const exact: StatutoryConfig = { ...NO_STATUTORY, esi: { ...PROPOSED_DEFAULTS.esi, roundUpToRupee: false } };
      expect(computeStatutory(exact, full(20_999)).esiPaise).toBe(15749); // 157.4925 -> 157.49
    });
  });

  describe('Karnataka professional tax (₹200 from ₹25,000, ₹300 in February)', () => {
    const ptOnly: StatutoryConfig = { ...NO_STATUTORY, pt: PROPOSED_DEFAULTS.pt };
    it('nothing at ₹24,999, ₹200 at ₹25,000', () => {
      expect(computeStatutory(ptOnly, full(24_999)).professionalTaxPaise).toBe(0);
      expect(computeStatutory(ptOnly, full(25_000)).professionalTaxPaise).toBe(rs(200));
      expect(computeStatutory(ptOnly, full(60_000)).professionalTaxPaise).toBe(rs(200));
    });
    it('February is ₹300', () => {
      expect(computeStatutory(ptOnly, full(25_000, '2027-02')).professionalTaxPaise).toBe(rs(300));
      expect(computeStatutory(ptOnly, full(24_999, '2027-02')).professionalTaxPaise).toBe(0);
    });
    it('follows the pay earned: loss of pay under the slab removes the tax', () => {
      expect(computeStatutory(ptOnly, full(26_000, '2027-01', 24_000)).professionalTaxPaise).toBe(0);
    });
  });

  describe('PF (12% employee; 12% + 0.5% + 0.5% employer; ceiling ₹25,000)', () => {
    const pfOnly: StatutoryConfig = { ...NO_STATUTORY, pf: PROPOSED_DEFAULTS.pf };
    it('on the basic part of the pay (50% of ₹30,000 = ₹15,000)', () => {
      const r = computeStatutory(pfOnly, full(30_000));
      expect(r.pfWagesPaise).toBe(rs(15_000));
      expect(r.pfPaise).toBe(rs(1_800));
      expect(r.employerPfPaise).toBe(rs(1_800) + rs(75) + rs(75));
    });
    it('caps at the ceiling when the basic is above it', () => {
      const r = computeStatutory(pfOnly, full(80_000));
      expect(r.pfWagesPaise).toBe(rs(25_000));
      expect(r.pfPaise).toBe(rs(3_000));
    });
    it('exactly at the ceiling and one rupee over (basis gross)', () => {
      const gross: StatutoryConfig = { ...NO_STATUTORY, pf: { ...PROPOSED_DEFAULTS.pf, wageBasis: 'gross' } };
      expect(computeStatutory(gross, full(25_000)).pfPaise).toBe(rs(3_000));
      expect(computeStatutory(gross, full(25_001)).pfWagesPaise).toBe(rs(25_000));
    });
    it('"none" above the ceiling gives no PF for that person', () => {
      const none: StatutoryConfig = { ...NO_STATUTORY, pf: { ...PROPOSED_DEFAULTS.pf, wageBasis: 'gross', aboveCeiling: 'none' } };
      expect(computeStatutory(none, full(25_001)).pfPaise).toBe(0);
      expect(computeStatutory(none, full(25_000)).pfPaise).toBe(rs(3_000));
    });
    it('a part-month joiner pays on what was earned', () => {
      // ₹30,000 contract, earned ₹10,000: basic share ₹5,000.
      const r = computeStatutory(pfOnly, full(30_000, '2027-01', 10_000));
      expect(r.pfWagesPaise).toBe(rs(5_000));
      expect(r.pfPaise).toBe(rs(600));
    });
  });

  describe('labour welfare fund', () => {
    const lwfOnly: StatutoryConfig = { ...NO_STATUTORY, lwf: { employeePaise: rs(50), employerPaise: rs(100), months: [6, 12] } };
    it('only in its listed months', () => {
      expect(computeStatutory(lwfOnly, full(20_000, '2027-06')).lwfPaise).toBe(rs(50));
      expect(computeStatutory(lwfOnly, full(20_000, '2027-12')).employerLwfPaise).toBe(rs(100));
      expect(computeStatutory(lwfOnly, full(20_000, '2027-01')).lwfPaise).toBe(0);
    });
  });

  it('never takes more than was earned, and nothing from someone who earned nothing', () => {
    const r = computeStatutory(ON, { month: '2027-12', monthlyPaise: rs(21_000), salaryDays: 26, earnedWagesPaise: rs(30), basicMonthlyPaise: rs(10_500) });
    expect(r.pfPaise + r.esiPaise + r.professionalTaxPaise + r.lwfPaise).toBeLessThanOrEqual(rs(30));
    expect(computeStatutory(ON, { ...full(21_000), earnedWagesPaise: 0 }).pfPaise).toBe(0);
  });

  it('all four together on one person (₹20,000, January)', () => {
    const r = computeStatutory(ON, full(20_000));
    expect(r.pfPaise).toBe(rs(1_200));
    expect(r.esiPaise).toBe(rs(150));
    expect(r.professionalTaxPaise).toBe(0);
    expect(r.lwfPaise).toBe(0);
  });

  it('shareOf rounds to the nearest paisa', () => {
    expect(shareOf(10_001, 75)).toBe(75); // 75.0075
    expect(shareOf(0, 75)).toBe(0);
  });

  describe('parseStatutoryParams', () => {
    it('accepts the proposed defaults', () => {
      for (const kind of ['pf', 'esi', 'pt', 'lwf'] as const) {
        expect(parseStatutoryParams(kind, PROPOSED_DEFAULTS[kind])).toEqual(PROPOSED_DEFAULTS[kind]);
      }
    });
    it('refuses floats, strings, unknown keys and bad slabs', () => {
      expect(() => parseStatutoryParams('esi', { ...PROPOSED_DEFAULTS.esi, employeeBp: 0.75 })).toThrow(/employeeBp/);
      expect(() => parseStatutoryParams('esi', { ...PROPOSED_DEFAULTS.esi, wageCeilingPaise: '2100000' })).toThrow(/wageCeilingPaise/);
      expect(() => parseStatutoryParams('esi', { ...PROPOSED_DEFAULTS.esi, extra: 1 })).toThrow(/unknown field/);
      expect(() => parseStatutoryParams('pf', { ...PROPOSED_DEFAULTS.pf, wageBasis: 'net' })).toThrow(/wageBasis/);
      expect(() => parseStatutoryParams('pt', { slabs: [{ fromPaise: 100, paise: 1 }, { fromPaise: 100, paise: 2 }] })).toThrow(/higher/);
      expect(() => parseStatutoryParams('lwf', { employeePaise: 1, employerPaise: 1, months: [13] })).toThrow(/months/);
      expect(() => parseStatutoryParams('lwf', { employeePaise: 1, employerPaise: 1, months: [6, 6] })).toThrow(/repeat/);
      expect(() => parseStatutoryParams('pt', 'x')).toThrow(/object/);
    });
  });
  describe('petrol counted in the wages (owner 11 Dec 2026)', () => {
    it('adds nothing when no extra wages are given, whatever else is passed', () => {
      expect(computeStatutory(ON, { ...full(20_000), extraWagesPaise: 0, extraMonthlyPaise: 0 })).toEqual(computeStatutory(ON, full(20_000)));
    });

    it('PF wages = basic share + extra, then the ceiling', () => {
      const pfOnly: StatutoryConfig = { ...NO_STATUTORY, pf: PROPOSED_DEFAULTS.pf };
      expect(computeStatutory(pfOnly, { ...full(30_000), extraWagesPaise: rs(2_500), extraMonthlyPaise: rs(2_500) }).pfWagesPaise).toBe(rs(15_000 + 2_500));
      // 50% of ₹50,000 is ₹25,000 (the ceiling); petrol on top still capped at the ceiling.
      expect(computeStatutory(pfOnly, { ...full(50_000), extraWagesPaise: rs(2_500), extraMonthlyPaise: rs(2_500) }).pfWagesPaise).toBe(rs(25_000));
    });

    it('ESI cover and wages follow pay plus petrol; professional tax ignores petrol', () => {
      const esiOnly: StatutoryConfig = { ...NO_STATUTORY, esi: PROPOSED_DEFAULTS.esi };
      expect(computeStatutory(esiOnly, { ...full(20_000), extraWagesPaise: rs(2_500), extraMonthlyPaise: rs(2_500) }).esiPaise).toBe(0);
      expect(computeStatutory(esiOnly, { ...full(18_000), extraWagesPaise: rs(2_500), extraMonthlyPaise: rs(2_500) }).esiWagesPaise).toBe(rs(20_500));
      const ptOnly: StatutoryConfig = { ...NO_STATUTORY, pt: PROPOSED_DEFAULTS.pt };
      expect(computeStatutory(ptOnly, { ...full(24_000), extraWagesPaise: rs(2_500), extraMonthlyPaise: rs(2_500) }).professionalTaxPaise).toBe(0);
    });
  });
});
