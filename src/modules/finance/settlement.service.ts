import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { assertUtrShape, assertUtrUnused, isUniqueViolation, utrUsed } from '../../common/money/utr-registry';
import { LeaveService } from '../attendance/leave.service';
import { loadDueCalendar } from '../hr/due-calendar';
import { istDate } from '../hr/staff-checklist';
import { MonthLockService } from '../month-lock/month-lock.service';
import { NotificationSourcesService } from '../notification/notification-sources.service';
import { PricingService } from '../pricing/pricing.service';
import { PAID_FROM, istDay, parsePaise } from './finance-rules';
import { assertBankDayOpen, parsePaidOn } from './money-dates';
import { PayrollService } from './payroll.service';
import {
  DEFAULT_GRATUITY_QUALIFYING_YEARS,
  MAX_OTHER_RECOVERIES,
  NoticeOutcome,
  SettlementLine,
  computeSettlement,
  finalPayDueOn,
  isOverdue,
  noticeShortfallDays,
} from './settlement-rules';

interface Actor {
  id: string;
  role: string;
}

function dayOf(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

const OTHER_LABEL_MAX = 60;
const AADHAAR_SHAPE = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/;

export interface SettlementView {
  id: string;
  status: string;
  salaryMonth: string | null;
  lines: SettlementLine[];
  earningsPaise: number;
  deductionsPaise: number;
  netPaise: number;
  dueOn: string;
  preparedBy: string | null;
  preparedAt: string;
  approvedBy: string | null;
  approvedAt: string | null;
  paidBy: string | null;
  paidOn: string | null;
  paidRef: string | null;
}

export interface SettlementRow {
  exitId: string;
  staff: { id: string; code: string; name: string; role: string };
  reasonCategory: string;
  lastWorkingDay: string;
  noticeOutcome: string;
  exitStatus: string;
  dueOn: string;
  late: boolean;
  settlement: SettlementView | null;
}

/**
 * The full and final settlement (HR wave 4). Finance prepares it from the exit HR recorded and the payroll
 * rules, the CEO approves exactly the net he saw, Finance pays it with the bank reference, and the exit then
 * waits for HR to close it. Amounts are integer paise and are read only by the CEO and Finance (HR is told the
 * status and the due date by `HrExitService`, from the status column alone). Every write is audit-logged by
 * field names, never values.
 */
@Injectable()
export class SettlementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pricing: PricingService,
    private readonly payroll: PayrollService,
    private readonly leave: LeaveService,
    private readonly locks: MonthLockService,
    private readonly sources: NotificationSourcesService,
  ) {}

  // --------------------------------------------------------------- settings

  async settings() {
    const row = await this.prisma.settlementSetting.findUnique({ where: { id: 'company' } });
    return { gratuityQualifyingYears: row?.gratuityQualifyingYears ?? DEFAULT_GRATUITY_QUALIFYING_YEARS, leavePayEnabled: row?.leavePayEnabled ?? false };
  }

  /** Only the CEO changes the rules (gratuity years, leave pay on or off). */
  async setSettings(input: { gratuityQualifyingYears?: unknown; leavePayEnabled?: unknown }, actor: Actor) {
    if (actor.role !== 'ceo') throw new ForbiddenException('Only the CEO changes the settlement rules');
    const body = input ?? {};
    const unknown = Object.keys(body).filter((k) => !['gratuityQualifyingYears', 'leavePayEnabled'].includes(k));
    if (unknown.length) throw new BadRequestException(`Cannot set: ${unknown.join(', ')}`);
    const current = await this.settings();
    let years = current.gratuityQualifyingYears;
    let leavePay = current.leavePayEnabled;
    const changed: string[] = [];
    if ('gratuityQualifyingYears' in body) {
      const v = body.gratuityQualifyingYears;
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 30) throw new BadRequestException('Qualifying years is a whole number from 1 to 30');
      years = v;
      changed.push('gratuityQualifyingYears');
    }
    if ('leavePayEnabled' in body) {
      if (typeof body.leavePayEnabled !== 'boolean') throw new BadRequestException('leavePayEnabled must be true or false');
      leavePay = body.leavePayEnabled;
      changed.push('leavePayEnabled');
    }
    await this.prisma.settlementSetting.upsert({
      where: { id: 'company' },
      create: { id: 'company', gratuityQualifyingYears: years, leavePayEnabled: leavePay, updatedByStaffId: actor.id },
      update: { gratuityQualifyingYears: years, leavePayEnabled: leavePay, updatedByStaffId: actor.id },
    });
    if (changed.length) await this.audit.log({ actorId: actor.id, action: 'settlement.settings_set', entityType: 'SettlementSetting', entityCode: 'company', changedFields: changed });
    return this.settings();
  }

  // ------------------------------------------------------------------ reads

  /** Every exit that is open (and the ones settled or closed in the last 90 days), with its settlement when there is one. */
  async list(now: Date): Promise<{ total: number; rows: SettlementRow[] }> {
    const today = istDate(now);
    const since = new Date(today.getTime() - 90 * 24 * 3600_000);
    const exits = await this.prisma.staffExit.findMany({
      where: { OR: [{ status: { not: 'closed' } }, { closedOn: { gte: since } }] },
      include: { settlement: true },
      orderBy: { lastWorkingDay: 'asc' },
      take: 300,
    });
    const people = await this.prisma.staff.findMany({ where: { id: { in: exits.map((e) => e.staffId) } }, select: { id: true, code: true, name: true, role: true } });
    const personBy = new Map(people.map((p) => [p.id, p]));
    const nameIds = exits.flatMap((e) => (e.settlement ? [e.settlement.preparedByStaffId, e.settlement.approvedByStaffId, e.settlement.paidByStaffId] : []));
    const names = await this.names(nameIds);
    const cal = await loadDueCalendar(this.prisma, this.pricing, now);
    const todayKey = dayOf(today)!;
    const rows: SettlementRow[] = exits.map((e) => {
      const p = personBy.get(e.staffId);
      const dueOn = finalPayDueOn(dayOf(e.lastWorkingDay)!, cal);
      return {
        exitId: e.id,
        staff: { id: e.staffId, code: p?.code ?? '', name: p?.name ?? '', role: p?.role ?? '' },
        reasonCategory: e.reasonCategory,
        lastWorkingDay: dayOf(e.lastWorkingDay)!,
        noticeOutcome: e.noticeOutcome,
        exitStatus: e.status,
        dueOn,
        late: (!e.settlement || e.settlement.status !== 'paid') && e.status !== 'closed' && isOverdue(dueOn, todayKey),
        settlement: e.settlement ? this.view(e.settlement, names) : null,
      };
    });
    return { total: rows.length, rows };
  }

  // ----------------------------------------------------------------- prepare

  /**
   * Finance (or the CEO) works the settlement out. It can be prepared again while it is still a draft; once the
   * CEO approved it, it is fixed.
   */
  async prepare(exitId: string, input: Record<string, unknown>, actor: Actor, now: Date): Promise<SettlementView> {
    const body = input ?? {};
    const unknown = Object.keys(body).filter((k) => !['incentivePaise', 'bonusPaise', 'expenseClaimsPaise', 'advanceRecoveryPaise', 'otherRecoveries'].includes(k));
    if (unknown.length) throw new BadRequestException(`Cannot set: ${unknown.join(', ')}`);
    const exit = await this.prisma.staffExit.findUnique({ where: { id: exitId }, include: { settlement: true } });
    if (!exit) throw new NotFoundException('Exit not found');
    if (exit.status !== 'in_progress') throw new BadRequestException('This exit is already settled or closed');
    if (exit.settlement && exit.settlement.status !== 'draft') throw new ConflictException('This settlement is already approved');
    const lastDay = dayOf(exit.lastWorkingDay)!;
    if (istDay(now) < lastDay) throw new BadRequestException(`The settlement can be worked out from the last working day (${lastDay})`);
    const manual = this.parseManual(body);

    const staff = await this.prisma.staff.findUniqueOrThrow({ where: { id: exit.staffId }, select: { id: true, code: true } });
    const pay = await this.payroll.leaverMonthPay(exit.staffId, lastDay, now);
    if (pay.monthlyPaise === null && pay.joinedDay) throw new BadRequestException('The CEO sets a monthly pay for this person first');
    if (pay.openDays.length) throw new BadRequestException(`Attendance is not final for ${pay.openDays.join(', ')}. Close those days first`);
    const settings = await this.settings();
    let daysLeftHalves = 0;
    if (settings.leavePayEnabled) {
      const balance = await this.leave.balance(exit.staffId);
      daysLeftHalves = Math.round((balance.casual.left + balance.emergency.left) * 2);
    }
    const resignedOn = dayOf(exit.resignedOn);
    const outcome = exit.noticeOutcome as NoticeOutcome;
    const result = computeSettlement({
      lastWorkingDay: lastDay,
      joinedDay: pay.joinedDay,
      monthlyPaise: pay.monthlyPaise ?? 0,
      salaryDays: pay.salaryDays,
      finalMonth: { month: pay.month, onSheet: pay.onSheet, earnedPaise: pay.earnedPaise, petrolPaise: pay.petrolPaise, paidDays: pay.paidDays, pfPaise: pay.pfPaise, esiPaise: pay.esiPaise, professionalTaxPaise: pay.professionalTaxPaise, lwfPaise: pay.lwfPaise },
      notice: { outcome, shortfallDays: noticeShortfallDays(exit.noticeDays, resignedOn, lastDay) },
      leave: { enabled: settings.leavePayEnabled, daysLeftHalves },
      gratuityQualifyingYears: settings.gratuityQualifyingYears,
      manual,
    });
    const cal = await loadDueCalendar(this.prisma, this.pricing, now);
    const dueOn = new Date(`${finalPayDueOn(lastDay, cal)}T00:00:00.000Z`);
    const lines = result.lines as unknown as Prisma.InputJsonValue;

    let saved;
    if (exit.settlement) {
      const claimed = await this.prisma.staffSettlement.updateMany({
        where: { id: exit.settlement.id, status: 'draft' },
        data: { salaryMonth: result.salaryMonth, lines, earningsPaise: result.earningsPaise, deductionsPaise: result.deductionsPaise, netPaise: result.netPaise, dueOn, preparedByStaffId: actor.id, preparedAt: now },
      });
      if (claimed.count !== 1) throw new ConflictException('This settlement was just approved');
      saved = await this.prisma.staffSettlement.findUniqueOrThrow({ where: { id: exit.settlement.id } });
    } else {
      try {
        saved = await this.prisma.staffSettlement.create({
          data: { exitId: exit.id, staffId: exit.staffId, salaryMonth: result.salaryMonth, lines, earningsPaise: result.earningsPaise, deductionsPaise: result.deductionsPaise, netPaise: result.netPaise, dueOn, status: 'draft', preparedByStaffId: actor.id, preparedAt: now },
        });
      } catch (error) {
        if (isUniqueViolation(error)) throw new ConflictException('Someone else just prepared this settlement. Reload');
        throw error;
      }
    }
    await this.audit.log({
      actorId: actor.id,
      action: 'settlement.prepared',
      entityType: 'StaffSettlement',
      entityCode: staff.code,
      changedFields: ['lines', 'earningsPaise', 'deductionsPaise', 'netPaise', 'dueOn', 'salaryMonth'],
    });
    await this.sources.safely('settlements', () => this.sources.syncSettlements(now));
    return this.view(saved, await this.names([saved.preparedByStaffId]));
  }

  // ----------------------------------------------------------------- approve

  /** The CEO approves exactly the net he saw. */
  async approve(settlementId: string, input: { netPaise?: unknown }, actor: Actor, now: Date): Promise<SettlementView> {
    if (actor.role !== 'ceo') throw new ForbiddenException('Only the CEO approves a settlement');
    const row = await this.prisma.staffSettlement.findUnique({ where: { id: settlementId } });
    if (!row) throw new NotFoundException('Settlement not found');
    if (row.status !== 'draft') throw new ConflictException(row.status === 'paid' ? 'This settlement is already paid' : 'This settlement is already approved');
    const seen = input?.netPaise;
    if (typeof seen !== 'number' || !Number.isSafeInteger(seen)) throw new BadRequestException('Send the net amount you saw (netPaise)');
    if (seen !== row.netPaise) throw new ConflictException('The settlement changed after you opened it. Reload and check it again');
    const claimed = await this.prisma.staffSettlement.updateMany({
      where: { id: row.id, status: 'draft', netPaise: seen },
      data: { status: 'approved', approvedByStaffId: actor.id, approvedAt: now },
    });
    if (claimed.count !== 1) throw new ConflictException('The settlement changed. Reload and check it again');
    const staff = await this.prisma.staff.findUniqueOrThrow({ where: { id: row.staffId }, select: { code: true } });
    await this.audit.log({ actorId: actor.id, action: 'settlement.approved', entityType: 'StaffSettlement', entityCode: staff.code, changedFields: ['status', 'approvedByStaffId', 'approvedAt'] });
    await this.sources.safely('settlements', () => this.sources.syncSettlements(now));
    const saved = await this.prisma.staffSettlement.findUniqueOrThrow({ where: { id: row.id } });
    return this.view(saved, await this.names([saved.preparedByStaffId, saved.approvedByStaffId]));
  }

  // -------------------------------------------------------------------- paid

  /** Finance records the payment with the bank reference. A net of nothing (or owed by the person) needs no payment. */
  async markPaid(settlementId: string, input: { paidRef?: unknown; paidOn?: unknown; paidFrom?: unknown }, actor: Actor, now: Date): Promise<SettlementView> {
    const row = await this.prisma.staffSettlement.findUnique({ where: { id: settlementId } });
    if (!row) throw new NotFoundException('Settlement not found');
    if (row.status === 'paid') throw new ConflictException('This settlement is already paid');
    if (row.status !== 'approved') throw new BadRequestException('The CEO approves the settlement before it is paid');
    const body = input ?? {};
    const paidAt = parsePaidOn(body.paidOn, now);
    await this.locks.assertOpenOn(paidAt, 'final settlement payments');
    const paidFrom = typeof body.paidFrom === 'string' && (PAID_FROM as readonly string[]).includes(body.paidFrom) ? body.paidFrom : 'bank_transfer';
    const typed = typeof body.paidRef === 'string' ? body.paidRef.trim() : '';
    const mustPay = row.netPaise > 0;
    if (mustPay && !typed) throw new BadRequestException('Type the bank reference (UTR) for this payment');
    const ref = typed ? assertUtrShape(typed) : '';
    if (mustPay && paidFrom !== 'cash') await assertBankDayOpen(this.prisma, paidAt, 'a final settlement');
    if (ref) await assertUtrUnused(this.prisma, ref);
    const paidDay = new Date(`${istDay(paidAt)}T00:00:00.000Z`);
    try {
      await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.staffSettlement.updateMany({
          where: { id: row.id, status: 'approved' },
          data: { status: 'paid', paidByStaffId: actor.id, paidOn: paidDay, paidRef: ref || null },
        });
        if (claimed.count !== 1) throw new ConflictException('This settlement is already paid');
        await tx.staffExit.updateMany({ where: { id: row.exitId, status: 'in_progress' }, data: { status: 'settled', settledOn: paidDay } });
        // The exit checklist's "final pay paid" step ticks itself (HR sees it done; no amount travels with it).
        await tx.staffChecklistItem.upsert({
          where: { staffId_list_key: { staffId: row.staffId, list: 'exit', key: 'final_pay_done' } },
          create: { staffId: row.staffId, list: 'exit', key: 'final_pay_done', status: 'done', onDate: null, doneByStaffId: actor.id, doneAt: now },
          update: { status: 'done', doneByStaffId: actor.id, doneAt: now },
        });
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw utrUsed(ref);
      throw error;
    }
    const staff = await this.prisma.staff.findUniqueOrThrow({ where: { id: row.staffId }, select: { code: true } });
    await this.audit.log({ actorId: actor.id, action: 'settlement.paid', entityType: 'StaffSettlement', entityCode: staff.code, changedFields: ['status', 'paidOn', 'paidRef', 'paidByStaffId'] });
    await this.sources.safely('settlements', () => this.sources.syncSettlements(now));
    const saved = await this.prisma.staffSettlement.findUniqueOrThrow({ where: { id: row.id } });
    return this.view(saved, await this.names([saved.preparedByStaffId, saved.approvedByStaffId, saved.paidByStaffId]));
  }

  // ---------------------------------------------------------------- helpers

  private parseManual(body: Record<string, unknown>) {
    const money = (key: string): number => {
      if (body[key] === undefined || body[key] === null) return 0;
      try {
        return parsePaise(body[key], key, { allowZero: true });
      } catch (e) {
        throw new BadRequestException((e as Error).message);
      }
    };
    const others = body.otherRecoveries ?? [];
    if (!Array.isArray(others)) throw new BadRequestException('otherRecoveries must be a list of { label, paise }');
    if (others.length > MAX_OTHER_RECOVERIES) throw new BadRequestException(`At most ${MAX_OTHER_RECOVERIES} other recoveries`);
    const otherRecoveries = others.map((o) => {
      if (!o || typeof o !== 'object') throw new BadRequestException('Each recovery is { label, paise }');
      const item = o as Record<string, unknown>;
      const extra = Object.keys(item).filter((k) => !['label', 'paise'].includes(k));
      if (extra.length) throw new BadRequestException(`Cannot set: ${extra.join(', ')}`);
      const label = typeof item.label === 'string' ? item.label.trim() : '';
      if (label.length < 2 || label.length > OTHER_LABEL_MAX) throw new BadRequestException(`A recovery needs a label of 2 to ${OTHER_LABEL_MAX} characters`);
      if (AADHAAR_SHAPE.test(label)) throw new BadRequestException('A label cannot hold an Aadhaar number');
      let paise: number;
      try {
        paise = parsePaise(item.paise, 'Recovery amount');
      } catch (e) {
        throw new BadRequestException((e as Error).message);
      }
      return { label, paise };
    });
    return { incentivePaise: money('incentivePaise'), bonusPaise: money('bonusPaise'), expenseClaimsPaise: money('expenseClaimsPaise'), advanceRecoveryPaise: money('advanceRecoveryPaise'), otherRecoveries };
  }

  private async names(ids: Array<string | null | undefined>): Promise<Map<string, string>> {
    const clean = [...new Set(ids.filter((id): id is string => Boolean(id)))];
    if (!clean.length) return new Map();
    const rows = await this.prisma.staff.findMany({ where: { id: { in: clean } }, select: { id: true, name: true } });
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  private view(row: Prisma.StaffSettlementGetPayload<Record<string, never>>, names: Map<string, string>): SettlementView {
    return {
      id: row.id,
      status: row.status,
      salaryMonth: row.salaryMonth,
      lines: row.lines as unknown as SettlementLine[],
      earningsPaise: row.earningsPaise,
      deductionsPaise: row.deductionsPaise,
      netPaise: row.netPaise,
      dueOn: dayOf(row.dueOn)!,
      preparedBy: names.get(row.preparedByStaffId) ?? null,
      preparedAt: row.preparedAt.toISOString(),
      approvedBy: row.approvedByStaffId ? (names.get(row.approvedByStaffId) ?? null) : null,
      approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
      paidBy: row.paidByStaffId ? (names.get(row.paidByStaffId) ?? null) : null,
      paidOn: dayOf(row.paidOn),
      paidRef: row.paidRef,
    };
  }
}
