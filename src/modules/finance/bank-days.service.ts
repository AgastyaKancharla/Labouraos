import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { MonthLockService } from '../month-lock/month-lock.service';
import { istDay, istDayBounds, parsePaise } from './finance-rules';

/**
 * Bank days and the opening balance (5 Dec 2026, Finance must-haves M-5, M-6):
 *
 * - Reopen a closed bank day: the CEO, or Finance with a written reason; audited with the close
 *   as it was. Days are reopened newest first (a later closed day carries this day's balance
 *   forward) and closed again oldest first; closing it again records the books as they are now,
 *   so "Changed after closing" clears.
 * - The opening balance: the company account's balance at the start of one day, typed from the
 *   statement once by Finance or the CEO, so our books start from it instead of ₹0. Changing it
 *   later is the CEO's, with a reason. Audited.
 */
@Injectable()
export class BankDaysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly locks?: MonthLockService,
  ) {}

  async reopenDay(input: { day?: unknown; reason?: unknown }, actorId: string, now = new Date()) {
    const actor = await this.actor(actorId);
    const day = this.day(input.day);
    const reason = typeof input.reason === 'string' && input.reason.trim() ? input.reason.trim().slice(0, 300) : null;
    if (actor.role !== 'ceo' && !reason) throw new BadRequestException('Write why the day is reopened');
    if (this.locks) await this.locks.assertOpen(day.slice(0, 7), 'its bank days');
    const close = await this.prisma.bankDayClose.findUnique({ where: { day } });
    if (!close) throw new NotFoundException(`${day} is not closed`);
    const later = await this.prisma.bankDayClose.findMany({ where: { day: { gt: day } }, orderBy: { day: 'desc' }, select: { day: true } });
    if (later.length) {
      throw new ConflictException({
        statusCode: 409,
        error: 'Conflict',
        code: 'later_days_closed',
        days: later.map((d) => d.day),
        message: `${later.map((d) => d.day).join(', ')} ${later.length === 1 ? 'is' : 'are'} closed after ${day} and carr${later.length === 1 ? 'ies' : 'y'} its balance forward. Reopen ${later.length === 1 ? 'it' : 'them'} first, newest first.`,
      });
    }
    const removed = await this.prisma.bankDayClose.deleteMany({ where: { id: close.id, day } });
    if (removed.count !== 1) throw new ConflictException('This day changed meanwhile; reload');
    await this.audit.log({
      actorId,
      action: 'bank_day.reopened',
      entityType: 'BankDayClose',
      entityCode: day,
      before: {
        openingPaise: close.openingPaise,
        inPaise: close.inPaise,
        outPaise: close.outPaise,
        booksClosingPaise: close.booksClosingPaise,
        bankClosingPaise: close.bankClosingPaise,
        differencePaise: close.differencePaise,
        note: close.note,
        closedByStaffId: close.closedByStaffId,
        closedAt: close.closedAt.toISOString(),
      },
      after: { reopenedAt: now.toISOString(), reopenedByRole: actor.role },
      changedFields: ['closed'],
      reason: reason ?? 'Reopened by the CEO',
    });
    return { day, reopened: true };
  }

  async openingBalance() {
    const ob = await this.prisma.bankOpeningBalance.findUnique({ where: { singleton: 'bank' } });
    if (!ob) return { set: false as const, openingBalance: null };
    const by = await this.prisma.staff.findUnique({ where: { id: ob.setByStaffId }, select: { name: true } });
    return { set: true as const, openingBalance: { day: ob.day, amountPaise: ob.amountPaise, note: ob.note, setAt: ob.setAt.toISOString(), setBy: by?.name ?? null } };
  }

  async setOpeningBalance(input: { day?: unknown; amountPaise?: unknown; note?: unknown; reason?: unknown }, actorId: string, now = new Date()) {
    const actor = await this.actor(actorId);
    const day = this.day(input.day);
    if (day > istDay(now)) throw new BadRequestException('The opening balance is for today or an earlier day');
    let amountPaise: number;
    try {
      amountPaise = parsePaise(input.amountPaise, 'amountPaise', { allowZero: true });
    } catch {
      throw new BadRequestException('Type the balance the statement shows at the start of that day (₹0 or more)');
    }
    const note = typeof input.note === 'string' && input.note.trim() ? input.note.trim().slice(0, 300) : null;
    const reason = typeof input.reason === 'string' && input.reason.trim() ? input.reason.trim().slice(0, 300) : null;
    if (this.locks) await this.locks.assertOpen(day.slice(0, 7), 'its opening balance');
    const existing = await this.prisma.bankOpeningBalance.findUnique({ where: { singleton: 'bank' } });
    if (existing) {
      // One-time: a change afterwards is the CEO's, with a reason.
      if (actor.role !== 'ceo') {
        throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: 'needs_ceo', message: 'The opening balance is already set. Only the CEO can change it, with a reason.' });
      }
      if (!reason) throw new BadRequestException('Write why the opening balance is changed');
      if (this.locks) await this.locks.assertOpen(existing.day.slice(0, 7), 'its opening balance');
    }
    const saved = await this.prisma.bankOpeningBalance.upsert({
      where: { singleton: 'bank' },
      create: { singleton: 'bank', day, amountPaise, note, setByStaffId: actorId, setAt: now },
      update: { day, amountPaise, note, setByStaffId: actorId, setAt: now },
    });
    // Closed days on or after it now start from a different balance: Bank marks them changed.
    const closedAfter = await this.prisma.bankDayClose.findMany({ where: { day: { gte: existing && existing.day < day ? existing.day : day } }, orderBy: { day: 'asc' }, select: { day: true } });
    await this.audit.log({
      actorId,
      action: existing ? 'bank_opening_balance.changed' : 'bank_opening_balance.set',
      entityType: 'BankOpeningBalance',
      entityCode: day,
      before: existing ? { day: existing.day, amountPaise: existing.amountPaise } : null,
      after: { day, amountPaise },
      changedFields: existing ? ['day', 'amountPaise'].filter((k) => (k === 'day' ? existing.day !== day : existing.amountPaise !== amountPaise)) : ['day', 'amountPaise'],
      reason: reason ?? note,
    });
    return { day: saved.day, amountPaise: saved.amountPaise, note: saved.note, setAt: saved.setAt.toISOString(), closedDaysAffected: closedAfter.map((d) => d.day) };
  }

  private day(value: unknown): string {
    if (typeof value !== 'string') throw new BadRequestException('day must be yyyy-mm-dd');
    try {
      istDayBounds(value);
    } catch {
      throw new BadRequestException('day must be yyyy-mm-dd');
    }
    if (istDay(istDayBounds(value).from) !== value) throw new BadRequestException('day must be a real date');
    return value;
  }

  private async actor(actorId: string) {
    const staff = await this.prisma.staff.findUnique({ where: { id: actorId }, select: { id: true, role: true } });
    if (!staff || !['ceo', 'finance'].includes(staff.role)) throw new ForbiddenException('Only Finance or the CEO handles the books');
    return staff;
  }
}
