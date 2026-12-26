import type { LastContact } from '../../../lib/lastContact';
import type { BusinessPayment } from '../../call-agent/CA-Matches/BusinessPayment';
import type { Distance, Fit, MatchGroup } from '../../call-agent/CA-Matches/fitBits';
import type { PayGate } from '../payGate';

/**
 * What the vacancy work card reads (owner, 26 Dec 2026). The server (GET /matches/...) decides every field and which
 * rupee figures a role may see; every new field is optional so an older answer still draws a card.
 */
export interface WorkVacancy {
  id: string;
  code: string;
  trade: string;
  roleTitle: string | null;
  business: { id: string; code: string; name: string };
  area: string | null;
  pincode: string | null;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: string | null;
  shift: string | null;
  shiftStartTime?: string | null;
  shiftEndTime?: string | null;
  openings: number;
  notFieldChecked?: boolean;
  readiness?: { key: string; label: string; next: string };
  status?: string;
  wanted?: number;
  filled?: number;
  left?: number;
  weeklyOff?: string | null;
  workingHours?: string | null;
  extras?: string[];
  genderRequirement?: string | null;
  ageMin?: number | null;
  ageMax?: number | null;
  experienceRequiredYears?: number | null;
  interviewType?: string | null;
  ownerConfirmed?: boolean;
  fieldChecked?: boolean;
  daysOpen?: number;
  businessPayment?: BusinessPayment | null;
  /** The business's last call and chat; older servers leave it out. */
  lastContact?: LastContact | null;
}

export interface WorkTries {
  count: number;
  days: number;
  lastAt: string | null;
  hardToReach: boolean;
}

export interface WorkMark {
  id: string;
  kind: string;
  untilDate: string | null;
  callBackAt: string | null;
  at: string;
  canUndo: boolean;
}

/** The fields a person row adds on the work card; all optional. */
export interface WorkPerson {
  id: string;
  code: string;
  firstName: string;
  age: number | null;
  trade: string | null;
  yearsExperience: number | null;
  area: string | null;
  pincode: string | null;
  minSalaryPaise: number;
  maxSalaryPaise: number;
  salaryPeriod: string | null;
  paid: boolean;
  payGate?: PayGate | null;
  idVerified?: boolean;
  lastContact?: LastContact | null;
  fit: Fit;
  distance?: Distance;
  group?: MatchGroup;
  bookable: boolean;
  languages?: string[];
  shiftPreference?: string | null;
  liveInterviews?: number;
  tries?: WorkTries | null;
  marks?: WorkMark[];
  readiness: { key: string; label: string; next: string };
}

export interface RemovedPerson {
  id: string;
  code: string;
  firstName: string;
  age: number | null;
  trade: string | null;
  area: string | null;
  distance?: Distance;
  mark: { id: string; kind: string; reason: string | null; note: string | null; untilDate: string | null; at: string; by: string | null; canUndo: boolean };
}

export interface WorkCardAnswer {
  vacancy: WorkVacancy;
  total: number;
  people: WorkPerson[];
  removed?: RemovedPerson[];
  nobody?: string[];
}
