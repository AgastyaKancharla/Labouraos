import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ATTENDANCE_ROLES } from '../attendance/attendance.constants';
import { OPEN_STATUSES as OPEN_COMPLAINT_STATUSES } from '../complaints/complaint-rules';
import { pendingConfirmedPay } from '../hr-hiring/confirmed-pay';
import { canSeeDisciplineCase } from '../hr-cases/hr-discipline.service';
import { canSeeGrievance } from '../hr-cases/grievance-routing';
import { loadLine } from '../hr-cases/reporting-line';
import { HrHiringService } from '../hr-hiring/hr-hiring.service';
import { INSURANCE_RENEWAL_REMINDER_DAYS, daysUntil } from '../hr-insurance/insurance-rules';
import { HrPoliciesService } from '../hr-letters/hr-policies.service';
import { HrReportsService } from '../hr-reports/hr-reports.service';
import { istMonth } from '../hr-reports/hr-reports.calc';
import { HrTrainingService } from '../hr-training/hr-training.service';
import { WEEK1_QUIZ_GAP_WORKING_DAYS, trainingEndsOn } from '../hr-training/week1';
import { PricingService } from '../pricing/pricing.service';
import { loadDueCalendar } from './due-calendar';
import { HrChecklistService } from './hr-checklist.service';
import {
  ESI_WARN_DAYS,
  HrToday,
  JOINING_DUE_DAYS,
  JOINING_SOON_DAYS,
  PAPER_EXPIRY_WARN_DAYS,
  PROBATION_WARN_DAYS,
  TodayPerson,
  TodayRow,
  addDays,
  countRow,
  dayText,
  daysLeft,
  earliest,
  funnel,
  isJoiningSoon,
  isNotSignedInYet,
  isWorking,
  leaveWaitingBefore,
  orderRows,
  peopleRow,
  pickTone,
  seatsOpen,
  withOpenExit,
} from './hr-today.rules';
import { CHECKLIST_ROLES } from './joining-checklist';
import { addWorkingDays, istDate } from './staff-checklist';

interface StaffRow {
  id: string;
  code: string;
  name: string;
  role: string;
  status: string;
  joinedOn: Date | null;
  isOwnerAccount: boolean;
}

/**
 * HR Today (package P0-A): everything the HR landing page needs in one read-only call, `GET /hr/today`.
 * Staff records only. No amount, phone, PAN, address, email or free text is ever in the answer, and the CEO's own
 * record is never part of it. The clock comes in as `now`. It throws on a failing query on purpose: the web page
 * falls back to `GET /hr/overview`, which this service does not touch.
 */
@Injectable()
export class HrTodayService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly checklists: HrChecklistService,
    private readonly training: HrTrainingService,
    private readonly policies: HrPoliciesService,
    private readonly hiring: HrHiringService,
    private readonly reports: HrReportsService,
  ) {}

  /**
   * `viewer` is who asked: discipline cases and grievances follow the same visibility rules as the HR case screens
   * (a case about an HR person is the CEO's alone; nobody sees one about himself), applied before any count or name.
   */
  async today(now: Date, viewer: { id: string; role: string }): Promise<HrToday> {
    const today = istDate(now);
    const todayText = today.toISOString().slice(0, 10);
    const month = istMonth(now);

    const staff: StaffRow[] = await this.prisma.staff.findMany({
      where: { role: { not: 'ceo' } },
      select: { id: true, code: true, name: true, role: true, status: true, joinedOn: true, isOwnerAccount: true },
    });
    const byId = new Map(staff.map((s) => [s.id, s]));
    const live = staff.filter((s) => s.status !== 'deactivated');
    const liveIds = live.map((s) => s.id);

    const person = (s: { id: string; code: string; name: string; role: string }, dueOn: Date | null): TodayPerson => ({
      id: s.id,
      code: s.code,
      name: s.name,
      role: s.role,
      dueOn: dayText(dueOn),
      daysLeft: daysLeft(dueOn, today),
    });
    const stepPerson = (s: { id: string; code: string; name: string; role: string }, step: { dueOn: string | null; daysLeft: number | null }): TodayPerson => ({
      id: s.id,
      code: s.code,
      name: s.name,
      role: s.role,
      dueOn: step.dueOn,
      daysLeft: step.daysLeft,
    });
    const startsAfterToday = (joinedOn: string | null) => joinedOn !== null && joinedOn > todayText;

    const [profiles, docs, joinerRequests, onboarding, exits, certs, cal, confirmedPay, policyRows, templateRows, discipline, grievanceRows, reportingLine, complaintsOpen, leaveWaiting, trainingSummary, insurancePolicies, insuranceMembers, funnelCounts, openings, movement, absenteeism, openExits] = await Promise.all([
      this.prisma.staffProfile.findMany({ where: { staffId: { in: liveIds } }, select: { staffId: true, probationEndsOn: true, confirmedOn: true, dlExpiry: true } }),
      this.prisma.staffDocument.findMany({
        where: { staffId: { in: liveIds }, expiresOn: { not: null, lte: addDays(today, PAPER_EXPIRY_WARN_DAYS) }, status: { in: ['received', 'verified'] } },
        select: { staffId: true, expiresOn: true },
      }),
      this.prisma.hrJoinerRequest.findMany({
        where: { status: { in: ['requested', 'approved'] }, joinedOn: { gte: today, lte: addDays(today, JOINING_SOON_DAYS) } },
        select: { id: true, name: true, role: true, joinedOn: true },
      }),
      this.checklists.openSteps('onboarding', now),
      this.checklists.openSteps('exit', now),
      this.prisma.hrCertification.findMany({ where: { status: 'open' }, select: { staffId: true, trainingStartsOn: true, trainingDays: true } }),
      loadDueCalendar(this.prisma, this.pricing, now),
      pendingConfirmedPay(this.prisma, now),
      this.prisma.hrPolicy.findMany({ select: { key: true, status: true } }),
      this.prisma.hrLetterTemplate.findMany({ select: { key: true, status: true } }),
      this.prisma.staffDisciplinaryCase.findMany({ where: { status: 'show_cause', replyDueAt: { lt: now } }, select: { staffId: true, replyDueAt: true } }),
      this.prisma.staffGrievance.findMany({ where: { status: { in: ['open', 'in_progress'] } }, select: { aboutStaffId: true, ownerStaffId: true, dueAt: true } }),
      loadLine(this.prisma),
      this.prisma.complaint.count({ where: { routedTo: 'hr', status: { in: [...OPEN_COMPLAINT_STATUSES] } } }),
      this.prisma.leaveRequest.count({ where: { status: 'pending', createdAt: { lt: leaveWaitingBefore(now) }, staff: { isOwnerAccount: false, role: { in: [...ATTENDANCE_ROLES] } } } }),
      this.training.summary(now),
      this.prisma.groupInsurancePolicy.findMany({ where: { status: 'active' }, select: { renewsOn: true } }),
      // Same rule as the onboarding step: enrolled only counts with a nominee saved.
      this.prisma.staffInsuranceMember.findMany({ where: { coveredTo: null, nomineeNameEnc: { not: null }, policy: { status: 'active' } }, select: { staffId: true, coveredFrom: true } }),
      this.hiring.pipelineCounts(),
      this.prisma.hrOpening.findMany({ where: { status: 'approved' }, select: { id: true, headcount: true } }),
      this.reports.movement(month),
      this.reports.absenteeism(month),
      this.prisma.staffExit.findMany({ where: { status: { not: 'closed' } }, select: { staffId: true } }),
    ]);

    const profileBy = new Map(profiles.map((p) => [p.staffId, p]));
    const rows: (TodayRow | null)[] = [];

    // 1. Joining today or this week: saved joiners with no login yet, and staff records dated in the next days.
    const joining: TodayPerson[] = [
      ...joinerRequests.map((r): TodayPerson => ({ id: r.id, code: '', name: r.name, role: r.role, dueOn: dayText(r.joinedOn), daysLeft: daysLeft(r.joinedOn, today) })),
      ...live.filter((s) => isJoiningSoon(s, today) && s.joinedOn !== null && s.joinedOn.getTime() <= addDays(today, JOINING_SOON_DAYS).getTime()).map((s) => person(s, s.joinedOn)),
    ];
    rows.push(peopleRow('joining_soon', pickTone(joining.map((p) => p.daysLeft), 'info', JOINING_DUE_DAYS), joining));

    // 2. Login made, joining day came, never signed in.
    const notSignedIn = live.filter((s) => isNotSignedInYet(s, today)).map((s) => person(s, s.joinedOn));
    rows.push(peopleRow('not_signed_in', pickTone(notSignedIn.map((p) => p.daysLeft), 'due'), notSignedIn));

    // 3. Week-1: test due (training over) and still in training.
    const inTraining: TodayPerson[] = [];
    const testDue: TodayPerson[] = [];
    for (const c of certs) {
      const s = byId.get(c.staffId);
      if (!s || s.status === 'deactivated') continue;
      const endsOn = trainingEndsOn(c.trainingStartsOn, c.trainingDays, cal);
      if (today.getTime() <= endsOn.getTime()) inTraining.push(person(s, endsOn));
      else testDue.push(person(s, addWorkingDays(endsOn, WEEK1_QUIZ_GAP_WORKING_DAYS, cal)));
    }
    rows.push(peopleRow('week1_test_due', pickTone(testDue.map((p) => p.daysLeft), 'due'), testDue));
    rows.push(peopleRow('week1_training', 'info', inTraining));

    // 4 and 5. From the onboarding board (people who join in the future are left out).
    const esi: TodayPerson[] = [];
    const papers: TodayPerson[] = [];
    for (const r of onboarding) {
      if (startsAfterToday(r.joinedOn)) continue;
      const esiStep = r.steps.find((s) => s.key === 'esi_enrolment');
      if (esiStep && esiStep.daysLeft !== null && esiStep.daysLeft <= ESI_WARN_DAYS) esi.push(stepPerson(r, esiStep));
      if (r.steps.some((s) => s.key === 'joining_file_complete')) papers.push(person(r, null));
    }
    rows.push(peopleRow('esi_due', pickTone(esi.map((p) => p.daysLeft), 'due'), esi));
    rows.push(peopleRow('papers_missing', 'due', papers));

    // 6. A paper (or the driving licence) that runs out within 30 days, or already has.
    const expiryBy = new Map<string, Date[]>();
    for (const d of docs) if (d.expiresOn) expiryBy.set(d.staffId, [...(expiryBy.get(d.staffId) ?? []), d.expiresOn]);
    const warnBy = addDays(today, PAPER_EXPIRY_WARN_DAYS).getTime();
    const expiring: TodayPerson[] = [];
    for (const s of live) {
      const soonest = earliest([...(expiryBy.get(s.id) ?? []), profileBy.get(s.id)?.dlExpiry ?? null]);
      if (soonest && soonest.getTime() <= warnBy) expiring.push(person(s, soonest));
    }
    rows.push(peopleRow('paper_expiring', pickTone(expiring.map((p) => p.daysLeft), 'due'), expiring));

    // 7. Probation ends within 7 days or has ended and nobody confirmed it.
    const probation: TodayPerson[] = [];
    let onProbation = 0;
    for (const s of live) {
      const p = profileBy.get(s.id);
      if (!p?.probationEndsOn || p.confirmedOn) continue;
      if (!isJoiningSoon(s, today) && p.probationEndsOn.getTime() >= today.getTime()) onProbation += 1;
      if (p.probationEndsOn.getTime() <= addDays(today, PROBATION_WARN_DAYS).getTime()) probation.push(person(s, p.probationEndsOn));
    }
    rows.push(peopleRow('probation_ending', pickTone(probation.map((p) => p.daysLeft), 'due'), probation));

    // 8. Confirmed pay waiting for the CEO: names only (the joiner request's amounts are never read out of here).
    const waitingForCeo: TodayPerson[] = [];
    for (const r of confirmedPay.rows) {
      const s = r.staffId ? byId.get(r.staffId) : undefined;
      if (s) waitingForCeo.push(person(s, null));
    }
    rows.push(peopleRow('confirmed_pay_waiting', 'info', waitingForCeo));

    // 9. Policies still to sign (approved wording only; people who join in the future are left out).
    const signers = live.filter((s) => (CHECKLIST_ROLES as readonly string[]).includes(s.role) && !isJoiningSoon(s, today));
    const signOff = signers.length ? await this.policies.signOffSummary(signers.map((s) => s.id)) : new Map<string, { required: number; signed: number }>();
    const unsigned = signers.filter((s) => {
      const row = signOff.get(s.id);
      return row ? row.required - row.signed > 0 : false;
    });
    rows.push(peopleRow('policies_unsigned', 'due', unsigned.map((s) => person(s, null))));

    // 10. Letter and policy wording that has no approved version yet. count = letter templates, detail = policies
    // (the page's contract). A row with no letter drafts is not shown, as for every row with a zero count.
    const withoutApproved = (list: { key: string; status: string }[]) => {
      const keys = new Set(list.map((r) => r.key));
      const approved = new Set(list.filter((r) => r.status === 'approved').map((r) => r.key));
      return [...keys].filter((k) => !approved.has(k)).length;
    };
    const letterDrafts = withoutApproved(templateRows);
    const policyDrafts = withoutApproved(policyRows);
    rows.push(countRow('wording_drafts', 'info', letterDrafts, policyDrafts));

    // 11. Exits: final pay and exit letters.
    const finalPay: TodayPerson[] = [];
    const exitLetters: TodayPerson[] = [];
    for (const r of withOpenExit(exits, new Set(openExits.map((e) => e.staffId)))) {
      const pay = r.steps.find((s) => s.key === 'final_pay_done');
      if (pay) finalPay.push(stepPerson(r, pay));
      const letters = r.steps.find((s) => s.key === 'exit_letters_issued');
      if (letters) exitLetters.push(stepPerson(r, letters));
    }
    rows.push(peopleRow('final_pay_due', pickTone(finalPay.map((p) => p.daysLeft), 'due'), finalPay));
    rows.push(peopleRow('exit_letters_due', pickTone(exitLetters.map((p) => p.daysLeft), 'due'), exitLetters));

    // 12. Discipline: the reply to a show-cause notice is overdue. Dates only, never the category or the summary.
    const overdue: TodayPerson[] = [];
    for (const d of discipline) {
      const s = byId.get(d.staffId);
      if (s && canSeeDisciplineCase(viewer, s)) overdue.push(person(s, istDate(d.replyDueAt)));
    }
    rows.push(peopleRow('discipline_overdue', 'late', overdue));

    // 13 to 16: counts only (no names: a grievance or a complaint may name the person who raised it).
    const lineById = new Map(reportingLine.map((l) => [l.id, l]));
    const grievances = grievanceRows.filter((g) => canSeeGrievance(viewer, g.aboutStaffId ? (lineById.get(g.aboutStaffId) ?? null) : null, reportingLine, g.ownerStaffId));
    const grievancesPastDue = grievances.filter((g) => g.dueAt.getTime() < now.getTime()).length;
    rows.push(countRow('grievances_open', grievancesPastDue > 0 ? 'late' : 'due', grievances.length, grievancesPastDue));
    rows.push(countRow('complaints_open', 'due', complaintsOpen));
    rows.push(countRow('leave_waiting', 'info', leaveWaiting));
    rows.push(countRow('training_overdue', 'late', trainingSummary.overdue));

    // 17. Insurance: renewal (only while an active policy exists) and people not enrolled.
    if (insurancePolicies.length > 0) {
      const renewalDays = insurancePolicies.map((p) => daysUntil(p.renewsOn, today));
      const soonest = Math.min(...renewalDays);
      rows.push(countRow('insurance_renewal', soonest < 0 ? 'late' : 'info', renewalDays.filter((d) => d <= INSURANCE_RENEWAL_REMINDER_DAYS).length, soonest));
      // Enrolled = a cover with a nominee that starts on the joining day or earlier (as in the onboarding checklist).
      const coveredFrom = new Map(insuranceMembers.map((m) => [m.staffId, m.coveredFrom]));
      const enrolled = (s: StaffRow) => {
        const from = coveredFrom.get(s.id);
        return from !== undefined && (!s.joinedOn || from.getTime() <= s.joinedOn.getTime());
      };
      const notEnrolled = live.filter((s) => (CHECKLIST_ROLES as readonly string[]).includes(s.role) && !isJoiningSoon(s, today) && !enrolled(s));
      rows.push(peopleRow('insurance_not_enrolled', 'info', notEnrolled.map((s) => person(s, null))));
    }

    // People strip and the role table. Left this month is the same figure as the month block.
    const thisMonth = movement.months.find((m) => m.month === month);
    const roleCounts = new Map<string, { working: number; notSignedInYet: number }>();
    let working = 0;
    let joiningSoon = 0;
    let notSignedInYet = 0;
    for (const s of live) {
      const entry = roleCounts.get(s.role) ?? { working: 0, notSignedInYet: 0 };
      if (isWorking(s, today)) {
        working += 1;
        entry.working += 1;
      } else if (isNotSignedInYet(s, today)) {
        notSignedInYet += 1;
        entry.notSignedInYet += 1;
      } else if (isJoiningSoon(s, today)) joiningSoon += 1;
      roleCounts.set(s.role, entry);
    }

    // Today's attendance: counts only, owner accounts and roles without attendance left out; null before the first sign-in.
    const expected = staff.filter((s) => isWorking(s, today) && !s.isOwnerAccount && (ATTENDANCE_ROLES as readonly string[]).includes(s.role));
    const dayRows = expected.length ? await this.prisma.attendanceDay.findMany({ where: { date: today, staffId: { in: expected.map((s) => s.id) } }, select: { loginAt: true, dayType: true } }) : [];
    const signedIn = dayRows.filter((d) => d.loginAt !== null).length;
    const onLeave = dayRows.filter((d) => d.loginAt === null && d.dayType === 'leave').length;
    const off = dayRows.filter((d) => d.loginAt === null && d.dayType === 'off').length;
    const attendance = signedIn > 0 ? { signedIn, onLeave, notIn: Math.max(expected.length - signedIn - onLeave - off, 0), off } : null;

    // Hiring: the funnel and the seats still open on approved openings.
    const joinedRows = openings.length ? await this.prisma.hrCandidate.groupBy({ by: ['openingId'], where: { openingId: { in: openings.map((o) => o.id) }, stage: 'joined' }, _count: { _all: true } }) : [];
    const joinedByOpening = new Map(joinedRows.flatMap((j) => (j.openingId ? [[j.openingId, j._count._all] as const] : [])));

    return {
      asOf: todayText,
      rows: orderRows(rows),
      people: { working, joiningSoon, notSignedInYet, onProbation, leftThisMonth: thisMonth?.leavers ?? 0 },
      byRole: [...roleCounts.entries()]
        .filter(([, v]) => v.working > 0 || v.notSignedInYet > 0)
        .map(([role, v]) => ({ role, working: v.working, notSignedInYet: v.notSignedInYet }))
        .sort((a, b) => a.role.localeCompare(b.role)),
      attendance,
      hiring: { ...seatsOpen(openings, joinedByOpening), byStage: funnel(funnelCounts) },
      month: { month, joined: thisMonth?.joiners ?? 0, left: thisMonth?.leavers ?? 0, attritionPercent: thisMonth?.attritionPercent ?? null, absenteeismPercent: absenteeism.total.absenteeismPercent },
    };
  }
}
