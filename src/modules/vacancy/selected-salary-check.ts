import { MinimumWagePolicy, wageCheck } from '../trade/minimum-wage';

/**
 * The salary the owner gives at "Selected" (21 Dec 2026, business scenario test: any salary was accepted and the
 * percentage fee followed it). Two checks, neither changes how the fee is worked out:
 * - below the legal minimum for the vacancy's trade and the business's zone: the same rule as the vacancy form
 *   (`wageCheck`; below the minimum only warns and the owner ticks that he was told, 1 Dec): refused without the tick;
 * - below the lowest salary the vacancy offered (a daily wage times the policy's days a month): recorded as the owner
 *   gave it, with a review flag for the business's agent and Team Lead (no written rule blocks it).
 * The selected salary is always a monthly figure (the fee is a percentage of the first month's salary).
 */
export interface SelectedSalaryCheck {
  selectedSalaryPaise: number;
  legalMinimumPaise: number;
  belowLegalMinimum: boolean;
  /** The vacancy's lowest offered salary as a month (null when the vacancy has none). */
  offeredFromPaise: number | null;
  belowOffer: boolean;
}

export const SELECTED_BELOW_MINIMUM_CODE = 'MINIMUM_WAGE_TICK_REQUIRED';
export const SELECTED_SALARY_BELOW_OFFER_FLAG = 'selected_salary_below_offer';

/** The vacancy's lowest offered salary as a monthly figure, or null. */
export function offeredFromMonthlyPaise(
  vacancy: { salaryMinPaise: number | null; salaryPeriod: string | null },
  salaryDaysPerMonth: number,
): number | null {
  if (!vacancy.salaryMinPaise || vacancy.salaryMinPaise <= 0) return null;
  return vacancy.salaryPeriod === 'daily' ? vacancy.salaryMinPaise * salaryDaysPerMonth : vacancy.salaryMinPaise;
}

export function selectedSalaryCheck(
  policy: MinimumWagePolicy & { salaryDaysPerMonth: number },
  input: {
    selectedSalaryPaise: number;
    zone: number | null | undefined;
    level: string | null | undefined;
    vacancy: { salaryMinPaise: number | null; salaryPeriod: string | null };
  },
): SelectedSalaryCheck {
  const wage = wageCheck(policy, input.zone, input.level, input.selectedSalaryPaise, 'monthly');
  const offeredFromPaise = offeredFromMonthlyPaise(input.vacancy, policy.salaryDaysPerMonth);
  return {
    selectedSalaryPaise: input.selectedSalaryPaise,
    legalMinimumPaise: wage.legalMinimumPaise,
    belowLegalMinimum: wage.below,
    offeredFromPaise,
    belowOffer: offeredFromPaise !== null && input.selectedSalaryPaise < offeredFromPaise,
  };
}
