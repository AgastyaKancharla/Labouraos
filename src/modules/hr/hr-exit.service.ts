import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DEFAULT_NOTICE_DAYS } from './hr-defaults';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PricingService } from '../pricing/pricing.service';
import { StaffService } from '../staff/staff.service';
import { loadDueCalendar } from './due-calendar';
import { HrChecklistService } from './hr-checklist.service';
import { parseDay } from './hr-people.service';
import { CHECKLIST_ROLES } from './joining-checklist';
import { EXIT_LETTERS_DAYS, FINAL_PAY_WORKING_DAYS, addCalendarDays, addWorkingDays, istDate } from './staff-checklist';
import {
  EXIT_REASONS,
  INTERVIEW_QUESTIONS,
  NOTICE_OUTCOMES,
  REHIRE_MARKS,
  SettlementStatusForHr,
  interviewFromJson,
  isOneOf,
  parseInterview,
  settlementStatusForHr,
} from './staff-exit';

const LIST_LIMIT = 200;
/** A closed exit stays on the list this long. */
const CLOSED_WINDOW_DAYS = 90;
const MAX_NOTICE_DAYS = 180;

function day(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

const STAFF_SELECT = { id: true, code: true, name: true, role: true, status: true, joinedOn: true } as const;

type ExitRow = Prisma.StaffExitGetPayload<Record<string, never>>;
interface PersonRow {
  id: string;
  code: string;
  name: string;
  role: string;
  status: string;
  joinedOn: Date | null;
}

export interface HrExitView {
  id: string;
  staff: { id: string; code: string; name: string; role: string; status: string };
  reasonCategory: string;
  resignedOn: string | null;
  noticeDays: number;
  lastWorkingDay: string;
  noticeOutcome: string;
  status: string;
  interview: { answers: Record<string, number>; comment: string | null } | null;
  rehireMark: string | null;
  settledOn: string | null;
  closedOn: string | null;
  /** HR sees the state of the settlement and its due date, never a figure. */
  settlement: { status: SettlementStatusForHr; dueOn: string; late: boolean };
  lettersDueOn: string;
  checklist: { required: number; done: number; late: number } | null;
  checklistPath: string;
}

/**
 * Exits for HR and the CEO (HR wave 4, plan 4.9 and 1.8): start an exit, keep its dates, run the exit interview,
 * set the rehire mark, close it. Money never passes through here: the settlement is read for its status only
 * (a select of the status column), and every answer is free of amounts. Closing the exit uses the existing
 * `StaffService.deactivateStaff` (work handed to teammates, sessions ended).
 */
@Injectable()
export class HrExitService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pricing: PricingService,
    private readonly checklists: HrChecklistService,
    private readonly staff: StaffService,
  ) {}

  // ------------------------------------------------------------------ reads

  async list(status: unknown, now: Date): Promise<{ total: number; rows: HrExitView[] }> {
    if (status !== undefined && status !== 'open' && status !== 'closed' && status !== 'all') throw new BadRequestException('status must be open, closed or all');
    const kind = status ?? 'all';
    const today = istDate(now);
    const where: Prisma.StaffExitWhereInput =
      kind === 'open'
        ? { status: { not: 'closed' } }
        : kind === 'closed'
          ? { status: 'closed' }
          : { OR: [{ status: { not: 'closed' } }, { closedOn: { gte: addCalendarDays(today, -CLOSED_WINDOW_DAYS) } }] };
    const rows = await this.prisma.staffExit.findMany({ where, orderBy: [{ lastWorkingDay: 'asc' }], take: LIST_LIMIT });
    return { total: rows.length, rows: await this.views(rows, now) };
  }

  async one(id: string, now: Date): Promise<HrExitView & { interviewQuestions: typeof INTERVIEW_QUESTIONS }> {
    const exit = await this.find(id);
    const [view] = await this.views([exit], now);
    return { ...view, interviewQuestions: INTERVIEW_QUESTIONS };
  }

  // ----------------------------------------------------------------- writes

  async start(body: Record<string, unknown>, actor: { id: string; role: string }, now: Date): Promise<HrExitView> {
    const input = body ?? {};
    const unknown = Object.keys(input).filter((k) => !['staffId', 'reasonCategory', 'resignedOn', 'noticeDays', 'lastWorkingDay', 'noticeOutcome'].includes(k));
    if (unknown.length) throw new BadRequestException(`Cannot set: ${unknown.join(', ')}`);
    if (typeof input.staffId !== 'string') throw new BadRequestException('Choose the person');
    const person = await this.prisma.staff.findUnique({ where: { id: input.staffId }, select: STAFF_SELECT });
    // The CEO's record is not HR's; a role without a joining file has no exit list.
    if (!person || !(CHECKLIST_ROLES as readonly string[]).includes(person.role)) throw new NotFoundException('Staff member not found');
    if (!isOneOf(EXIT_REASONS, input.reasonCategory)) throw new BadRequestException(`Reason must be one of ${EXIT_REASONS.join(', ')}`);
    const noticeOutcome = input.noticeOutcome === undefined ? 'served' : input.noticeOutcome;
    if (!isOneOf(NOTICE_OUTCOMES, noticeOutcome)) throw new BadRequestException(`Notice must be one of ${NOTICE_OUTCOMES.join(', ')}`);
    const lastWorkingDay = this.dateField(input.lastWorkingDay, 'Last working day', person, now);
    if (!lastWorkingDay) throw new BadRequestException('Enter the last working day');
    const resignedOn = this.optionalDate(input.resignedOn, 'Resigned on');
    if (input.reasonCategory === 'resignation' && !resignedOn) throw new BadRequestException('Enter the day the person resigned');
    if (resignedOn && resignedOn.getTime() > lastWorkingDay.getTime()) throw new BadRequestException('The resignation cannot be after the last working day');
    let noticeDays: number;
    if (input.noticeDays === undefined || input.noticeDays === null) {
      const profile = await this.prisma.staffProfile.findUnique({ where: { staffId: person.id }, select: { noticeDays: true } });
      noticeDays = profile?.noticeDays ?? DEFAULT_NOTICE_DAYS;
    } else {
      noticeDays = this.parseNoticeDays(input.noticeDays);
    }
    const open = await this.prisma.staffExit.findFirst({ where: { staffId: person.id, status: { not: 'closed' } }, select: { id: true } });
    if (open) throw new ConflictException('An exit is already open for this person');
    let created: ExitRow;
    try {
      created = await this.prisma.$transaction(async (tx) => {
        const row = await tx.staffExit.create({
          data: {
            staffId: person.id,
            reasonCategory: input.reasonCategory as string,
            resignedOn,
            noticeDays,
            lastWorkingDay,
            noticeOutcome,
            createdByStaffId: actor.id,
          },
        });
        await tx.staffChecklistItem.upsert({
          where: { staffId_list_key: { staffId: person.id, list: 'exit', key: 'resignation_recorded' } },
          create: { staffId: person.id, list: 'exit', key: 'resignation_recorded', status: 'done', onDate: lastWorkingDay, doneByStaffId: actor.id, doneAt: now },
          update: { status: 'done', onDate: lastWorkingDay, doneByStaffId: actor.id, doneAt: now },
        });
        return row;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('An exit is already open for this person');
      throw error;
    }
    await this.audit.log({
      actorId: actor.id,
      action: 'hr.exit_started',
      entityType: 'StaffExit',
      entityCode: person.code,
      changedFields: ['reasonCategory', 'resignedOn', 'noticeDays', 'lastWorkingDay', 'noticeOutcome'],
    });
    return (await this.views([created], now))[0];
  }

  async update(id: string, body: Record<string, unknown>, actor: { id: string; role: string }, now: Date): Promise<HrExitView> {
    const exit = await this.find(id);
    if (exit.status === 'closed') throw new BadRequestException('This exit is closed');
    const input = body ?? {};
    const allowed = ['reasonCategory', 'resignedOn', 'noticeDays', 'lastWorkingDay', 'noticeOutcome', 'interview', 'rehireMark'];
    const unknown = Object.keys(input).filter((k) => !allowed.includes(k));
    if (unknown.length) throw new BadRequestException(`Cannot set: ${unknown.join(', ')}`);
    const person = await this.prisma.staff.findUniqueOrThrow({ where: { id: exit.staffId }, select: STAFF_SELECT });
    const settlement = await this.prisma.staffSettlement.findUnique({ where: { exitId: exit.id }, select: { status: true } });
    const datesChanged = ['reasonCategory', 'resignedOn', 'noticeDays', 'lastWorkingDay', 'noticeOutcome'].some((k) => k in input);
    if (datesChanged && settlement && settlement.status !== 'draft') throw new BadRequestException('The settlement is already approved. Dates and notice cannot change now');

    let reasonCategory = exit.reasonCategory;
    let resignedOn = exit.resignedOn;
    let noticeDays = exit.noticeDays;
    let lastWorkingDay = exit.lastWorkingDay;
    let noticeOutcome = exit.noticeOutcome;
    let interview: Prisma.InputJsonValue | typeof Prisma.DbNull = exit.interview === null ? Prisma.DbNull : (exit.interview as Prisma.InputJsonValue);
    let rehireMark = exit.rehireMark;
    const changed: string[] = [];
    if ('reasonCategory' in input) {
      if (!isOneOf(EXIT_REASONS, input.reasonCategory)) throw new BadRequestException(`Reason must be one of ${EXIT_REASONS.join(', ')}`);
      reasonCategory = input.reasonCategory;
      changed.push('reasonCategory');
    }
    if ('resignedOn' in input) {
      resignedOn = this.optionalDate(input.resignedOn, 'Resigned on');
      changed.push('resignedOn');
    }
    if ('noticeDays' in input) {
      noticeDays = this.parseNoticeDays(input.noticeDays);
      changed.push('noticeDays');
    }
    if ('lastWorkingDay' in input) {
      const d = this.dateField(input.lastWorkingDay, 'Last working day', person, now);
      if (!d) throw new BadRequestException('Enter the last working day');
      lastWorkingDay = d;
      changed.push('lastWorkingDay');
    }
    if ('noticeOutcome' in input) {
      if (!isOneOf(NOTICE_OUTCOMES, input.noticeOutcome)) throw new BadRequestException(`Notice must be one of ${NOTICE_OUTCOMES.join(', ')}`);
      noticeOutcome = input.noticeOutcome;
      changed.push('noticeOutcome');
    }
    if ('interview' in input) {
      interview = input.interview === null ? Prisma.DbNull : (parseInterview(input.interview) as unknown as Prisma.InputJsonValue);
      changed.push('interview');
    }
    if ('rehireMark' in input) {
      if (input.rehireMark !== null && !isOneOf(REHIRE_MARKS, input.rehireMark)) throw new BadRequestException(`Rehire mark must be one of ${REHIRE_MARKS.join(', ')}`);
      rehireMark = input.rehireMark as string | null;
      changed.push('rehireMark');
    }
    if (reasonCategory === 'resignation' && !resignedOn) throw new BadRequestException('Enter the day the person resigned');
    if (resignedOn && resignedOn.getTime() > lastWorkingDay.getTime()) throw new BadRequestException('The resignation cannot be after the last working day');

    await this.prisma.$transaction(async (tx) => {
      await tx.staffExit.update({
        where: { id: exit.id },
        data: { reasonCategory, resignedOn, noticeDays, lastWorkingDay, noticeOutcome, rehireMark, interview },
      });
      if (changed.includes('lastWorkingDay')) {
        await tx.staffChecklistItem.upsert({
          where: { staffId_list_key: { staffId: exit.staffId, list: 'exit', key: 'resignation_recorded' } },
          create: { staffId: exit.staffId, list: 'exit', key: 'resignation_recorded', status: 'done', onDate: lastWorkingDay, doneByStaffId: actor.id, doneAt: now },
          update: { status: 'done', onDate: lastWorkingDay, doneByStaffId: actor.id, doneAt: now },
        });
      }
    });
    if (changed.length) await this.audit.log({ actorId: actor.id, action: 'hr.exit_updated', entityType: 'StaffExit', entityCode: person.code, changedFields: changed });
    return (await this.views([await this.find(id)], now))[0];
  }

  /**
   * Closes the exit: the settlement is paid, the last working day has come, and the rehire mark is set. The
   * account is closed with the existing deactivation (their work moves to teammates, every session ends).
   */
  async close(id: string, actor: JwtPayload, now: Date): Promise<HrExitView> {
    const exit = await this.find(id);
    if (exit.status === 'closed') throw new BadRequestException('This exit is already closed');
    const settlement = await this.prisma.staffSettlement.findUnique({ where: { exitId: exit.id }, select: { status: true } });
    if (!settlement || settlement.status !== 'paid') throw new BadRequestException('The final settlement must be paid before the exit is closed');
    if (!exit.rehireMark) throw new BadRequestException('Set the rehire mark before closing the exit');
    const today = istDate(now);
    if (exit.lastWorkingDay.getTime() > today.getTime()) throw new BadRequestException('The last working day has not come yet');
    const person = await this.prisma.staff.findUniqueOrThrow({ where: { id: exit.staffId }, select: STAFF_SELECT });
    // The existing deactivation (a no-op when the account is already closed); its own rules and errors apply.
    await this.staff.deactivateStaff(exit.staffId, actor, now, 'Exit closed');
    const claimed = await this.prisma.staffExit.updateMany({
      where: { id: exit.id, status: { not: 'closed' } },
      data: { status: 'closed', closedOn: today, closedByStaffId: actor.sub },
    });
    if (claimed.count !== 1) throw new ConflictException('This exit was just closed by someone else');
    await this.audit.log({ actorId: actor.sub, action: 'hr.exit_closed', entityType: 'StaffExit', entityCode: person.code, changedFields: ['status', 'closedOn'] });
    return (await this.views([await this.find(id)], now))[0];
  }

  // ---------------------------------------------------------------- helpers

  private async find(id: string): Promise<ExitRow> {
    const exit = await this.prisma.staffExit.findUnique({ where: { id } });
    if (!exit) throw new NotFoundException('Exit not found');
    return exit;
  }

  private parseNoticeDays(value: unknown): number {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > MAX_NOTICE_DAYS) throw new BadRequestException(`Notice days must be a whole number from 0 to ${MAX_NOTICE_DAYS}`);
    return value;
  }

  private optionalDate(value: unknown, label: string): Date | null {
    if (value === undefined) return null;
    return parseDay(value, label);
  }

  private dateField(value: unknown, label: string, person: PersonRow, now: Date): Date | null {
    const date = parseDay(value ?? null, label);
    if (!date) return null;
    if (date.getTime() > addCalendarDays(istDate(now), 366).getTime()) throw new BadRequestException('That date is too far ahead');
    const earliest = person.joinedOn ?? new Date('2020-01-01T00:00:00.000Z');
    if (date.getTime() < earliest.getTime()) throw new BadRequestException('The last working day cannot be before the joining date');
    return date;
  }

  private async views(rows: ExitRow[], now: Date): Promise<HrExitView[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.staffId);
    const [people, settlements, progress, cal] = await Promise.all([
      this.prisma.staff.findMany({ where: { id: { in: ids } }, select: STAFF_SELECT }),
      // Status only: the lines and totals are Finance's and the CEO's.
      this.prisma.staffSettlement.findMany({ where: { exitId: { in: rows.map((r) => r.id) } }, select: { exitId: true, status: true } }),
      this.checklists.exitProgress(ids, now),
      loadDueCalendar(this.prisma, this.pricing, now),
    ]);
    const personBy = new Map(people.map((p) => [p.id, p]));
    const statusBy = new Map(settlements.map((s) => [s.exitId, s.status]));
    const today = day(istDate(now))!;
    return rows.map((r) => {
      const p = personBy.get(r.staffId);
      const dueOn = day(addWorkingDays(r.lastWorkingDay, FINAL_PAY_WORKING_DAYS, cal))!;
      const status = settlementStatusForHr(statusBy.get(r.id));
      return {
        id: r.id,
        staff: { id: r.staffId, code: p?.code ?? '', name: p?.name ?? '', role: p?.role ?? '', status: p?.status ?? '' },
        reasonCategory: r.reasonCategory,
        resignedOn: day(r.resignedOn),
        noticeDays: r.noticeDays,
        lastWorkingDay: day(r.lastWorkingDay)!,
        noticeOutcome: r.noticeOutcome,
        status: r.status,
        interview: interviewFromJson(r.interview),
        rehireMark: r.rehireMark,
        settledOn: day(r.settledOn),
        closedOn: day(r.closedOn),
        settlement: { status, dueOn, late: status !== 'paid' && r.status !== 'closed' && dueOn < today },
        lettersDueOn: day(addCalendarDays(r.lastWorkingDay, EXIT_LETTERS_DAYS))!,
        checklist: progress.get(r.staffId) ?? null,
        checklistPath: `/hr/people/${r.staffId}/checklist/exit`,
      };
    });
  }
}
