import type { AttendanceSegment, PricingPolicy } from '@prisma/client';
import type { PrismaService } from '../../../common/prisma/prisma.service';
import type { AttendanceService } from '../../attendance/attendance.service';
import type { WorkingDaysService } from '../../attendance/working-days.service';
import { ATTENDANCE_ROLES } from '../../attendance/attendance.constants';
import { SHORT_BREAKS_PER_DAY } from '../../attendance/attendance-reports.service';
import { productionTargetSeconds } from '../../attendance/day-rules';
import { minutesOfDay, shiftEndOn, shiftStartOnDate, staffShift } from '../../attendance/staff-shift';
import { NOT_OWNER_ACCOUNT } from '../../staff/owner-account';
import { istDayKey } from '../ist-day';
import { dayFigures } from './staff-day.rules';

/** The most days one answer covers (the newest of the range), as the attendance timeline does. */
export const STAFF_DAY_MAX_DAYS = 31;
const DAY_MS = 24 * 3600 * 1000;

/** One row per person per day, newest day first. Reads only: an open day is added up here and never saved. */
export async function staffDayRows(
  prisma: PrismaService,
  attendance: AttendanceService,
  workingDays: WorkingDaysService,
  policy: PricingPolicy,
  range: { fromDay: string; lastDay: string },
  now: Date,
) {
  const today = istDayKey(now);
  const last = range.lastDay < today ? range.lastDay : today;
  const days: Date[] = [];
  for (let at = Date.parse(`${last}T00:00:00.000Z`); at >= Date.parse(`${range.fromDay}T00:00:00.000Z`) && days.length < STAFF_DAY_MAX_DAYS; at -= DAY_MS) days.push(new Date(at));
  if (!days.length) return { days: [], rows: [] };

  const [people, records] = await Promise.all([
    prisma.staff.findMany({
      where: { role: { in: ATTENDANCE_ROLES }, ...NOT_OWNER_ACCOUNT },
      orderBy: [{ name: 'asc' }, { code: 'asc' }],
      select: { id: true, code: true, name: true, status: true, shiftStart: true, shiftEnd: true, createdAt: true, joinedOn: true },
    }),
    prisma.attendanceDay.findMany({ where: { date: { gte: days[days.length - 1], lte: days[0] } }, include: { segments: { orderBy: [{ startedAt: 'asc' }, { createdAt: 'asc' }] } } }),
  ]);
  const byKey = new Map(records.map((r) => [`${r.staffId}|${r.date.toISOString().slice(0, 10)}`, r]));
  // The attendance service's own adding-up of a day's statuses (private there; a read, nothing is written).
  const addUp = (segments: AttendanceSegment[], end: Date, startsAt: Date | null) => attendance['totals'](segments, end, startsAt);

  const rows = [];
  for (const date of days) {
    const ymd = date.toISOString().slice(0, 10);
    const working = !(await workingDays.isNonWorking(date));
    for (const person of people) {
      const record = byKey.get(`${person.id}|${ymd}`);
      // Not signed in is listed only for someone who should have been at work that day.
      const expected = working && person.status === 'active' && istDayKey(person.createdAt) <= ymd && (!person.joinedOn || person.joinedOn.toISOString().slice(0, 10) <= ymd);
      if (!record?.loginAt && !expected) continue;
      const shift = staffShift(policy, person);
      let startsAt = shiftStartOnDate(date, shift.start) as Date;
      let endsAt = shiftEndOn(new Date(startsAt.getTime()), shift);
      const halfLeave = Boolean(record?.leaveHalf && record.leaveKind);
      if (halfLeave) {
        const middle = new Date(startsAt.getTime() + Math.floor((minutesOfDay(shift.end) - minutesOfDay(shift.start)) / 2) * 60_000);
        if (record?.leaveHalf === 'first') startsAt = middle;
        else endsAt = middle;
      }
      const onLeave = !record?.loginAt && record?.dayType === 'leave';
      const loginAt = record?.loginAt ?? null;
      const logoutAt = record?.logoutAt ?? null;
      const segments = record?.segments ?? [];
      const totals =
        record && loginAt
          ? logoutAt
            ? { productionSeconds: record.productionSeconds, breakSeconds: record.breakSeconds, idleSeconds: record.idleSeconds, startOfDaySeconds: record.startOfDaySeconds }
            : addUp(segments, now, startsAt)
          : { productionSeconds: 0, breakSeconds: 0, idleSeconds: 0, startOfDaySeconds: 0 };
      const figures = dayFigures({
        now,
        loginAt,
        logoutAt,
        shiftStartsAt: startsAt,
        shiftEndsAt: endsAt,
        // A day off worked, or a day of leave, has no hours to be short of.
        targetSeconds: working && !onLeave ? productionTargetSeconds(policy, halfLeave) : 0,
        shortBreakMinutes: policy.shortBreakMinutes,
        lunchMinutes: policy.lunchMinutes,
        shortBreaks: SHORT_BREAKS_PER_DAY,
        totals,
        segments,
      });
      const open = [...segments].reverse().find((s) => !s.endedAt);
      rows.push({
        staffId: person.id,
        code: person.code,
        name: person.name,
        ymd,
        off: person.status === 'deactivated',
        now: onLeave ? 'on_leave' : !loginAt ? 'not_signed_in' : logoutAt ? 'signed_out' : (open?.status ?? 'signed_out'),
        shift: { start: shift.start, end: shift.end },
        loginAt: loginAt?.toISOString() ?? null,
        lateMinutes: record?.lateMinutes ?? 0,
        logoutAt: logoutAt?.toISOString() ?? null,
        ...figures,
        segments: segments.map((s) => ({
          // A system problem nobody approved yet does not count as production, but is still shown.
          status: s.status,
          startedAt: s.startedAt.toISOString(),
          endedAt: s.endedAt?.toISOString() ?? null,
        })),
      });
    }
  }
  return { days: days.map((d) => d.toISOString().slice(0, 10)), rows };
}
