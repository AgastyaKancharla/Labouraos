import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CHECKLIST_ROLES } from '../hr/joining-checklist';
import { toCsv, type CsvValue } from '../finance/finance-csv';
import {
  AbsenteeismRow,
  AttendanceCount,
  DocumentsReport,
  HeadcountRow,
  LeaveRow,
  MovementMonth,
  ReportPerson,
  RoleMovement,
  TenureRow,
  absenteeism,
  documentsMissing,
  headcountByRole,
  istDay,
  istMonth,
  leaveByKind,
  monthFirstDay,
  monthLastDay,
  movementByRole,
  movementForMonth,
  tenureBands,
  trailingMonths,
  validMonth,
} from './hr-reports.calc';

/** The reports that have a CSV download (each is a table of counts and percentages). */
export const HR_REPORT_TABLES = ['headcount', 'movement', 'absenteeism', 'leave', 'documents', 'documents-items', 'tenure'] as const;
export type HrReportTable = (typeof HR_REPORT_TABLES)[number];

export function isReportTable(name: string): name is HrReportTable {
  return (HR_REPORT_TABLES as readonly string[]).includes(name);
}

/** The first month a report can be asked for (the company's first staff are from 2026). */
const EARLIEST_MONTH = '2020-01';
/** Months of joiners, leavers and attrition shown, ending at the chosen month. */
export const MOVEMENT_MONTHS = 12;

const ROLE_NAME: Record<string, string> = {
  manager: 'Manager',
  team_lead: 'Team Lead',
  finance: 'Finance',
  hr: 'HR',
  call_agent: 'Call agent',
  field_agent: 'Field agent',
  quality_auditor: 'Quality auditor',
};
const LEAVE_NAME: Record<string, string> = { casual: 'Casual leave', emergency: 'Emergency leave', menstrual: 'Menstrual leave' };

const roleName = (role: string) => ROLE_NAME[role] ?? role;

export interface HeadcountReport {
  asOf: string;
  rows: HeadcountRow[];
  total: { active: number; notSignedInYet: number; deactivated: number };
}
export interface MovementReport {
  month: string;
  months: MovementMonth[];
  byRole: RoleMovement[];
}
export interface AbsenteeismReport {
  month: string;
  byRole: AbsenteeismRow[];
  total: AbsenteeismRow;
}
export interface LeaveReport {
  month: string;
  byKind: LeaveRow[];
  total: { requests: number; days: number; paidDays: number; unpaidDays: number };
}
export interface TenureReport {
  asOf: string;
  bands: TenureRow[];
}
export interface HrReportsSummary {
  month: string;
  headcount: HeadcountReport;
  movement: MovementReport;
  absenteeism: AbsenteeismReport;
  leave: LeaveReport;
  documents: DocumentsReport;
  tenure: TenureReport;
}
export const HR_REPORT_DOWNLOAD_ACTION = 'hr.report_downloaded';

export interface HrReportActor {
  id: string;
  role: string;
}

export interface ReportTableData {
  header: string[];
  rows: CsvValue[][];
}

const dayDate = (day: string) => new Date(`${day}T00:00:00.000Z`);

/**
 * HR-Reports (plan PR 27): headcount, joiners and leavers, attrition, absenteeism, leave, missing joining
 * documents and tenure, worked out on what already exists (Staff, StaffAwayPeriod, StaffProfile,
 * StaffDocument, AttendanceDay, LeaveRequest). Read-only. Counts and percentages only: no name, no code, no
 * phone, no salary or any money, no customer data, and never the CEO's own record.
 *
 * Rules: "left" is a deactivation (StaffAwayPeriod / Staff.deactivatedAt); a person who comes back is not
 * a new joiner. Owner accounts are in headcount and movement like any staff but have no attendance, so they
 * are out of absenteeism. A leave request counts in the month it starts, at the days approved.
 */
@Injectable()
export class HrReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** The month asked for (`yyyy-mm`), or this IST month. Future months and months before 2020 are refused. */
  resolveMonth(month: string | undefined, now: Date): string {
    const current = istMonth(now);
    if (month === undefined || month === '') return current;
    const valid = validMonth(month);
    if (!valid) throw new BadRequestException('month must look like 2026-12');
    if (valid > current) throw new BadRequestException('That month has not started yet');
    if (valid < EARLIEST_MONTH) throw new BadRequestException('That month is too far back');
    return valid;
  }

  private async people(): Promise<(ReportPerson & { id: string; isOwnerAccount: boolean })[]> {
    const staff = await this.prisma.staff.findMany({
      where: { role: { not: 'ceo' } },
      select: { id: true, role: true, status: true, isOwnerAccount: true, joinedOn: true, createdAt: true, deactivatedAt: true },
    });
    const away = staff.length
      ? await this.prisma.staffAwayPeriod.findMany({ where: { staffId: { in: staff.map((s) => s.id) } }, select: { staffId: true, leftAt: true, returnedAt: true } })
      : [];
    const periods = new Map<string, { leftDay: string; returnedDay: string | null }[]>();
    for (const a of away) {
      const list = periods.get(a.staffId) ?? [];
      list.push({ leftDay: istDay(a.leftAt), returnedDay: a.returnedAt ? istDay(a.returnedAt) : null });
      periods.set(a.staffId, list);
    }
    return staff.map((s) => {
      const leaves = periods.get(s.id) ?? [];
      // An account deactivated before away periods were kept still left: use its deactivation day.
      if (s.status === 'deactivated' && s.deactivatedAt && !leaves.some((l) => l.returnedDay === null)) {
        leaves.push({ leftDay: istDay(s.deactivatedAt), returnedDay: null });
      }
      return {
        id: s.id,
        role: s.role,
        status: s.status,
        isOwnerAccount: s.isOwnerAccount,
        startDay: s.joinedOn ? s.joinedOn.toISOString().slice(0, 10) : istDay(s.createdAt),
        leaves,
      };
    });
  }

  async headcount(now: Date): Promise<HeadcountReport> {
    const rows = headcountByRole(await this.people());
    const total = { active: 0, notSignedInYet: 0, deactivated: 0 };
    for (const r of rows) {
      total.active += r.active;
      total.notSignedInYet += r.notSignedInYet;
      total.deactivated += r.deactivated;
    }
    return { asOf: istDay(now), rows, total };
  }

  async movement(month: string): Promise<MovementReport> {
    const people = await this.people();
    return {
      month,
      months: trailingMonths(month, MOVEMENT_MONTHS).map((m) => movementForMonth(people, m)),
      byRole: movementByRole(people, month),
    };
  }

  async absenteeism(month: string): Promise<AbsenteeismReport> {
    const people = (await this.people()).filter((p) => !p.isOwnerAccount);
    const roleOf = new Map(people.map((p) => [p.id, p.role]));
    const grouped = people.length
      ? await this.prisma.attendanceDay.groupBy({
          by: ['staffId', 'dayType'],
          where: { staffId: { in: people.map((p) => p.id) }, date: { gte: dayDate(monthFirstDay(month)), lte: dayDate(monthLastDay(month)) } },
          _count: { _all: true },
        })
      : [];
    const counts: AttendanceCount[] = grouped.flatMap((g) => {
      const role = roleOf.get(g.staffId);
      return role ? [{ role, staffId: g.staffId, dayType: g.dayType, days: g._count._all }] : [];
    });
    return { month, ...absenteeism(counts) };
  }

  async leave(month: string): Promise<LeaveReport> {
    const staff = await this.prisma.staff.findMany({ where: { role: { not: 'ceo' } }, select: { id: true } });
    const requests = staff.length
      ? await this.prisma.leaveRequest.findMany({
          where: { staffId: { in: staff.map((s) => s.id) }, status: 'approved', fromDate: { gte: dayDate(monthFirstDay(month)), lte: dayDate(monthLastDay(month)) } },
          select: { kind: true, days: true, approvedDays: true, paidDays: true, unpaidDays: true },
        })
      : [];
    const byKind = leaveByKind(requests.map((r) => ({ kind: r.kind, days: r.approvedDays ?? r.days, paidDays: r.paidDays, unpaidDays: r.unpaidDays })));
    const total = byKind.reduce(
      (t, r) => ({ requests: t.requests + r.requests, days: t.days + r.days, paidDays: t.paidDays + r.paidDays, unpaidDays: t.unpaidDays + r.unpaidDays }),
      { requests: 0, days: 0, paidDays: 0, unpaidDays: 0 },
    );
    return { month, byKind, total };
  }

  async documents(): Promise<DocumentsReport> {
    const staff = await this.prisma.staff.findMany({
      where: { role: { in: [...CHECKLIST_ROLES] }, status: { not: 'deactivated' } },
      select: { id: true, role: true },
    });
    if (!staff.length) return documentsMissing([]);
    const ids = staff.map((s) => s.id);
    const [docs, profiles] = await Promise.all([
      this.prisma.staffDocument.findMany({ where: { staffId: { in: ids } }, select: { staffId: true, kind: true, status: true } }),
      this.prisma.staffProfile.findMany({ where: { staffId: { in: ids } }, select: { staffId: true, dateOfBirth: true, emergencyNameEnc: true, emergencyPhoneEnc: true } }),
    ]);
    const docsBy = new Map<string, { kind: string; status: string }[]>();
    for (const d of docs) docsBy.set(d.staffId, [...(docsBy.get(d.staffId) ?? []), { kind: d.kind, status: d.status }]);
    const profileBy = new Map(profiles.map((p) => [p.staffId, p]));
    return documentsMissing(
      staff.map((s) => {
        const profile = profileBy.get(s.id);
        return {
          role: s.role,
          documents: docsBy.get(s.id) ?? [],
          hasDateOfBirth: Boolean(profile?.dateOfBirth),
          hasEmergencyContact: Boolean(profile?.emergencyNameEnc && profile?.emergencyPhoneEnc),
        };
      }),
    );
  }

  async tenure(month: string, now: Date): Promise<TenureReport> {
    const today = istDay(now);
    const last = monthLastDay(month);
    const asOf = last < today ? last : today;
    return { asOf, bands: tenureBands(await this.people(), asOf) };
  }

  async summary(month: string, now: Date): Promise<HrReportsSummary> {
    const [headcount, movement, absent, leave, documents, tenure] = await Promise.all([
      this.headcount(now),
      this.movement(month),
      this.absenteeism(month),
      this.leave(month),
      this.documents(),
      this.tenure(month, now),
    ]);
    return { month, headcount, movement, absenteeism: absent, leave, documents, tenure };
  }

  /** One report as a table of counts and percentages, for the CSV download. */
  async table(report: HrReportTable, month: string, now: Date): Promise<ReportTableData> {
    switch (report) {
      case 'headcount': {
        const h = await this.headcount(now);
        return {
          header: ['Role', 'Working', 'Not signed in yet', 'Left'],
          rows: [...h.rows.map((r) => [roleName(r.role), r.active, r.notSignedInYet, r.deactivated]), ['All', h.total.active, h.total.notSignedInYet, h.total.deactivated]],
        };
      }
      case 'movement': {
        const m = await this.movement(month);
        return {
          header: ['Month', 'Joiners', 'Leavers', 'Headcount at start', 'Headcount at end', 'Average headcount', 'Attrition %'],
          rows: m.months.map((x) => [x.month, x.joiners, x.leavers, x.headcountStart, x.headcountEnd, x.averageHeadcount, x.attritionPercent]),
        };
      }
      case 'absenteeism': {
        const a = await this.absenteeism(month);
        return {
          header: ['Month', 'Role', 'People', 'Working days', 'Absent days', 'Leave days', 'Absenteeism %'],
          rows: [...a.byRole, { ...a.total, role: 'All' }].map((r) => [month, r.role === 'All' ? 'All' : roleName(r.role), r.people, r.workingDays, r.absentDays, r.leaveDays, r.absenteeismPercent]),
        };
      }
      case 'leave': {
        const l = await this.leave(month);
        return {
          header: ['Month', 'Leave type', 'Requests', 'Days', 'Paid days', 'Unpaid days'],
          rows: [...l.byKind.map((r) => [month, LEAVE_NAME[r.kind] ?? r.kind, r.requests, r.days, r.paidDays, r.unpaidDays]), [month, 'All', l.total.requests, l.total.days, l.total.paidDays, l.total.unpaidDays]],
        };
      }
      case 'documents': {
        const d = await this.documents();
        return {
          header: ['Role', 'People', 'Joining file complete', 'Joining file incomplete', 'Items missing'],
          rows: [...d.byRole.map((r) => [roleName(r.role), r.people, r.complete, r.incomplete, r.missingItems]), ['All', d.people, d.complete, d.incomplete, d.missingItems]],
        };
      }
      case 'documents-items': {
        const d = await this.documents();
        return { header: ['Joining file item', 'People missing it'], rows: d.byItem.map((i) => [i.label, i.missing]) };
      }
      case 'tenure': {
        const t = await this.tenure(month, now);
        return { header: ['Tenure', 'People'], rows: t.bands.map((b) => [b.label, b.total]) };
      }
    }
  }
  /**
   * A report as CSV text for HR and the CEO. Every download leaves an audit row with the report's name, the
   * month and how many rows: never a value from the file (the server also logs any CSV answer as a list
   * export, `ListExportAuditInterceptor`).
   */
  async download(report: string, month: string | undefined, now: Date, actor: HrReportActor): Promise<{ filename: string; body: string; rows: number }> {
    if (!isReportTable(report)) throw new NotFoundException('There is no such report');
    const resolved = this.resolveMonth(month, now);
    const table = await this.table(report, resolved, now);
    await this.audit.log({
      actorId: actor.id,
      action: HR_REPORT_DOWNLOAD_ACTION,
      entityType: 'HrReport',
      entityCode: report,
      after: { month: resolved, rows: table.rows.length },
      changedFields: table.header,
    });
    return { filename: `hr-${report}-${resolved}.csv`, body: toCsv(table.header, table.rows, actor.role), rows: table.rows.length };
  }
}
