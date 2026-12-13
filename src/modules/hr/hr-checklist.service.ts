import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PricingService } from '../pricing/pricing.service';
import { loadDueCalendar } from './due-calendar';
import { CHECKLIST_ROLES } from './joining-checklist';
import { DocRow, HrActor, ProfileRow, checklistView, parseDay, parseText } from './hr-people.service';
import {
  ChecklistFacts,
  ChecklistList,
  ChecklistView,
  DueCalendar,
  StoredStep,
  addCalendarDays,
  buildChecklist,
  checklistDef,
  isChecklistList,
  isFinanceMarkedStep,
  istDate,
} from './staff-checklist';

const BOARD_LIMIT = 300;
/** A new joiner stays on the onboarding board this long after joining while steps are open. */
const ONBOARDING_WINDOW_DAYS = 90;
/** A person whose account was closed stays on the exit board this long while steps are open. */
const EXIT_WINDOW_DAYS = 60;
/** What HR is told when it tries to tick, undo or waive the final pay step. */
export const FINANCE_MARKED_MESSAGE = 'Finance marks the final pay as paid when it pays the settlement. HR cannot tick or undo it here.';
const STATUSES = ['done', 'not_needed', 'open'] as const;

interface PersonRow {
  id: string;
  code: string;
  name: string;
  role: string;
  status: string;
  joinedOn: Date | null;
  deactivatedAt: Date | null;
}

export interface BoardRow {
  id: string;
  code: string;
  name: string;
  role: string;
  status: string;
  joinedOn: string | null;
  lastWorkingOn: string | null;
  required: number;
  done: number;
  open: number;
  late: number;
  lateKeys: string[];
  next: { label: string; dueOn: string | null; late: boolean } | null;
}

/** One person with their open required steps (`HrChecklistService.openSteps`). */
export interface OpenStepsRow {
  id: string;
  code: string;
  name: string;
  role: string;
  status: string;
  joinedOn: string | null;
  steps: { key: string; dueOn: string | null; daysLeft: number | null; late: boolean }[];
}

function day(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

/**
 * HR-Onboarding and the exit list (HR wave 3, plan 4.5 and 4.9). The lists are in code (`staff-checklist.ts`);
 * this service gathers what the system can see, keeps HR's manual answers and works out the timers. Staff
 * records only: no salary, no customer data, never the CEO's own record. Every change is audited by list,
 * step and answer (never a note's text).
 */
/** The policy a field agent signs for location use (seeded as a draft; the CEO approves after the lawyer). */
const LOCATION_POLICY_KEY = 'field_location_shift_only';

@Injectable()
export class HrChecklistService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pricing: PricingService,
  ) {}

  /** One person's list. */
  async forPerson(staffId: string, list: unknown, now: Date): Promise<ChecklistView> {
    const kind = this.parseList(list);
    const staff = await this.findPerson(staffId);
    const views = await this.viewsFor([staff], now);
    return views.get(staff.id)![kind];
  }

  /** HR marks one step. `open` takes an answer back. */
  async mark(staffId: string, list: unknown, key: string, body: Record<string, unknown>, actor: HrActor, now: Date): Promise<ChecklistView> {
    const kind = this.parseList(list);
    const staff = await this.findPerson(staffId);
    const def = checklistDef(kind, key);
    if (!def) throw new BadRequestException('Unknown step');
    // The final pay is Finance's: it ticks itself when Finance pays the settlement, and the exit's Final pay status is the one truth.
    if (isFinanceMarkedStep(kind, key)) throw new ForbiddenException(FINANCE_MARKED_MESSAGE);
    const input = body ?? {};
    const unknown = Object.keys(input).filter((k) => !['status', 'note', 'onDate'].includes(k));
    if (unknown.length) throw new BadRequestException(`Cannot set: ${unknown.join(', ')}`);
    const status = input.status;
    if (typeof status !== 'string' || !(STATUSES as readonly string[]).includes(status)) throw new BadRequestException(`Status must be one of ${STATUSES.join(', ')}`);
    const view = (await this.viewsFor([staff], now)).get(staff.id)![kind];
    if (!view.steps.some((s) => s.key === key)) throw new BadRequestException('That step is not asked of this role');

    if (status === 'open') {
      await this.prisma.staffChecklistItem.deleteMany({ where: { staffId, list: kind, key } });
    } else {
      if (status === 'done' && def.kind === 'auto') throw new BadRequestException('The system ticks this step by itself');
      if (status === 'not_needed' && !def.allowNotNeeded) throw new BadRequestException('This step cannot be marked not needed');
      const note = parseText(input.note ?? null, 'Note', 2, 200);
      if (status === 'not_needed' && !note) throw new BadRequestException('Write a short reason');
      const onDate = parseDay(input.onDate ?? null, 'Date');
      if (def.needsDate && status === 'done' && !onDate) throw new BadRequestException('Enter the last working day');
      if (onDate && !def.needsDate) throw new BadRequestException('This step has no date');
      if (onDate) {
        const latest = addCalendarDays(istDate(now), 366);
        const earliest = staff.joinedOn ?? new Date('2020-01-01T00:00:00.000Z');
        if (onDate.getTime() > latest.getTime()) throw new BadRequestException('That date is too far ahead');
        if (onDate.getTime() < earliest.getTime()) throw new BadRequestException('The last working day cannot be before the joining date');
      }
      await this.prisma.staffChecklistItem.upsert({
        where: { staffId_list_key: { staffId, list: kind, key } },
        create: { staffId, list: kind, key, status, note, onDate, doneByStaffId: actor.id, doneAt: now },
        update: { status, note, onDate, doneByStaffId: actor.id, doneAt: now },
      });
    }
    await this.audit.log({ actorId: actor.id, action: 'hr.checklist_marked', entityType: 'StaffChecklistItem', entityCode: staff.code, changedFields: [kind, key, status] });
    return (await this.viewsFor([staff], now)).get(staff.id)![kind];
  }

  /** The people on a board: everyone who may still have an open step (the list's own window and cap). */
  private async boardPeople(kind: ChecklistList, now: Date): Promise<PersonRow[]> {
    const today = istDate(now);
    const roleFilter = { in: [...CHECKLIST_ROLES] };
    if (kind === 'onboarding') {
      return this.prisma.staff.findMany({
        where: { role: roleFilter, status: { not: 'deactivated' }, OR: [{ status: 'pending_invite' }, { joinedOn: { gte: addCalendarDays(today, -ONBOARDING_WINDOW_DAYS) } }] },
        select: { id: true, code: true, name: true, role: true, status: true, joinedOn: true, deactivatedAt: true },
        orderBy: { name: 'asc' },
        take: BOARD_LIMIT,
      });
    }
    const resigned = await this.prisma.staffChecklistItem.findMany({ where: { list: 'exit', key: 'resignation_recorded', status: 'done' }, select: { staffId: true } });
    return this.prisma.staff.findMany({
      where: {
        role: roleFilter,
        OR: [{ id: { in: resigned.map((r) => r.staffId) } }, { status: 'deactivated', deactivatedAt: { gte: addCalendarDays(today, -EXIT_WINDOW_DAYS) } }],
      },
      select: { id: true, code: true, name: true, role: true, status: true, joinedOn: true, deactivatedAt: true },
      orderBy: { name: 'asc' },
      take: BOARD_LIMIT,
    });
  }

  /**
   * Who has which required step still open, with each step's due date (the Today page's inbox rows read this).
   * Same people and same cap as `board()`; read-only; no notes and no free text.
   */
  async openSteps(list: unknown, now: Date): Promise<OpenStepsRow[]> {
    const kind = this.parseList(list);
    const people = await this.boardPeople(kind, now);
    const views = await this.viewsFor(people, now);
    const rows: OpenStepsRow[] = [];
    for (const p of people) {
      const v = views.get(p.id)![kind];
      if (v.complete) continue;
      const steps = v.steps.filter((s) => s.required && s.state === 'open').map((s) => ({ key: s.key, dueOn: s.dueOn, daysLeft: s.daysLeft, late: s.late }));
      rows.push({ id: p.id, code: p.code, name: p.name, role: p.role, status: p.status, joinedOn: day(p.joinedOn), steps });
    }
    return rows;
  }

  /** The board: everyone whose onboarding (or exit) still has an open step, most late first. */
  async board(list: unknown, now: Date): Promise<{ list: ChecklistList; total: number; rows: BoardRow[] }> {
    const kind = this.parseList(list);
    const people = await this.boardPeople(kind, now);
    const views = await this.viewsFor(people, now);
    const rows: BoardRow[] = [];
    for (const p of people) {
      const v = views.get(p.id)![kind];
      if (v.complete) continue;
      const open = v.steps.filter((s) => s.required && s.state === 'open');
      const first = open.find((s) => s.late) ?? open[0];
      rows.push({
        id: p.id,
        code: p.code,
        name: p.name,
        role: p.role,
        status: p.status,
        joinedOn: day(p.joinedOn),
        lastWorkingOn: v.lastWorkingOn,
        required: v.requiredCount,
        done: v.requiredDone,
        open: v.openCount,
        late: v.lateCount,
        lateKeys: v.steps.filter((s) => s.late).map((s) => s.key),
        next: first ? { label: first.label, dueOn: first.dueOn, late: first.late } : null,
      });
    }
    rows.sort((a, b) => b.late - a.late || a.name.localeCompare(b.name));
    return { list: kind, total: rows.length, rows };
  }

  /** Counts for HR-Home: people with a late ESI registration and people whose exit is still open. */
  async dueCounts(now: Date): Promise<{ esiTimers: number; exitsInProgress: number }> {
    const [onboarding, exits] = await Promise.all([this.board('onboarding', now), this.board('exit', now)]);
    return { esiTimers: onboarding.rows.filter((r) => r.lateKeys.includes('esi_enrolment')).length, exitsInProgress: exits.total };
  }

  // ------------------------------------------------------------------ gathering

  private parseList(list: unknown): ChecklistList {
    if (!isChecklistList(list)) throw new BadRequestException('List must be onboarding or exit');
    return list;
  }

  private async findPerson(staffId: string): Promise<PersonRow> {
    const staff = await this.prisma.staff.findUnique({ where: { id: staffId }, select: { id: true, code: true, name: true, role: true, status: true, joinedOn: true, deactivatedAt: true } });
    // The CEO's record is not HR's, and a role without a joining file has no checklist.
    if (!staff || !(CHECKLIST_ROLES as readonly string[]).includes(staff.role)) throw new NotFoundException('Staff member not found');
    return staff;
  }

  private async calendar(now: Date): Promise<DueCalendar> {
    return loadDueCalendar(this.prisma, this.pricing, now);
  }

  /** The exit checklist's progress for several people (the exit list shows it). */
  async exitProgress(staffIds: string[], now: Date): Promise<Map<string, { required: number; done: number; late: number }>> {
    const out = new Map<string, { required: number; done: number; late: number }>();
    if (!staffIds.length) return out;
    const people = await this.prisma.staff.findMany({ where: { id: { in: staffIds } }, select: { id: true, code: true, name: true, role: true, status: true, joinedOn: true, deactivatedAt: true } });
    const views = await this.viewsFor(people, now);
    for (const p of people) {
      const v = views.get(p.id)?.exit;
      if (v) out.set(p.id, { required: v.requiredCount, done: v.requiredDone, late: v.lateCount });
    }
    return out;
  }

  /**
   * Who signed the field location policy at its LATEST APPROVED version (an acceptance of an older version does not
   * count, as in the policy sign-off screen, where it shows "older version"). Nobody counts while no version is approved.
   */
  private async locationPolicySigners(ids: string[]): Promise<Set<string>> {
    const latest = await this.prisma.hrPolicy.findFirst({ where: { key: LOCATION_POLICY_KEY, status: 'approved' }, orderBy: { version: 'desc' }, select: { version: true } });
    if (!latest) return new Set();
    const rows = await this.prisma.staffPolicyAcceptance.findMany({ where: { staffId: { in: ids }, policyKey: LOCATION_POLICY_KEY, policyVersion: latest.version }, select: { staffId: true } });
    return new Set(rows.map((r) => r.staffId));
  }

  /** Both lists for each person, from a handful of queries (not one per person). */
  private async viewsFor(people: PersonRow[], now: Date): Promise<Map<string, Record<ChecklistList, ChecklistView>>> {
    const ids = people.map((p) => p.id);
    const [docs, profiles, devices, banks, routing, stored, cal, locationSigned, certified, insurancePolicy, insuranceMembers, candidates, exits] = await Promise.all([
      this.prisma.staffDocument.findMany({ where: { staffId: { in: ids } }, select: { staffId: true, kind: true, status: true, note: true, expiresOn: true, checkedAt: true } }),
      this.prisma.staffProfile.findMany({ where: { staffId: { in: ids } }, select: { staffId: true, dateOfBirth: true, emergencyNameEnc: true, emergencyPhoneEnc: true, uan: true, uanKycDone: true, esiNumber: true } }),
      this.prisma.staffDevice.findMany({ where: { staffId: { in: ids }, status: 'approved' }, select: { staffId: true } }),
      this.prisma.staffSalaryAccount.findMany({ where: { staffId: { in: ids } }, select: { staffId: true } }),
      this.prisma.staff.findMany({ where: { id: { in: ids }, callRoutingPhone: { not: null } }, select: { id: true } }),
      this.prisma.staffChecklistItem.findMany({ where: { staffId: { in: ids } }, select: { staffId: true, list: true, key: true, status: true, note: true, onDate: true, doneAt: true } }),
      this.calendar(now),
      this.locationPolicySigners(ids),
      this.prisma.hrCertification.findMany({ where: { staffId: { in: ids }, status: 'passed' }, select: { staffId: true } }).then((rows) => new Set(rows.map((r) => r.staffId))),
      this.prisma.groupInsurancePolicy.count({ where: { status: 'active' } }),
      this.prisma.staffInsuranceMember.findMany({ where: { staffId: { in: ids }, coveredTo: null, nomineeNameEnc: { not: null }, policy: { status: 'active' } }, select: { staffId: true, coveredFrom: true } }),
      // A candidate who accepted the offer and then joined is linked to the staff record (`joinedStaffId`).
      this.prisma.hrCandidate.findMany({ where: { joinedStaffId: { in: ids } }, select: { joinedStaffId: true } }),
      // The final pay step follows the settlement of the person's CURRENT (latest) exit, nothing else: an earlier exit
      // that was paid before a reactivation must not make a second exit look paid.
      this.prisma.staffExit.findMany({ where: { staffId: { in: ids } }, select: { staffId: true, settlement: { select: { status: true } } }, orderBy: { createdAt: 'desc' } }),
    ]);
    const docsBy = new Map<string, DocRow[]>();
    for (const d of docs) docsBy.set(d.staffId, [...(docsBy.get(d.staffId) ?? []), d]);
    const profileBy = new Map(profiles.map((p) => [p.staffId, p]));
    const deviceSet = new Set(devices.map((d) => d.staffId));
    const bankSet = new Set(banks.map((b) => b.staffId));
    const routingSet = new Set(routing.map((r) => r.id));
    const finalPayPaid = new Set<string>();
    const seenExit = new Set<string>();
    for (const e of exits) {
      if (seenExit.has(e.staffId)) continue; // newest first: only the latest exit counts
      seenExit.add(e.staffId);
      if (e.settlement?.status === 'paid') finalPayPaid.add(e.staffId);
    }
    const fromCandidate = new Set(candidates.flatMap((c) => (c.joinedStaffId ? [c.joinedStaffId] : [])));
    const storedBy = new Map<string, StoredStep[]>();
    for (const s of stored) storedBy.set(`${s.staffId}:${s.list}`, [...(storedBy.get(`${s.staffId}:${s.list}`) ?? []), s]);

    // Enrolled only counts when the cover starts on the joining day (or earlier), under the policy that is active now.
    const insuredFrom = new Map(insuranceMembers.map((m) => [m.staffId, m.coveredFrom]));
    const out = new Map<string, Record<ChecklistList, ChecklistView>>();
    for (const p of people) {
      const profile = profileBy.get(p.id);
      const file = checklistView(p.role, docsBy.get(p.id) ?? [], (profile as ProfileRow | undefined) ?? null);
      const facts: ChecklistFacts = {
        role: p.role,
        status: p.status,
        joinedOn: p.joinedOn,
        deactivatedAt: p.deactivatedAt,
        deviceApproved: deviceSet.has(p.id),
        routingSet: routingSet.has(p.id),
        bankSet: bankSet.has(p.id),
        hasUan: Boolean(profile?.uan),
        uanKycDone: Boolean(profile?.uanKycDone),
        locationConsentSigned: locationSigned.has(p.id),
        week1Certified: certified.has(p.id),
        insurancePolicyActive: insurancePolicy > 0,
        insuranceEnrolled: insuredFrom.has(p.id) && (!p.joinedOn || (insuredFrom.get(p.id) as Date).getTime() <= p.joinedOn.getTime()),
        hasEsiNumber: Boolean(profile?.esiNumber),
        finalPayPaid: finalPayPaid.has(p.id),
        offerAcceptedByCandidate: fromCandidate.has(p.id),
        joiningFile: { required: file.requiredCount, done: file.requiredDone },
      };
      out.set(p.id, {
        onboarding: buildChecklist('onboarding', facts, storedBy.get(`${p.id}:onboarding`) ?? [], cal, now),
        exit: buildChecklist('exit', facts, storedBy.get(`${p.id}:exit`) ?? [], cal, now),
      });
    }
    return out;
  }
}
