import { DueCalendar } from '../hr/staff-checklist';
import { SettlementInput, completedYears, computeSettlement, daysBetween, finalPayDueOn, gratuityPaise, isOverdue, noticeShortfallDays } from './settlement-rules';

/** The pure settlement maths (HR wave 4): fixed dates, no clock, whole paise. */
const CAL: DueCalendar = { weeklyOffDays: [0], holidays: new Set<string>() };

function input(over: Partial<SettlementInput> = {}): SettlementInput {
  return {
    lastWorkingDay: '2026-12-15',
    joinedDay: '2026-03-01',
    monthlyPaise: 2_600_000, // 26,000 rupees
    salaryDays: 26,
    finalMonth: { month: '2026-12', onSheet: false, earnedPaise: 1_500_000, paidDays: 15, pfPaise: 0, esiPaise: 0, professionalTaxPaise: 0, lwfPaise: 0 },
    notice: { outcome: 'served', shortfallDays: 0 },
    leave: { enabled: false, daysLeftHalves: 0 },
    gratuityQualifyingYears: 5,
    manual: { incentivePaise: 0, bonusPaise: 0, expenseClaimsPaise: 0, advanceRecoveryPaise: 0, otherRecoveries: [] },
    ...over,
  };
}
const line = (r: ReturnType<typeof computeSettlement>, key: string) => r.lines.find((l) => l.key === key);

describe('computeSettlement', () => {
  it('pays only the days worked when nothing else applies (leave lapses, under 5 years, notice served)', () => {
    const r = computeSettlement(input());
    expect(line(r, 'salary_days')?.paise).toBe(1_500_000);
    expect(line(r, 'leave_pay')).toMatchObject({ paise: 0, detail: 'Not paid: leave lapses every month' });
    expect(line(r, 'gratuity')).toMatchObject({ paise: 0, detail: '0 of 5 years needed' });
    expect(line(r, 'notice_recovery')).toBeUndefined();
    expect(r).toMatchObject({ earningsPaise: 1_500_000, deductionsPaise: 0, netPaise: 1_500_000, salaryMonth: '2026-12' });
  });

  it('recovers notice pay only when the exit says pay in lieu: gross / 30 x days not served', () => {
    const r = computeSettlement(input({ notice: { outcome: 'pay_in_lieu', shortfallDays: 12 } }));
    // 2,600,000 / 30 x 12 = 1,040,000
    expect(line(r, 'notice_recovery')).toMatchObject({ kind: 'recovery', paise: 1_040_000 });
    expect(r.netPaise).toBe(1_500_000 - 1_040_000);
    // Served or shortened by the company: nothing is recovered even with days short.
    for (const outcome of ['served', 'shortened'] as const) {
      expect(line(computeSettlement(input({ notice: { outcome, shortfallDays: 12 } })), 'notice_recovery')).toBeUndefined();
    }
  });

  it('rounds notice pay to the nearest paisa', () => {
    const r = computeSettlement(input({ monthlyPaise: 2_500_001, notice: { outcome: 'pay_in_lieu', shortfallDays: 7 } }));
    expect(line(r, 'notice_recovery')?.paise).toBe(Math.round((2_500_001 * 7) / 30));
  });

  it('pays gratuity as basic x 15 / 26 x completed years, only from the qualifying years', () => {
    // Basic is half of 26,000 = 13,000; x 15 / 26 = 7,500 a year.
    const five = computeSettlement(input({ joinedDay: '2021-01-01', lastWorkingDay: '2025-12-31', finalMonth: { ...input().finalMonth, month: '2025-12' } }));
    expect(five.completedYears).toBe(5);
    expect(line(five, 'gratuity')?.paise).toBe(5 * 750_000);
    const four = computeSettlement(input({ joinedDay: '2021-01-02', lastWorkingDay: '2025-12-31' }));
    expect(four.completedYears).toBe(4);
    expect(line(four, 'gratuity')?.paise).toBe(0);
    // The qualifying years are a setting.
    const one = computeSettlement(input({ joinedDay: '2025-01-01', lastWorkingDay: '2025-12-31', gratuityQualifyingYears: 1 }));
    expect(line(one, 'gratuity')?.paise).toBe(750_000);
  });

  it('pays unused leave only when the policy is switched on', () => {
    // 3.5 days left: 7 halves x 2,600,000 / 52 = 350,000
    const on = computeSettlement(input({ leave: { enabled: true, daysLeftHalves: 7 } }));
    expect(line(on, 'leave_pay')?.paise).toBe(350_000);
    const off = computeSettlement(input({ leave: { enabled: false, daysLeftHalves: 7 } }));
    expect(line(off, 'leave_pay')?.paise).toBe(0);
  });

  it('adds what Finance enters and takes off advances and other recoveries, each with its own line', () => {
    const r = computeSettlement(input({ manual: { incentivePaise: 100_000, bonusPaise: 200_000, expenseClaimsPaise: 50_000, advanceRecoveryPaise: 300_000, otherRecoveries: [{ label: 'Lost ID card', paise: 20_000 }] } }));
    expect(r.earningsPaise).toBe(1_500_000 + 100_000 + 200_000 + 50_000);
    expect(r.deductionsPaise).toBe(320_000);
    expect(r.netPaise).toBe(1_500_000 + 350_000 - 320_000);
    expect(line(r, 'other_recovery_1')).toMatchObject({ label: 'Lost ID card', kind: 'recovery' });
  });

  it('takes statutory lines only from what payroll applied, and not at all when the sheet already has the month', () => {
    const fm = { ...input().finalMonth, pfPaise: 100_000, professionalTaxPaise: 20_000 };
    const withStatutory = computeSettlement(input({ finalMonth: fm }));
    expect(line(withStatutory, 'pf')).toMatchObject({ kind: 'deduction', paise: 100_000 });
    expect(line(withStatutory, 'professional_tax')?.paise).toBe(20_000);
    expect(line(withStatutory, 'esi')).toBeUndefined();
    expect(withStatutory.netPaise).toBe(1_500_000 - 120_000);
    // No switch on: payroll gives zeros, so there are no statutory lines.
    expect(computeSettlement(input()).lines.some((l) => l.kind === 'deduction')).toBe(false);
    // The month is already on a salary sheet: not paid again, no statutory lines, no salary month carried.
    const onSheet = computeSettlement(input({ finalMonth: { ...fm, onSheet: true } }));
    expect(line(onSheet, 'salary_days')).toMatchObject({ paise: 0, detail: 'Already on the 2026-12 salary sheet' });
    expect(onSheet.lines.some((l) => l.kind === 'deduction')).toBe(false);
    expect(onSheet.salaryMonth).toBeNull();
  });

  it('a net below zero means the person owes the company (nothing is paid out)', () => {
    const r = computeSettlement(input({ notice: { outcome: 'pay_in_lieu', shortfallDays: 30 } }));
    expect(r.netPaise).toBe(1_500_000 - 2_600_000);
    expect(r.netPaise).toBeLessThan(0);
  });

  it('refuses fractions, negatives and too many recoveries', () => {
    expect(() => computeSettlement(input({ monthlyPaise: 1.5 }))).toThrow(/whole number of paise/);
    expect(() => computeSettlement(input({ manual: { incentivePaise: -1, bonusPaise: 0, expenseClaimsPaise: 0, advanceRecoveryPaise: 0, otherRecoveries: [] } }))).toThrow();
    const many = Array.from({ length: 6 }, (_, i) => ({ label: `r${i}`, paise: 1 }));
    expect(() => computeSettlement(input({ manual: { incentivePaise: 0, bonusPaise: 0, expenseClaimsPaise: 0, advanceRecoveryPaise: 0, otherRecoveries: many } }))).toThrow(/At most/);
  });

  it('every line is a whole number of paise', () => {
    const r = computeSettlement(input({ monthlyPaise: 2_333_333, leave: { enabled: true, daysLeftHalves: 5 }, notice: { outcome: 'pay_in_lieu', shortfallDays: 11 }, joinedDay: '2019-01-01' }));
    for (const l of r.lines) expect(Number.isSafeInteger(l.paise) && l.paise >= 0).toBe(true);
    expect(Number.isSafeInteger(r.netPaise)).toBe(true);
  });
});

describe('service years, notice and the due date', () => {
  it('counts completed years with the last working day as a day of service', () => {
    expect(completedYears('2021-01-01', '2025-12-31')).toBe(5);
    expect(completedYears('2021-01-02', '2025-12-31')).toBe(4);
    expect(completedYears('2026-03-01', '2026-12-15')).toBe(0);
    expect(completedYears('2020-02-29', '2026-02-27')).toBe(5);
  });

  it('notice not served is the notice owed less the days between resigning and the last day', () => {
    expect(noticeShortfallDays(30, '2026-12-01', '2026-12-18')).toBe(13);
    expect(noticeShortfallDays(30, '2026-12-01', '2026-12-31')).toBe(0);
    expect(noticeShortfallDays(30, null, '2026-12-18')).toBe(0);
    expect(noticeShortfallDays(30, '2026-12-01', '2027-02-01')).toBe(0);
    expect(daysBetween('2026-12-01', '2026-12-31')).toBe(30);
  });

  it('final wages are due 2 working days after the last working day: Sundays and holidays do not count', () => {
    // 2026-12-15 is a Tuesday.
    expect(new Date('2026-12-15T00:00:00Z').getUTCDay()).toBe(2);
    expect(finalPayDueOn('2026-12-15', CAL)).toBe('2026-12-17');
    // Friday 18th: Saturday counts, Sunday does not -> Saturday 19th, Monday 21st.
    expect(finalPayDueOn('2026-12-18', CAL)).toBe('2026-12-21');
    // A Saturday last day: Monday and Tuesday.
    expect(finalPayDueOn('2026-12-19', CAL)).toBe('2026-12-22');
    // A holiday on the Wednesday pushes it a day.
    expect(finalPayDueOn('2026-12-15', { weeklyOffDays: [0], holidays: new Set(['2026-12-16']) })).toBe('2026-12-18');
  });

  it('is overdue only after the due date, by the IST day given', () => {
    expect(isOverdue('2026-12-17', '2026-12-17')).toBe(false);
    expect(isOverdue('2026-12-17', '2026-12-18')).toBe(true);
  });

  it('gratuity is zero below the qualifying years and for a qualifying setting under 1', () => {
    expect(gratuityPaise(2_600_000, 4, 5)).toBe(0);
    expect(gratuityPaise(2_600_000, 6, 5)).toBe(6 * 750_000);
    expect(gratuityPaise(2_600_000, 6, 0)).toBe(0);
  });
  it('adds a petrol line for the last month (never in notice pay or gratuity) only when petrol is paid and the month is not on a sheet', () => {
    const fm = { month: '2026-12', onSheet: false, earnedPaise: 1_500_000, petrolPaise: 125_000, paidDays: 15, pfPaise: 0, esiPaise: 0, professionalTaxPaise: 0, lwfPaise: 0 };
    const r = computeSettlement(input({ finalMonth: fm, notice: { outcome: 'pay_in_lieu', shortfallDays: 12 } }));
    expect(line(r, 'petrol')).toMatchObject({ kind: 'earning', label: 'Petrol allowance (last month)', paise: 125_000 });
    expect(r.earningsPaise).toBe(1_500_000 + 125_000);
    // Notice pay is worked out on the monthly pay only.
    expect(line(r, 'notice_recovery')?.paise).toBe(1_040_000);
    // Already on that month's sheet: the sheet pays petrol, not the settlement.
    expect(line(computeSettlement(input({ finalMonth: { ...fm, onSheet: true } })), 'petrol')).toBeUndefined();
    // No petrol (0 or not given): no line and the other lines are as before.
    expect(line(computeSettlement(input({ finalMonth: { ...fm, petrolPaise: 0 } })), 'petrol')).toBeUndefined();
    expect(computeSettlement(input({ finalMonth: { ...fm, petrolPaise: undefined } }))).toEqual(computeSettlement(input()));
  });
});
