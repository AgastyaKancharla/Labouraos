/** Home section 5 "Interviews and joinings" (owner, 28 Dec 2026), pure. The first three boxes follow the chosen days; the rest is right now. */
import { HomeFees } from '../vacancies/home-fees';
import { addDays, daysBetween, istDay } from '../vacancies/ist-days';

export interface InterviewIn {
  status: string;
  result: string | null;
  slotStartsAt: Date | null;
}

export interface SelectedIn {
  feePaid: boolean;
  /** The job seeker paid only the first part, so the rest is now due. */
  balanceDue: boolean;
}

export interface JoinIn {
  status: string;
  joiningDate: Date | null;
  joinedDate: Date | null;
  dropoutReportedAt: Date | null;
  /** Left, and no replacement has been settled yet. */
  inSearch: boolean;
}

export interface SeekerVacancyIn {
  code: string;
  title: string;
  businessName: string;
  city: string;
  outside: boolean;
  state: 'ready' | 'not_signed' | 'not_confirmed';
}

export interface PaidSeekerIn {
  id: string;
  code: string;
  name: string;
  trade: string | null;
  area: string;
  paidAt: Date;
  clockStartedAt: Date;
  paidPaise: number;
  vacancies: SeekerVacancyIn[];
  interviews: number;
  steps: { offered: boolean; saidYes: boolean; went: boolean; selected: boolean; joined: boolean };
}

export interface BusinessClockIn {
  name: string;
  endsOn: string;
}

export const PLACEMENT_GONE: readonly string[] = ['cancelled', 'dropped_out', 'replaced', 'rejected'];

export function interviewsTile(interviews: InterviewIn[]) {
  let went = 0;
  let noShow = 0;
  let noResult = 0;
  let movedOrCancelled = 0;
  for (const i of interviews) {
    if (['offered', 'declined', 'no_reply'].includes(i.status)) continue;
    if (i.status === 'rescheduled' || i.status === 'cancelled') movedOrCancelled += 1;
    else if (i.status === 'no_show' || i.result === 'candidate_no_show') noShow += 1;
    else if (i.status === 'completed' || i.result === 'selected' || i.result === 'not_selected') went += 1;
    else noResult += 1;
  }
  return { count: went + noShow + noResult + movedOrCancelled, went, noShow, noResult, movedOrCancelled };
}

export function selectedTile(selected: SelectedIn[], notSelected: number) {
  const feePaid = selected.filter((s) => s.feePaid).length;
  return { count: selected.length, feePaid, feeNotPaid: selected.length - feePaid, balanceDue: selected.filter((s) => s.balanceDue).length, notSelected };
}

export function joinedTile(placements: JoinIn[], range: { from: Date; to: Date }, windowDays: number, now: Date) {
  const inRange = (at: Date | null): at is Date => at !== null && at >= range.from && at < range.to;
  const today = istDay(now);
  const within = (joined: Date, at: Date) => daysBetween(istDay(joined), istDay(at)) <= windowDays;
  return {
    count: placements.filter((p) => inRange(p.joinedDate) && p.status !== 'cancelled').length,
    notJoined: placements.filter((p) => inRange(p.joiningDate) && !p.joinedDate && istDay(p.joiningDate) < today && !PLACEMENT_GONE.includes(p.status)).length,
    leftEarly: placements.filter((p) => inRange(p.dropoutReportedAt) && p.joinedDate && within(p.joinedDate, p.dropoutReportedAt)).length,
    replacing: placements.filter((p) => p.inSearch).length,
    workingInside60: placements.filter((p) => p.joinedDate && p.joinedDate <= now && !PLACEMENT_GONE.includes(p.status) && within(p.joinedDate, now)).length,
  };
}

export type SeekerNext = 'find_business' | 'book' | 'confirm' | 'sign' | 'booked';

export interface SeekerRow {
  id: string;
  code: string;
  name: string;
  trade: string | null;
  area: string;
  paidAt: string;
  clockStartedAt: string;
  day: number;
  daysLeft: number;
  days: number;
  endsOn: string;
  vacancies: { count: number; first: SeekerVacancyIn | null };
  interviews: number;
  next: SeekerNext;
}

/** The vacancy to act on first: one we can send to, else one that only needs the owner's yes. */
const ORDER = { ready: 0, not_confirmed: 1, not_signed: 2 } as const;

export function seekerRow(s: PaidSeekerIn, days: number, now: Date): SeekerRow {
  const start = istDay(s.clockStartedAt);
  const day = Math.max(0, daysBetween(start, istDay(now)));
  const first = [...s.vacancies].sort((a, z) => ORDER[a.state] - ORDER[z.state] || a.code.localeCompare(z.code))[0] ?? null;
  const next: SeekerNext =
    s.interviews > 0 ? 'booked' : !first ? 'find_business' : first.state === 'ready' ? 'book' : first.state === 'not_confirmed' ? 'confirm' : 'sign';
  return {
    id: s.id, code: s.code, name: s.name, trade: s.trade, area: s.area,
    paidAt: s.paidAt.toISOString(), clockStartedAt: s.clockStartedAt.toISOString(),
    day, days, daysLeft: Math.max(0, days - day), endsOn: addDays(start, days),
    vacancies: { count: s.vacancies.length, first }, interviews: s.interviews, next,
  };
}

export type StopKind = 'offered' | 'saidYes' | 'went' | 'selected' | 'joined';

export interface InterviewsInput {
  interviews: InterviewIn[];
  next7Days: number;
  offeredWaiting: number;
  selected: SelectedIn[];
  notSelected: number;
  placements: JoinIn[];
  /** Paid job seekers whose clock is running, selected ones included (they are part of the steps). */
  paidSeekers: PaidSeekerIn[];
  businessClocks: BusinessClockIn[];
  guaranteeDays: number;
  businessDays: number;
  replacementWindowDays: number;
  /** Vacancies still needing people (section 4's count). */
  openVacancies: number;
}

export function homeInterviews(input: InterviewsInput, range: { from: Date; lastDay: Date; to: Date }, fees: HomeFees, now: Date) {
  const today = istDay(now);
  const cohort = input.paidSeekers;
  const rows = cohort
    .filter((s) => !s.steps.selected)
    .map((s) => ({ row: seekerRow(s, input.guaranteeDays, now), paidPaise: s.paidPaise }))
    .sort((a, z) => a.row.endsOn.localeCompare(z.row.endsOn) || a.row.code.localeCompare(z.row.code));
  const seekers = rows.map((r) => r.row);
  const clocks = [...input.businessClocks].sort((a, z) => a.endsOn.localeCompare(z.endsOn) || a.name.localeCompare(z.name));
  const step = (key: keyof PaidSeekerIn['steps']) => cohort.filter((s) => s.steps[key]).length;
  const steps = { paid: cohort.length, offered: step('offered'), saidYes: step('saidYes'), went: step('went'), selected: step('selected'), joined: step('joined') };
  const zero = (['offered', 'saidYes', 'went', 'selected', 'joined'] as const).find((key) => steps[key] === 0) ?? null;
  const noWork = rows.filter((r) => r.row.vacancies.count === 0);
  const noWorkEnds = noWork.map((r) => r.row.endsOn).sort();
  const ends = seekers.map((s) => s.endsOn);

  return {
    from: istDay(range.from),
    to: istDay(range.lastDay),
    at: now.toISOString(),
    fees,
    interviews: { ...interviewsTile(input.interviews), next7Days: input.next7Days, offeredWaiting: input.offeredWaiting },
    selected: selectedTile(input.selected, input.notSelected),
    joined: joinedTile(input.placements, range, input.replacementWindowDays, now),
    waiting: {
      count: seekers.length + clocks.length,
      seekers: { count: seekers.length, days: input.guaranteeDays, firstEndsOn: ends[0] ?? null },
      businesses: { count: clocks.length, days: input.businessDays, firstEndsOn: clocks[0]?.endsOn ?? null, firstName: clocks[0]?.name ?? null },
      refundsDueToday: ends.filter((d) => d <= today).length + clocks.filter((c) => c.endsOn <= today).length,
    },
    steps,
    replacementWindowDays: input.replacementWindowDays,
    openVacancies: input.openVacancies,
    stop: cohort.length && zero ? {
      kind: zero as StopKind,
      noVacancyWork: noWork.length,
      refundPaise: noWork.reduce((total, r) => total + r.paidPaise, 0),
      refundFrom: noWorkEnds[0] ?? null,
      refundTo: noWorkEnds[noWorkEnds.length - 1] ?? null,
    } : null,
    seekers,
    footer: {
      count: seekers.length,
      paidPaise: rows.reduce((total, r) => total + r.paidPaise, 0),
      endsFrom: ends[0] ?? null,
      endsTo: ends[ends.length - 1] ?? null,
      withVacancy: seekers.length - noWork.length,
      withNone: noWork.length,
      interviews: seekers.reduce((total, s) => total + s.interviews, 0),
    },
  };
}

export type HomeInterviews = ReturnType<typeof homeInterviews>;
