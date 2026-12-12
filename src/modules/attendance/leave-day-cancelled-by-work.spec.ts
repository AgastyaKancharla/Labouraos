import { HttpException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { PricingService } from '../pricing/pricing.service';
import { ReviewFlagService } from '../review-flag/review-flag.service';
import { NotificationSourcesService } from '../notification/notification-sources.service';
import { NotificationService } from '../notification/notification.service';
import { AttendanceClock } from './attendance-clock';
import { AttendanceService } from './attendance.service';
import { LeaveService } from './leave.service';
import { WorkingDaysService } from './working-days.service';

/**
 * 3 Dec test round (Agastya: "take a corporate approach"): starting work on a day of
 * approved leave cancels that day of the leave — after a warning the person confirms —
 * and the day goes back to the balance. Never attendance and paid leave on one day.
 *
 * In-memory Prisma (no database): December 2026, Sundays off. Now is Tue 8 Dec 2026,
 * 10:00 IST. 1 casual + 1 emergency leave earned on the 1st of each month.
 */

type Row = Record<string, unknown> & { id: string };

function same(value: unknown, wanted: unknown): boolean {
  if (value instanceof Date && wanted instanceof Date) return value.getTime() === wanted.getTime();
  return value === wanted;
}

function compare(value: unknown, bound: unknown): number {
  const a = value instanceof Date ? value.getTime() : (value as number);
  const b = bound instanceof Date ? bound.getTime() : (bound as number);
  return a - b;
}

function fieldMatches(value: unknown, filter: unknown): boolean {
  if (filter === undefined) return true;
  if (filter === null || typeof filter !== 'object' || filter instanceof Date) return same(value, filter);
  const f = filter as Record<string, unknown>;
  if ('in' in f && !(f.in as unknown[]).some((v) => same(value, v))) return false;
  if ('not' in f && fieldMatches(value, f.not)) return false;
  if ('gt' in f && (value === null || value === undefined || compare(value, f.gt) <= 0)) return false;
  if ('gte' in f && (value === null || value === undefined || compare(value, f.gte) < 0)) return false;
  if ('lt' in f && (value === null || value === undefined || compare(value, f.lt) >= 0)) return false;
  if ('lte' in f && (value === null || value === undefined || compare(value, f.lte) > 0)) return false;
  return true;
}

function matches(row: Record<string, unknown>, where?: Record<string, unknown>): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, filter]) => {
    if (key === 'OR') return (filter as Record<string, unknown>[]).some((part) => matches(row, part));
    if (key === 'AND') return ([] as Record<string, unknown>[]).concat(filter as Record<string, unknown>[]).every((part) => matches(row, part));
    if (key === 'staffId_date') {
      const { staffId, date } = filter as { staffId: string; date: Date };
      return row.staffId === staffId && same(row.date, date);
    }
    return fieldMatches(row[key], filter);
  });
}

function pick(row: Row | undefined, select?: Record<string, unknown>) {
  if (!row) return null;
  if (!select) return { ...row };
  return Object.fromEntries(Object.keys(select).filter((key) => select[key]).map((key) => [key, row[key]]));
}

let ids = 0;

function table(defaults: (data: Record<string, unknown>) => Record<string, unknown> = () => ({})) {
  const rows: Row[] = [];
  const delegate = {
    rows,
    findUnique: async (args: { where: Record<string, unknown>; select?: Record<string, unknown> }) => pick(rows.find((r) => matches(r, args.where)), args.select),
    findFirst: async (args: { where?: Record<string, unknown>; select?: Record<string, unknown> } = {}) => pick(rows.find((r) => matches(r, args.where)), args.select),
    findUniqueOrThrow: async (args: { where: Record<string, unknown> }) => {
      const row = rows.find((r) => matches(r, args.where));
      if (!row) throw new Error('not found');
      return { ...row };
    },
    findMany: async (args: { where?: Record<string, unknown>; select?: Record<string, unknown>; orderBy?: Record<string, 'asc' | 'desc'> } = {}) => {
      const found = rows.filter((r) => matches(r, args.where));
      const order = args.orderBy && !Array.isArray(args.orderBy) ? Object.entries(args.orderBy)[0] : null;
      if (order) found.sort((a, b) => compare(a[order[0]], b[order[0]]) * (order[1] === 'desc' ? -1 : 1));
      return found.map((r) => pick(r, args.select));
    },
    create: async (args: { data: Record<string, unknown> }) => {
      const data = { ...args.data };
      delete data.segments;
      const row = { id: `row-${(ids += 1)}`, ...defaults(data), ...data } as Row;
      rows.push(row);
      return { ...row };
    },
    createMany: async (args: { data: Record<string, unknown>[] }) => {
      for (const data of args.data) rows.push({ id: `row-${(ids += 1)}`, ...defaults(data), ...data } as Row);
      return { count: args.data.length };
    },
    update: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      const row = rows.find((r) => matches(r, args.where));
      if (!row) throw new Error('not found');
      const data = { ...args.data };
      delete data.segments;
      Object.assign(row, data);
      return { ...row };
    },
    updateMany: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      const found = rows.filter((r) => matches(r, args.where));
      for (const row of found) Object.assign(row, args.data);
      return { count: found.length };
    },
  };
  return delegate;
}

const DAY_DEFAULTS = (): Record<string, unknown> => ({
  dayType: 'open',
  loginAt: null,
  logoutAt: null,
  closedReason: null,
  leaveKind: null,
  leaveUnpaid: false,
  leaveHalf: null,
  leavePartUnpaid: false,
  leaveRequestId: null,
  otherLeaveRequestId: null,
  otherLeaveUnpaid: false,
  lateMinutes: 0,
  loginLat: null,
  loginLng: null,
});

function fakePrisma() {
  const prisma = {
    staff: table(),
    staffSession: table(),
    attendanceDay: table(DAY_DEFAULTS),
    leaveRequest: table(() => ({ paidDays: 0, unpaidDays: 0, half: null, approvedFromDate: null, approvedToDate: null, approvedDays: null })),
    leaveAccrual: table(),
    staffProfile: table(),
    holiday: table(),
    $executeRaw: async () => 0,
    $transaction: async <T>(work: (tx: unknown) => Promise<T>) => work(prisma),
  };
  return prisma;
}

const d = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
const NOW = new Date('2026-12-08T04:30:00.000Z'); // Tue 8 Dec 2026, 10:00 IST
const POLICY = {
  casualLeavePerMonth: 1,
  emergencyLeavePerMonth: 1,
  goLiveDate: null,
  shiftStart: '09:30',
  shiftEnd: '18:30',
  lateGraceMinutes: 10,
  weeklyOffDays: [0],
};

function setup() {
  const prisma = fakePrisma();
  const pricing = { current: async () => POLICY } as unknown as PricingService;
  const clock = { now: () => new Date(NOW.getTime()) } as unknown as AttendanceClock;
  const workingDays = {
    calendar: async (from: Date, to: Date) => {
      const workingDates: Date[] = [];
      for (let at = from.getTime(); at <= to.getTime(); at += 86_400_000) if (new Date(at).getUTCDay() !== 0) workingDates.push(new Date(at));
      return { workingDates, weeklyOffs: [], holidays: [] };
    },
    isNonWorking: async (date: Date) => date.getUTCDay() === 0,
  } as unknown as WorkingDaysService;
  const leave = new LeaveService(prisma as unknown as PrismaService, pricing, clock, workingDays);
  const audit = { log: jest.fn(async () => undefined), prepare: jest.fn(async () => ({ code: 'AUD-1', device: { deviceId: null, deviceName: null, network: null } })) };
  const opened: Array<{ recipientStaffId: string; kind: string; title: string }> = [];
  const notifications = { open: jest.fn(async (draft: { recipientStaffId: string; kind: string; title: string }) => opened.push(draft)) };
  const directory = {
    get: (id: string | null | undefined) => {
      const row = prisma.staff.rows.find((r) => r.id === id);
      return row ? { id: row.id, name: row.name, code: row.code, role: row.role, status: row.status } : null;
    },
  };
  const bells = {
    directory: async () => directory,
    drafts: (people: Array<{ id: string; status: string } | null>, base: Record<string, unknown>) =>
      people.filter((p): p is { id: string; status: string } => Boolean(p && p.status === 'active')).map((p) => ({ ...base, recipientStaffId: p.id })),
  };
  const attendance = new AttendanceService(
    prisma as unknown as PrismaService,
    pricing,
    {} as ReviewFlagService,
    clock,
    workingDays,
    bells as unknown as NotificationSourcesService,
    undefined,
    audit as unknown as AuditService,
    notifications as unknown as NotificationService,
    leave,
  );
  // The today view is covered elsewhere; here it only needs to come back.
  jest.spyOn(attendance, 'today').mockImplementation(async () => ({ ok: true }) as never);
  return { prisma, leave, attendance, audit, opened };
}

async function staffMember(prisma: ReturnType<typeof fakePrisma>, joinedOn: string, role = 'call_agent', name = 'Agent One') {
  return prisma.staff.create({
    data: { code: `CA-${(ids += 1)}`, name, role, status: 'active', isOwnerAccount: false, joinedOn: d(joinedOn), createdAt: d(joinedOn), shiftStart: null, shiftEnd: null, reportsToId: null, teamLeadId: null },
  });
}

/** An approved leave request, written onto the attendance record like an approval does. */
async function approvedLeave(
  s: ReturnType<typeof setup>,
  staffId: string,
  approverId: string,
  from: string,
  to: string,
  extra: Record<string, unknown> = {},
) {
  const request = await s.prisma.leaveRequest.create({
    data: {
      staffId,
      kind: 'casual',
      fromDate: d(from),
      toDate: d(to),
      days: 0,
      reason: 'Family function',
      status: 'approved',
      routedToRole: 'team_lead',
      routedToStaffId: approverId,
      routeReason: 'team_lead',
      decidedAt: new Date('2026-12-02T05:00:00.000Z'),
      decidedByStaffId: approverId,
      decidedByRole: 'team_lead',
      decisionReason: null,
      createdAt: new Date('2026-12-01T05:00:00.000Z'),
      ...extra,
    },
  });
  const totals = await s.leave.applyApproval(request as never);
  await s.prisma.leaveRequest.update({ where: { id: request.id }, data: totals });
  return s.prisma.leaveRequest.findUniqueOrThrow({ where: { id: request.id } });
}

function codeOf(error: unknown): string | null {
  if (!(error instanceof HttpException)) return null;
  return ((error.getResponse() as { code?: string }).code ?? null) as string | null;
}

describe('Starting work on a day of approved leave (3 Dec test round)', () => {
  it('refuses to start the day without the confirmation, and changes nothing', async () => {
    const s = setup();
    const lead = await staffMember(s.prisma, '2026-01-05', 'team_lead', 'Lead One');
    const agent = await staffMember(s.prisma, '2026-09-10');
    await approvedLeave(s, agent.id, lead.id, '2026-12-08', '2026-12-08');
    const before = { ...s.prisma.attendanceDay.rows.find((r) => r.staffId === agent.id) };

    const refused = await s.attendance.login(agent.id, {}).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(HttpException);
    expect((refused as HttpException).getStatus()).toBe(409);
    expect(codeOf(refused)).toBe('ON_APPROVED_LEAVE');
    expect((refused as HttpException).message).toContain("today's leave is cancelled");
    // A truthy value that is not `true` is no confirmation.
    expect(codeOf(await s.attendance.login(agent.id, { cancelTodaysLeave: 'yes' as unknown as boolean }).catch((e: unknown) => e))).toBe('ON_APPROVED_LEAVE');

    expect(s.prisma.attendanceDay.rows.find((r) => r.staffId === agent.id)).toEqual(before);
    expect(s.audit.log).not.toHaveBeenCalled();
    // Signing in does not open the day either: the screen asks first.
    expect(await s.attendance.openAtSignIn(agent.id)).toBe(false);
    expect(s.prisma.attendanceDay.rows.find((r) => r.staffId === agent.id)).toMatchObject({ dayType: 'leave', loginAt: null });
  });

  it('on confirm, a one-day leave is cancelled, the day goes back to the balance and the day starts', async () => {
    const s = setup();
    const lead = await staffMember(s.prisma, '2026-01-05', 'team_lead', 'Lead One');
    const agent = await staffMember(s.prisma, '2026-09-10'); // earns Oct, Nov, Dec: 3 casual
    const request = await approvedLeave(s, agent.id, lead.id, '2026-12-08', '2026-12-08');
    expect(request).toMatchObject({ paidDays: 1, unpaidDays: 0 });
    expect((await s.leave.balance(agent.id)).casual).toMatchObject({ earned: 3, taken: 1, left: 2 });

    await s.attendance.login(agent.id, { cancelTodaysLeave: true });

    expect(await s.prisma.leaveRequest.findUniqueOrThrow({ where: { id: request.id } })).toMatchObject({ status: 'cancelled', paidDays: 0, unpaidDays: 0 });
    const day = s.prisma.attendanceDay.rows.find((r) => r.staffId === agent.id)!;
    // A normal working day from here: 10:00 against a 09:30 shift is 30 minutes late.
    expect(day).toMatchObject({ dayType: 'open', leaveKind: null, leaveRequestId: null, lateMinutes: 30 });
    expect(day.loginAt).toEqual(NOW);
    expect((await s.leave.balance(agent.id)).casual).toMatchObject({ earned: 3, taken: 0, left: 3 });
    expect(s.audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'leave.day_cancelled_by_work',
        actorId: agent.id,
        entityType: 'leave_request',
        after: expect.objectContaining({ cancelledDate: '2026-12-08', requests: [expect.objectContaining({ id: request.id, outcome: 'cancelled' })] }),
      }),
      expect.anything(),
      expect.objectContaining({ code: 'AUD-1' }),
    );
    // Whoever approved it is told.
    expect(s.opened).toEqual([expect.objectContaining({ recipientStaffId: lead.id, kind: 'leave_day_cancelled' })]);
  });

  it('on confirm, a 3-day leave keeps its other days (split in two) and only today goes back to the balance', async () => {
    const s = setup();
    const lead = await staffMember(s.prisma, '2026-01-05', 'team_lead', 'Lead One');
    const agent = await staffMember(s.prisma, '2026-09-10');
    // Mon 7 – Wed 9 Dec: 3 days, all paid (3 earned).
    const request = await approvedLeave(s, agent.id, lead.id, '2026-12-07', '2026-12-09');
    expect(request).toMatchObject({ paidDays: 3, unpaidDays: 0 });
    expect((await s.leave.balance(agent.id)).casual).toMatchObject({ taken: 3, left: 0 });

    await s.attendance.login(agent.id, { cancelTodaysLeave: true });

    const first = await s.prisma.leaveRequest.findUniqueOrThrow({ where: { id: request.id } });
    expect(first).toMatchObject({ status: 'approved', fromDate: d('2026-12-07'), toDate: d('2026-12-07'), days: 1, paidDays: 1, unpaidDays: 0 });
    const rest = s.prisma.leaveRequest.rows.find((r) => r.id !== request.id)!;
    expect(rest).toMatchObject({
      status: 'approved',
      staffId: agent.id,
      kind: 'casual',
      fromDate: d('2026-12-09'),
      toDate: d('2026-12-09'),
      days: 1,
      paidDays: 1,
      unpaidDays: 0,
      decidedByStaffId: lead.id,
    });
    const days = s.prisma.attendanceDay.rows.filter((r) => r.staffId === agent.id);
    expect(days.find((r) => same(r.date, d('2026-12-07')))).toMatchObject({ dayType: 'leave', leaveRequestId: request.id });
    expect(days.find((r) => same(r.date, d('2026-12-09')))).toMatchObject({ dayType: 'leave', leaveRequestId: rest.id });
    expect(days.find((r) => same(r.date, d('2026-12-08')))).toMatchObject({ dayType: 'open', leaveKind: null, leaveRequestId: null });
    expect((await s.leave.balance(agent.id)).casual).toMatchObject({ taken: 2, paidTaken: 2, left: 1 });
    expect(s.audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'leave.day_cancelled_by_work', after: expect.objectContaining({ requests: [expect.objectContaining({ outcome: 'split', splitRequestId: rest.id })] }) }),
      expect.anything(),
      expect.anything(),
    );
  });

  it('a leave that ends today is shortened, not split', async () => {
    const s = setup();
    const lead = await staffMember(s.prisma, '2026-01-05', 'team_lead', 'Lead One');
    const agent = await staffMember(s.prisma, '2026-09-10');
    // Sat 5 – Tue 8 Dec (Sunday off): 3 leave days.
    const request = await approvedLeave(s, agent.id, lead.id, '2026-12-05', '2026-12-08');
    expect(request).toMatchObject({ paidDays: 3 });
    await s.attendance.login(agent.id, { cancelTodaysLeave: true });
    expect(await s.prisma.leaveRequest.findUniqueOrThrow({ where: { id: request.id } })).toMatchObject({ fromDate: d('2026-12-05'), toDate: d('2026-12-07'), days: 2, paidDays: 2 });
    expect(s.prisma.leaveRequest.rows).toHaveLength(1);
  });

  it('the day given back pays leave later in the month that was unpaid', async () => {
    const s = setup();
    const lead = await staffMember(s.prisma, '2026-01-05', 'team_lead', 'Lead One');
    const agent = await staffMember(s.prisma, '2026-11-10'); // earns only December: 1 casual
    const today = await approvedLeave(s, agent.id, lead.id, '2026-12-08', '2026-12-08');
    const later = await approvedLeave(s, agent.id, lead.id, '2026-12-10', '2026-12-10');
    expect(today).toMatchObject({ paidDays: 1, unpaidDays: 0 });
    expect(later).toMatchObject({ paidDays: 0, unpaidDays: 1 });

    await s.attendance.login(agent.id, { cancelTodaysLeave: true });

    expect(await s.prisma.leaveRequest.findUniqueOrThrow({ where: { id: today.id } })).toMatchObject({ status: 'cancelled', paidDays: 0 });
    expect(await s.prisma.leaveRequest.findUniqueOrThrow({ where: { id: later.id } })).toMatchObject({ paidDays: 1, unpaidDays: 0 });
    expect(s.prisma.attendanceDay.rows.find((r) => same(r.date, d('2026-12-10')))).toMatchObject({ leaveUnpaid: false });
    expect((await s.leave.balance(agent.id)).casual).toMatchObject({ taken: 1, paidTaken: 1, unpaidTaken: 0, left: 0 });
  });

  it('the audit row is part of the cancellation: if it cannot be written the error is not swallowed and the day does not start (Codex on #264)', async () => {
    const s = setup();
    const lead = await staffMember(s.prisma, '2026-01-05', 'team_lead', 'Lead One');
    const agent = await staffMember(s.prisma, '2026-09-10');
    await approvedLeave(s, agent.id, lead.id, '2026-12-08', '2026-12-08');
    const cancel = jest.spyOn(s.leave, 'cancelDayForWork');
    // The audit row is written inside the leave lock's transaction (rolled back with it on a real
    // database); here the check is that its failure is not swallowed and stops the start of the day.
    s.audit.log.mockRejectedValueOnce(new Error('audit down'));
    await expect(s.attendance.login(agent.id, { cancelTodaysLeave: true })).rejects.toThrow('audit down');
    expect(cancel).toHaveBeenCalledWith(agent.id, d('2026-12-08'), expect.any(Function));
    expect(s.prisma.attendanceDay.rows.find((r) => r.staffId === agent.id)!.loginAt).toBeNull();
    expect(s.opened).toEqual([]);
  });

  it('not on leave: the day starts as before, no confirmation needed, nothing cancelled', async () => {
    const s = setup();
    const lead = await staffMember(s.prisma, '2026-01-05', 'team_lead', 'Lead One');
    const agent = await staffMember(s.prisma, '2026-09-10');
    const other = await approvedLeave(s, agent.id, lead.id, '2026-12-10', '2026-12-10');
    const cancel = jest.spyOn(s.leave, 'cancelDayForWork');

    await s.attendance.login(agent.id, {});

    expect(cancel).not.toHaveBeenCalled();
    expect(await s.leave.cancelDayForWork(agent.id, d('2026-12-08'))).toBeNull();
    expect(s.prisma.attendanceDay.rows.find((r) => same(r.date, d('2026-12-08')))).toMatchObject({ dayType: 'open', loginAt: NOW });
    expect(await s.prisma.leaveRequest.findUniqueOrThrow({ where: { id: other.id } })).toMatchObject({ status: 'approved', paidDays: 1 });
    expect(s.audit.log).not.toHaveBeenCalled();
    expect(s.opened).toEqual([]);
  });

  it('a half day of leave is kept: the day starts without the confirmation', async () => {
    const s = setup();
    const lead = await staffMember(s.prisma, '2026-01-05', 'team_lead', 'Lead One');
    const agent = await staffMember(s.prisma, '2026-09-10');
    const half = await approvedLeave(s, agent.id, lead.id, '2026-12-08', '2026-12-08', { half: 'first' });
    expect(await s.leave.fullLeaveDayOn(agent.id, d('2026-12-08'))).toBeNull();

    await s.attendance.login(agent.id, {});

    expect(s.prisma.attendanceDay.rows.find((r) => same(r.date, d('2026-12-08')))).toMatchObject({ dayType: 'open', leaveHalf: 'first', leaveKind: 'casual', leaveRequestId: half.id });
    expect(await s.prisma.leaveRequest.findUniqueOrThrow({ where: { id: half.id } })).toMatchObject({ status: 'approved', paidDays: 0.5 });
  });
});
