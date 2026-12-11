/**
 * Statutory deductions on the salary sheet: PF, ESI, Karnataka professional tax and the
 * labour welfare fund (HR wave 1, `docs/plans/hr-complete-console-plan-2026-12-09.md` 5.5/6.3,
 * `hr-module-plan-2026-12-09.md` 2.8 and 4.7).
 *
 * Pure and deterministic: whole paise in, whole paise out, no clock, no database. Every rate,
 * ceiling and slab is a SETTING (`StatutoryRate`, effective from a month) read by
 * `StatutoryService` and passed in; nothing here is a literal rate used by payroll. The
 * `PROPOSED_DEFAULTS` below are only what the Settings screen offers to pre-fill, from the
 * HR plan's research (not verified, not legal or tax advice): the CA confirms each set before the
 * CEO switches a deduction on (`CompanyStatutory`). Until then every line is zero.
 *
 * Rounding: shares are worked out in basis points (1 bp = 0.01%) and rounded to the nearest paisa;
 * ESI is rounded UP to the next whole rupee when `roundUpToRupee` is set (the way ESIC rounds).
 */

export type StatutoryKind = 'pf' | 'esi' | 'pt' | 'lwf';
export const STATUTORY_KINDS: readonly StatutoryKind[] = ['pf', 'esi', 'pt', 'lwf'];

export function isStatutoryKind(value: unknown): value is StatutoryKind {
  return typeof value === 'string' && (STATUTORY_KINDS as readonly string[]).includes(value);
}

/** Provident fund. Wages are the earned month's pay (after loss of pay), either all of it or the basic part. */
export interface PfParams {
  /** Employee share, basis points of PF wages (12% = 1200). */
  employeeBp: number;
  /** Employer share to the fund and pension together, basis points (12% = 1200). */
  employerBp: number;
  /** Employer's insurance (EDLI) share, basis points (0.5% = 50). */
  edliBp: number;
  /** Employer's administration charge, basis points (0.5% = 50). */
  adminBp: number;
  /** The PF wage ceiling per month, in paise. */
  wageCeilingPaise: number;
  /** 'basic': PF wages are the basic part of the earned pay (the payslip split); 'gross': the whole earned pay. */
  wageBasis: 'basic' | 'gross';
  /** Wages above the ceiling: 'cap' (contribute on the ceiling) or 'none' (no PF for that person). */
  aboveCeiling: 'cap' | 'none';
}

/** State medical insurance. Applies to a person whose monthly pay is up to the ceiling. */
export interface EsiParams {
  employeeBp: number;
  employerBp: number;
  /** Covered when the monthly pay is at or under this many paise (the ceiling itself is covered). */
  wageCeilingPaise: number;
  /** No employee share when the day's pay (monthly ÷ salary days) is at or under this many paise (0 = never exempt). */
  employeeExemptDailyWagePaise: number;
  /** Round each share UP to the next whole rupee. */
  roundUpToRupee: boolean;
}

export interface PtSlab {
  /** The slab starts at this many paise of earned pay for the month (inclusive). */
  fromPaise: number;
  /** The tax for the month in this slab. */
  paise: number;
  /** The tax in February, when it differs (Karnataka: ₹300 on the top slab). */
  februaryPaise?: number;
}

/** Karnataka professional tax: slabs on the earned pay for the month. */
export interface PtParams {
  slabs: PtSlab[];
}

/** Labour welfare fund: a fixed amount in the listed calendar months (1 to 12). */
export interface LwfParams {
  employeePaise: number;
  employerPaise: number;
  months: number[];
}

export interface StatutoryParamsByKind {
  pf: PfParams;
  esi: EsiParams;
  pt: PtParams;
  lwf: LwfParams;
}

/**
 * What the Settings screen may pre-fill. From the HR plan's research, NOT verified and not tax
 * advice: PF 12% each side with a ₹25,000 ceiling (17 Sep 2026), ESI 0.75% / 3.25% up to ₹21,000,
 * Karnataka PT ₹200 from ₹25,000 (₹300 in February), LWF ₹50 / ₹100 (months and frequency to be
 * confirmed by the CA). Nothing applies until the CEO saves a set and switches the deduction on.
 */
export const PROPOSED_DEFAULTS: StatutoryParamsByKind = {
  pf: { employeeBp: 1200, employerBp: 1200, edliBp: 50, adminBp: 50, wageCeilingPaise: 2_500_000, wageBasis: 'basic', aboveCeiling: 'cap' },
  esi: { employeeBp: 75, employerBp: 325, wageCeilingPaise: 2_100_000, employeeExemptDailyWagePaise: 17_600, roundUpToRupee: true },
  pt: { slabs: [{ fromPaise: 2_500_000, paise: 20_000, februaryPaise: 30_000 }] },
  lwf: { employeePaise: 5_000, employerPaise: 10_000, months: [12] },
};

export const STATUTORY_LABELS: Record<StatutoryKind, string> = {
  pf: 'Provident fund (PF)',
  esi: 'ESI',
  pt: 'Professional tax',
  lwf: 'Labour welfare fund (LWF)',
};

// ------------------------------------------------------------ validation

function intIn(value: unknown, name: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be a whole number from ${min} to ${max}`);
  }
  return value;
}

function bool(value: unknown, name: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`${name} must be true or false`);
  return value;
}

function plainObject(value: unknown, name: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${name} must be an object`);
  return value as Record<string, unknown>;
}

function noUnknownKeys(obj: Record<string, unknown>, allowed: readonly string[], name: string): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) throw new Error(`${name} has an unknown field "${key}"`);
  }
}

const MAX_PAISE = 100_000_000; // ₹10,00,000: far above any statutory ceiling or tax amount

/** Reads and checks a set of numbers for a kind. Throws a plain-words Error that names the field. Never keeps unknown keys. */
export function parseStatutoryParams<K extends StatutoryKind>(kind: K, input: unknown): StatutoryParamsByKind[K] {
  const o = plainObject(input, 'params');
  if (kind === 'pf') {
    noUnknownKeys(o, ['employeeBp', 'employerBp', 'edliBp', 'adminBp', 'wageCeilingPaise', 'wageBasis', 'aboveCeiling'], 'PF');
    if (o.wageBasis !== 'basic' && o.wageBasis !== 'gross') throw new Error('wageBasis must be basic or gross');
    if (o.aboveCeiling !== 'cap' && o.aboveCeiling !== 'none') throw new Error('aboveCeiling must be cap or none');
    const pf: PfParams = {
      employeeBp: intIn(o.employeeBp, 'employeeBp', 0, 5000),
      employerBp: intIn(o.employerBp, 'employerBp', 0, 5000),
      edliBp: intIn(o.edliBp, 'edliBp', 0, 1000),
      adminBp: intIn(o.adminBp, 'adminBp', 0, 1000),
      wageCeilingPaise: intIn(o.wageCeilingPaise, 'wageCeilingPaise', 1, MAX_PAISE),
      wageBasis: o.wageBasis,
      aboveCeiling: o.aboveCeiling,
    };
    return pf as StatutoryParamsByKind[K];
  }
  if (kind === 'esi') {
    noUnknownKeys(o, ['employeeBp', 'employerBp', 'wageCeilingPaise', 'employeeExemptDailyWagePaise', 'roundUpToRupee'], 'ESI');
    const esi: EsiParams = {
      employeeBp: intIn(o.employeeBp, 'employeeBp', 0, 2000),
      employerBp: intIn(o.employerBp, 'employerBp', 0, 2000),
      wageCeilingPaise: intIn(o.wageCeilingPaise, 'wageCeilingPaise', 1, MAX_PAISE),
      employeeExemptDailyWagePaise: intIn(o.employeeExemptDailyWagePaise, 'employeeExemptDailyWagePaise', 0, MAX_PAISE),
      roundUpToRupee: bool(o.roundUpToRupee, 'roundUpToRupee'),
    };
    return esi as StatutoryParamsByKind[K];
  }
  if (kind === 'pt') {
    noUnknownKeys(o, ['slabs'], 'Professional tax');
    if (!Array.isArray(o.slabs) || o.slabs.length < 1 || o.slabs.length > 12) throw new Error('slabs must be a list of 1 to 12 slabs');
    const slabs: PtSlab[] = o.slabs.map((raw, i) => {
      const s = plainObject(raw, `slab ${i + 1}`);
      noUnknownKeys(s, ['fromPaise', 'paise', 'februaryPaise'], `slab ${i + 1}`);
      const slab: PtSlab = { fromPaise: intIn(s.fromPaise, `slab ${i + 1} fromPaise`, 0, MAX_PAISE), paise: intIn(s.paise, `slab ${i + 1} paise`, 0, MAX_PAISE) };
      if (s.februaryPaise !== undefined) slab.februaryPaise = intIn(s.februaryPaise, `slab ${i + 1} februaryPaise`, 0, MAX_PAISE);
      return slab;
    });
    for (let i = 1; i < slabs.length; i += 1) {
      if (slabs[i].fromPaise <= slabs[i - 1].fromPaise) throw new Error('slabs must start at higher and higher pay');
    }
    return { slabs } as StatutoryParamsByKind[K];
  }
  noUnknownKeys(o, ['employeePaise', 'employerPaise', 'months'], 'LWF');
  if (!Array.isArray(o.months) || o.months.length < 1 || o.months.length > 12) throw new Error('months must list 1 to 12 calendar months');
  const months = o.months.map((m, i) => intIn(m, `months[${i}]`, 1, 12));
  if (new Set(months).size !== months.length) throw new Error('months must not repeat');
  const lwf: LwfParams = {
    employeePaise: intIn(o.employeePaise, 'employeePaise', 0, MAX_PAISE),
    employerPaise: intIn(o.employerPaise, 'employerPaise', 0, MAX_PAISE),
    months: [...months].sort((a, b) => a - b),
  };
  return lwf as StatutoryParamsByKind[K];
}

// ------------------------------------------------------------ the deductions

/** The rates in force for a month, per kind. A kind that is null (switch off, or no rate set) deducts nothing. */
export interface StatutoryConfig {
  pf: PfParams | null;
  esi: EsiParams | null;
  pt: PtParams | null;
  lwf: LwfParams | null;
}

export const NO_STATUTORY: StatutoryConfig = { pf: null, esi: null, pt: null, lwf: null };

export interface StatutoryInput {
  /** IST month yyyy-mm (February is the PT exception; the LWF months are calendar months). */
  month: string;
  /** The contract monthly pay, paise. */
  monthlyPaise: number;
  /** The fixed divisor of a day's pay (26). */
  salaryDays: number;
  /** The pay earned for the month after loss of pay and shortfall, paise. This is what every deduction is worked out on. */
  earnedWagesPaise: number;
  /** The basic part of the contract monthly pay (the payslip split), paise. */
  basicMonthlyPaise: number;
  /**
   * Petrol allowance counted in PF and ESI wages (owner 11 Dec 2026; the CA confirms, `CompanyStatutory.petrolInPfEsiWages`):
   * what petrol paid this month, and its full monthly amount. Both 0 (the default) when petrol is not counted, which
   * leaves every result exactly as before. Professional tax is never worked out on petrol.
   */
  extraWagesPaise?: number;
  extraMonthlyPaise?: number;
}

export interface StatutoryResult {
  /** Employee deductions. */
  pfPaise: number;
  esiPaise: number;
  professionalTaxPaise: number;
  lwfPaise: number;
  /** Employer contributions: not deducted from the person, kept for the CA's returns and the cost of pay. */
  employerPfPaise: number;
  employerEsiPaise: number;
  employerLwfPaise: number;
  /** The wages each return is worked out on. */
  pfWagesPaise: number;
  esiWagesPaise: number;
}

const ZERO: StatutoryResult = { pfPaise: 0, esiPaise: 0, professionalTaxPaise: 0, lwfPaise: 0, employerPfPaise: 0, employerEsiPaise: 0, employerLwfPaise: 0, pfWagesPaise: 0, esiWagesPaise: 0 };

/** wages × basis points ÷ 10 000, to the nearest paisa (whole numbers only). */
export function shareOf(wagesPaise: number, bp: number): number {
  if (wagesPaise <= 0 || bp <= 0) return 0;
  return Math.round((wagesPaise * bp) / 10_000);
}

function roundUpRupee(paise: number): number {
  return paise <= 0 ? 0 : Math.ceil(paise / 100) * 100;
}

/**
 * Every statutory line for one person and month. Employee deductions together never exceed the
 * earned pay (so net pay is never below ₹0 because of them).
 */
export function computeStatutory(config: StatutoryConfig, input: StatutoryInput): StatutoryResult {
  const wages = Math.max(0, input.earnedWagesPaise);
  const extraWages = Math.max(0, input.extraWagesPaise ?? 0);
  const extraMonthly = Math.max(0, input.extraMonthlyPaise ?? 0);
  if (!config.pf && !config.esi && !config.pt && !config.lwf) return { ...ZERO };
  if (wages + extraWages === 0) return { ...ZERO };
  const out: StatutoryResult = { ...ZERO };
  const monthNumber = Number(input.month.slice(5, 7));

  if (config.pf) {
    const pf = config.pf;
    let pfWages = pf.wageBasis === 'gross' || input.monthlyPaise <= 0 ? wages : Math.round((wages * input.basicMonthlyPaise) / input.monthlyPaise);
    // Petrol (when the CEO has switched it into the wages) is added after the basic share and before the ceiling.
    pfWages += extraWages;
    if (pfWages > pf.wageCeilingPaise) pfWages = pf.aboveCeiling === 'cap' ? pf.wageCeilingPaise : 0;
    if (pfWages > 0) {
      out.pfWagesPaise = pfWages;
      out.pfPaise = shareOf(pfWages, pf.employeeBp);
      out.employerPfPaise = shareOf(pfWages, pf.employerBp) + shareOf(pfWages, pf.edliBp) + shareOf(pfWages, pf.adminBp);
    }
  }

  if (config.esi) {
    const esi = config.esi;
    // Covered by the contract pay (the ceiling itself is covered); the shares come from what was earned.
    // Petrol, when counted, is part of the monthly pay that decides cover and part of the wages the shares come from.
    if (input.monthlyPaise > 0 && input.monthlyPaise + extraMonthly <= esi.wageCeilingPaise) {
      const esiWages = wages + extraWages;
      out.esiWagesPaise = esiWages;
      const dailyWage = Math.floor((input.monthlyPaise + extraMonthly) / Math.max(1, input.salaryDays));
      const exempt = esi.employeeExemptDailyWagePaise > 0 && dailyWage <= esi.employeeExemptDailyWagePaise;
      const employee = exempt ? 0 : shareOf(esiWages, esi.employeeBp);
      const employer = shareOf(esiWages, esi.employerBp);
      out.esiPaise = esi.roundUpToRupee ? roundUpRupee(employee) : employee;
      out.employerEsiPaise = esi.roundUpToRupee ? roundUpRupee(employer) : employer;
    }
  }

  if (config.pt) {
    // The highest slab the earned pay reaches.
    let slab: PtSlab | null = null;
    for (const s of config.pt.slabs) if (wages >= s.fromPaise) slab = s;
    if (slab) out.professionalTaxPaise = monthNumber === 2 && slab.februaryPaise !== undefined ? slab.februaryPaise : slab.paise;
  }

  if (config.lwf && config.lwf.months.includes(monthNumber)) {
    out.lwfPaise = config.lwf.employeePaise;
    out.employerLwfPaise = config.lwf.employerPaise;
  }

  // Never take more than was earned: trim in a fixed order (PF, ESI, professional tax, LWF).
  let room = wages + extraWages;
  for (const key of ['pfPaise', 'esiPaise', 'professionalTaxPaise', 'lwfPaise'] as const) {
    out[key] = Math.min(out[key], room);
    room -= out[key];
  }
  return out;
}
