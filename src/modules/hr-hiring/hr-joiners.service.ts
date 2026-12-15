import { designationForRole } from '../hr/role-label';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';
import { DEFAULT_NOTICE_DAYS, probationEndFor } from '../hr/hr-defaults';
import { pendingConfirmedPay } from './confirmed-pay';
import { HrClock } from '../hr-letters/hr-clock';
import { PayrollService } from '../finance/payroll.service';
import { StaffService } from '../staff/staff.service';
import {
  BOSS_ROLE_FOR,
  JOINER_BOSS_STATUSES,
  JOINER_STATUS,
  JOINER_STATUSES,
  JoinerRole,
  OPEN_JOINER_STATUSES,
  assertPayPair,
  istMonth,
  joinerNeedsPay,
  joinerRolesFor,
  mayMakeJoinerRole,
} from './joiner-rules';

export interface Actor {
  id: string;
  role: string;
  email?: string | null;
  code?: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_BOSSES = 200;
const MAX_JOINER_ROWS = 300;
const NAME_MIN = 2;
const NAME_MAX = 80;
const PAY_NOTE = 'Probation pay';
/** The roles allowed on every joiner route (the controller says the same; the service checks it again). */
const JOINER_ACTOR_ROLES: readonly string[] = ['hr', 'ceo'];

function onlyKeys(input: Record<string, unknown>, allowed: readonly string[]) {
  const unknown = Object.keys(input).filter((k) => !allowed.includes(k));
  if (unknown.length) throw new BadRequestException(`Cannot set: ${unknown.join(', ')}`);
}

function day(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function given(value: unknown): boolean {
  return value !== undefined && value !== null && value !== '';
}

interface JoinerRow {
  id: string;
  candidateId: string | null;
  name: string;
  role: string;
  teamLeadId: string | null;
  reportsToId: string | null;
  email: string | null;
  joinedOn: Date;
  status: string;
  probationPaise: number | null;
  confirmedPaise: number | null;
  requestedByStaffId: string;
  paySetByStaffId: string | null;
  paySetAt: Date | null;
  decidedAt: Date | null;
  staffId: string | null;
  loginCreatedByStaffId: string | null;
  loginCreatedAt: Date | null;
  paySet: boolean;
  confirmedPayAppliedAt: Date | null;
  confirmedPayAppliedMonth: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * HR onboards end to end (owner decision, 12 Dec 2026). HR (or the CEO) saves a joiner with the boss, the joining date and
 * both pay figures, and makes the login in the same go or later. Nothing waits for the CEO; he can see and change the pay
 * until the login is made and look at every login afterwards. The login is made by the normal staff service on the
 * caller's own authority, so HR is named in the audit, and every rule of the staff screen still applies (HR cannot make a CEO
 * or HR account, an intern or an owner account). The audit rows here hold field names only.
 */
@Injectable()
export class HrJoinersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly staff: StaffService,
    private readonly payroll: PayrollService,
    private readonly clock: HrClock,
  ) {}

  private assertActor(actor: Actor) {
    if (!JOINER_ACTOR_ROLES.includes(actor.role)) throw new ForbiddenException('Only HR and the CEO use joiner requests');
  }

  /** A joiner for a role this caller may not make (an HR joiner, for HR) is the CEO's: HR can see it but not close it or make its login. */
  private assertMayHandle(role: string, actor: Actor) {
    if (!mayMakeJoinerRole(role, actor.role)) throw new ForbiddenException('HR and CEO logins are made by the CEO');
  }

  /** Names of the people a row points to (who made it, who the boss is), looked up in one query. */
  private async names(rows: JoinerRow[]): Promise<Map<string, string>> {
    const ids = new Set<string>();
    for (const r of rows) {
      for (const id of [r.requestedByStaffId, r.reportsToId ?? r.teamLeadId, r.paySetByStaffId, r.loginCreatedByStaffId]) if (id) ids.add(id);
    }
    if (ids.size === 0) return new Map();
    const found = await this.prisma.staff.findMany({ where: { id: { in: [...ids] } }, select: { id: true, name: true } });
    return new Map(found.map((p) => [p.id, p.name]));
  }

  /** HR and the CEO both see the two pay figures of a joiner (owner decision 12 Dec 2026); nobody else reaches these routes. */
  private view(r: JoinerRow, names: Map<string, string>, waitingIds: ReadonlySet<string> = new Set(), notSignedIn: ReadonlySet<string> = new Set()) {
    const bossId = r.reportsToId ?? r.teamLeadId;
    const payReady = r.probationPaise !== null && r.confirmedPaise !== null;
    return {
      id: r.id,
      candidateId: r.candidateId,
      name: r.name,
      role: r.role,
      teamLeadId: r.teamLeadId,
      reportsToId: bossId,
      reportsToName: bossId ? (names.get(bossId) ?? null) : null,
      email: r.email,
      joinedOn: day(r.joinedOn),
      status: r.status,
      needsPay: joinerNeedsPay(r.role),
      payApproved: payReady,
      probationPaise: r.probationPaise,
      confirmedPaise: r.confirmedPaise,
      requestedByStaffId: r.requestedByStaffId,
      requestedByName: names.get(r.requestedByStaffId) ?? null,
      paySetByStaffId: r.paySetByStaffId,
      paySetByName: r.paySetByStaffId ? (names.get(r.paySetByStaffId) ?? null) : null,
      paySetAt: r.paySetAt ? r.paySetAt.toISOString() : null,
      decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
      staffId: r.staffId,
      loginCreatedByStaffId: r.loginCreatedByStaffId,
      loginCreatedByName: r.loginCreatedByStaffId ? (names.get(r.loginCreatedByStaffId) ?? null) : null,
      loginCreatedAt: r.loginCreatedAt ? r.loginCreatedAt.toISOString() : null,
      // The login is made but the person has not finished the first sign-in yet: HR may give a new temporary password.
      waitingForFirstSignIn: r.staffId !== null && notSignedIn.has(r.staffId),
      paySet: r.paySet,
      // True once probation is confirmed and the CEO has not applied the confirmed pay yet.
      confirmedPayWaiting: waitingIds.has(r.id),
      confirmedPayAppliedAt: r.confirmedPayAppliedAt ? r.confirmedPayAppliedAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
    };
  }

  private async viewOne(r: JoinerRow) {
    return this.view(r, await this.names([r]), await this.waitingIds(), await this.notSignedInIds([r]));
  }

  /** Of these rows' logins, the people who have not finished their first sign-in yet ("Not signed in yet"). */
  private async notSignedInIds(rows: JoinerRow[]): Promise<Set<string>> {
    const ids = rows.flatMap((r) => (r.staffId ? [r.staffId] : []));
    if (!ids.length) return new Set();
    const found = await this.prisma.staff.findMany({ where: { id: { in: ids }, status: 'pending_invite' }, select: { id: true } });
    return new Set(found.map((f) => f.id));
  }

  /** Of these requests, the ids whose confirmed pay is waiting (see `pendingConfirmedPay`). */
  private async waitingIds(): Promise<Set<string>> {
    const { rows } = await pendingConfirmedPay(this.prisma, this.clock.now());
    return new Set(rows.map((r) => r.id));
  }

  /** CEO only (route): joiners whose probation is confirmed and whose confirmed pay is not applied yet. */
  async confirmedPayDue(actor: Actor) {
    this.assertActor(actor);
    const { rows, confirmedOn } = await pendingConfirmedPay(this.prisma, this.clock.now());
    const waiting = new Set(rows.map((r) => r.id));
    const names = await this.names(rows);
    return {
      total: rows.length,
      rows: rows.map((r) => {
        const on = confirmedOn.get(r.staffId as string) as Date;
        return { ...this.view(r, names, waiting), confirmedOn: day(on), suggestedMonth: istMonth(on) };
      }),
    };
  }

  /**
   * The CEO applies the confirmed pay once, from the month he picks. The claim (a timestamp) is taken first with a
   * compare-and-swap so two clicks cannot both go on; if the call dies before the salary row is written, the claim
   * goes stale after a few minutes and the joiner shows again (a salary row at the amount counts as applied).
   */
  async applyConfirmedPay(id: string, body: Record<string, unknown>, actor: Actor) {
    const input = body ?? {};
    onlyKeys(input, ['effectiveFromMonth']);
    const r = await this.prisma.hrJoinerRequest.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Joiner request not found');
    if (r.status !== JOINER_STATUS.loginCreated || !r.staffId || r.confirmedPaise === null) throw new ConflictException('This person has no confirmed pay waiting');
    const profile = await this.prisma.staffProfile.findUnique({ where: { staffId: r.staffId }, select: { confirmedOn: true } });
    if (!profile?.confirmedOn) throw new ConflictException('Probation is not confirmed yet');
    const now = this.clock.now();
    const pending = await pendingConfirmedPay(this.prisma, now, id);
    if (pending.rows.length !== 1) throw new ConflictException('The confirmed pay was already applied');
    if (typeof input.effectiveFromMonth !== 'string') throw new BadRequestException('Choose the month the confirmed pay starts from');
    const month = input.effectiveFromMonth;
    const claimed = await this.prisma.hrJoinerRequest.updateMany({ where: { id, confirmedPayAppliedAt: r.confirmedPayAppliedAt }, data: { confirmedPayAppliedAt: now, confirmedPayAppliedMonth: month } });
    if (claimed.count !== 1) throw new ConflictException('The confirmed pay was already applied');
    try {
      await this.payroll.setSalary(r.staffId, { monthlyPaise: r.confirmedPaise, effectiveFromMonth: month, note: 'Confirmed pay' }, { id: actor.id, role: actor.role });
    } catch (e) {
      await this.prisma.hrJoinerRequest.updateMany({ where: { id }, data: { confirmedPayAppliedAt: r.confirmedPayAppliedAt, confirmedPayAppliedMonth: r.confirmedPayAppliedMonth } });
      throw e;
    }
    await this.audit.log({ actorId: actor.id, action: 'hr.confirmed_pay_applied', entityType: 'HrJoinerRequest', entityCode: id, changedFields: ['confirmedPayAppliedAt', 'confirmedPayAppliedMonth'] });
    return { id, staffId: r.staffId, appliedMonth: month };
  }

  async list(actor: Actor, status?: string) {
    this.assertActor(actor);
    if (status !== undefined && !(JOINER_STATUSES as readonly string[]).includes(status)) throw new BadRequestException(`Status must be one of ${JOINER_STATUSES.join(', ')}`);
    const rows = await this.prisma.hrJoinerRequest.findMany({ where: { status }, orderBy: { createdAt: 'desc' }, take: MAX_JOINER_ROWS });
    const names = await this.names(rows);
    const waiting = await this.waitingIds();
    const notSignedIn = await this.notSignedInIds(rows);
    return { total: rows.length, rows: rows.map((r) => this.view(r, names, waiting, notSignedIn)) };
  }

  /** The people a joiner of this role can report to (the boss picker): Team Leads for agents, Managers for Team Leads and auditors, the CEO for Manager and Finance. */
  async bosses(role: string | undefined, actor: Actor) {
    this.assertActor(actor);
    if (!role || !mayMakeJoinerRole(role, actor.role)) throw new BadRequestException(`role must be one of ${joinerRolesFor(actor.role).join(', ')}`);
    const bossRole = BOSS_ROLE_FOR[role];
    const rows = await this.prisma.staff.findMany({
      where: { role: bossRole, status: { in: JOINER_BOSS_STATUSES } },
      select: { id: true, name: true, code: true, role: true },
      orderBy: { name: 'asc' },
      take: MAX_BOSSES,
    });
    return { role, bossRole, rows };
  }

  /** The boss named in the request: the new `reportsToId`, or the old `teamLeadId` the first screen sent. Must hold the role this joiner reports to. */
  private async resolveBoss(role: JoinerRole, input: Record<string, unknown>): Promise<string> {
    const reportsTo = given(input.reportsToId) ? input.reportsToId : undefined;
    const teamLead = given(input.teamLeadId) ? input.teamLeadId : undefined;
    if ((reportsTo !== undefined && typeof reportsTo !== 'string') || (teamLead !== undefined && typeof teamLead !== 'string')) throw new BadRequestException('Boss must be an id');
    if (reportsTo !== undefined && teamLead !== undefined && reportsTo !== teamLead) throw new BadRequestException('reportsToId and teamLeadId must be the same person');
    const bossId = (reportsTo ?? teamLead) as string | undefined;
    const bossRole = BOSS_ROLE_FOR[role];
    if (!bossId) throw new BadRequestException(`Pick who this joiner reports to (a ${bossRole.replace('_', ' ')})`);
    const boss = await this.prisma.staff.findFirst({ where: { id: bossId, role: bossRole, status: { in: JOINER_BOSS_STATUSES } }, select: { id: true } });
    if (!boss) throw new BadRequestException(`Unknown boss: a ${role.replace('_', ' ')} reports to a ${bossRole.replace('_', ' ')}`);
    return boss.id;
  }

  async request(body: Record<string, unknown>, actor: Actor, now: Date = new Date()) {
    this.assertActor(actor);
    const input = body ?? {};
    onlyKeys(input, ['candidateId', 'name', 'role', 'teamLeadId', 'reportsToId', 'email', 'joinedOn', 'probationPaise', 'confirmedPaise']);
    if (typeof input.joinedOn !== 'string' || !DAY.test(input.joinedOn)) throw new BadRequestException('Joining date must be a date like 2026-12-31');
    const joinedOn = new Date(`${input.joinedOn}T00:00:00.000Z`);
    if (Number.isNaN(joinedOn.getTime()) || day(joinedOn) !== input.joinedOn) throw new BadRequestException('Joining date is not a real date');

    let name: string;
    let role: string;
    let candidateId: string | null = null;
    if (given(input.candidateId)) {
      if (typeof input.candidateId !== 'string') throw new BadRequestException('Candidate must be an id');
      const candidate = await this.prisma.hrCandidate.findUnique({ where: { id: input.candidateId }, select: { id: true, name: true, role: true, stage: true } });
      if (!candidate) throw new NotFoundException('Candidate not found');
      if (candidate.stage !== 'offer_accepted') throw new ConflictException('Only a candidate who accepted the offer can be asked to join');
      const open = await this.prisma.hrJoinerRequest.findFirst({ where: { candidateId: candidate.id, status: { in: [...OPEN_JOINER_STATUSES] } }, select: { id: true } });
      if (open) throw new ConflictException('There is already a joiner request for this candidate');
      candidateId = candidate.id;
      name = candidate.name;
      role = candidate.role;
    } else {
      if (typeof input.name !== 'string' || input.name.trim().length < NAME_MIN || input.name.trim().length > NAME_MAX) throw new BadRequestException(`Name must be ${NAME_MIN} to ${NAME_MAX} characters`);
      name = input.name.trim();
      role = typeof input.role === 'string' ? input.role : '';
    }
    if (!mayMakeJoinerRole(role, actor.role)) throw new BadRequestException(`${actor.role === 'ceo' ? 'The CEO' : 'HR'} can make a login for: ${joinerRolesFor(actor.role).join(', ')}. CEO and HR accounts are made by the CEO`);

    let email: string | null = null;
    if (given(input.email)) {
      if (typeof input.email !== 'string' || !EMAIL.test(input.email.trim())) throw new BadRequestException('A valid email is needed');
      email = input.email.trim().toLowerCase();
    }
    const bossId = await this.resolveBoss(role, input);
    const teamLeadId = BOSS_ROLE_FOR[role] === 'team_lead' ? bossId : null;
    if (role === 'quality_auditor') {
      const other = await this.prisma.staff.findFirst({ where: { role: 'quality_auditor', reportsToId: bossId, status: { not: 'deactivated' } }, select: { id: true } });
      if (other) throw new ConflictException('This Manager already has a quality auditor. Only one per Manager');
    }

    let pay: { probationPaise: number; confirmedPaise: number } | null = null;
    if (given(input.probationPaise) || given(input.confirmedPaise)) {
      if (!joinerNeedsPay(role)) throw new BadRequestException('This role has no pay on the salary sheet');
      pay = assertPayPair(input.probationPaise, input.confirmedPaise);
    }

    const row = await this.prisma.hrJoinerRequest.create({
      data: {
        candidateId,
        name,
        role,
        teamLeadId,
        reportsToId: bossId,
        email,
        joinedOn,
        requestedByStaffId: actor.id,
        status: pay ? JOINER_STATUS.approved : JOINER_STATUS.requested,
        probationPaise: pay ? pay.probationPaise : null,
        confirmedPaise: pay ? pay.confirmedPaise : null,
        paySetByStaffId: pay ? actor.id : null,
        paySetAt: pay ? now : null,
        decidedByStaffId: pay ? actor.id : null,
        decidedAt: pay ? now : null,
      },
    });
    await this.audit.log({
      actorId: actor.id,
      action: 'hr.joiner_requested',
      entityType: 'HrJoinerRequest',
      entityCode: row.id,
      changedFields: pay ? ['role', 'joinedOn', 'reportsToId', 'probationPaise', 'confirmedPaise'] : ['role', 'joinedOn', 'reportsToId'],
    });
    return this.viewOne(row);
  }

  /** HR or the CEO sets or changes the probation pay and the confirmed pay (whole rupees, in paise); the last write wins, until the login is made. */
  async setPay(id: string, body: Record<string, unknown>, actor: Actor, now: Date = new Date()) {
    this.assertActor(actor);
    const input = body ?? {};
    onlyKeys(input, ['probationPaise', 'confirmedPaise']);
    const { probationPaise, confirmedPaise } = assertPayPair(input.probationPaise, input.confirmedPaise);
    const r = await this.prisma.hrJoinerRequest.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Joiner request not found');
    if (!OPEN_JOINER_STATUSES.includes(r.status)) throw new ConflictException('This request is already closed');
    if (!joinerNeedsPay(r.role)) throw new BadRequestException('This role has no pay on the salary sheet');
    const claimed = await this.prisma.hrJoinerRequest.updateMany({
      where: { id, status: { in: [...OPEN_JOINER_STATUSES] } },
      data: { status: JOINER_STATUS.approved, probationPaise, confirmedPaise, paySetByStaffId: actor.id, paySetAt: now, decidedByStaffId: actor.id, decidedAt: now },
    });
    if (claimed.count !== 1) throw new ConflictException('This request is already closed');
    await this.audit.log({ actorId: actor.id, action: 'hr.joiner_pay_set', entityType: 'HrJoinerRequest', entityCode: id, changedFields: ['status', 'probationPaise', 'confirmedPaise'] });
    return this.viewOne(await this.prisma.hrJoinerRequest.findUniqueOrThrow({ where: { id } }));
  }

  async reject(id: string, actor: Actor) {
    if (actor.role !== 'ceo') throw new ForbiddenException('Only the CEO can turn a joiner request down');
    return this.close(id, JOINER_STATUS.rejected, actor);
  }

  async cancel(id: string, actor: Actor) {
    this.assertActor(actor);
    return this.close(id, JOINER_STATUS.cancelled, actor);
  }

  private async close(id: string, to: typeof JOINER_STATUS.rejected | typeof JOINER_STATUS.cancelled, actor: Actor) {
    const r = await this.prisma.hrJoinerRequest.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Joiner request not found');
    this.assertMayHandle(r.role, actor);
    if (!OPEN_JOINER_STATUSES.includes(r.status)) throw new ConflictException('This request is already closed');
    const claimed = await this.prisma.hrJoinerRequest.updateMany({
      where: { id, status: { in: [...OPEN_JOINER_STATUSES] } },
      data: { status: to, decidedByStaffId: actor.id, decidedAt: new Date() },
    });
    if (claimed.count !== 1) throw new ConflictException('This request is already closed');
    await this.audit.log({ actorId: actor.id, action: `hr.joiner_${to}`, entityType: 'HrJoinerRequest', entityCode: id, changedFields: ['status'] });
    return this.viewOne(await this.prisma.hrJoinerRequest.findUniqueOrThrow({ where: { id } }));
  }

  /**
   * Makes the employee record, once ("Make employee record"; owner decision 15 Dec 2026: no login before the joining day).
   * The staff service runs on the caller's own authority (HR or the CEO), so the audit rows name the real person. The
   * Staff row is made as before (status pending_invite, a password nobody knows), but the temporary password it makes is
   * thrown away and never returned: HR gives the login on the joining day with "New temporary password". A role on the
   * salary sheet needs its pay set first; a quality auditor needs none.
   */
  async createLogin(id: string, actor: Actor, now: Date = new Date()) {
    this.assertActor(actor);
    const r = await this.prisma.hrJoinerRequest.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Joiner request not found');
    this.assertMayHandle(r.role, actor);
    if (r.status === JOINER_STATUS.loginCreated) throw new ConflictException('The login for this request was already created');
    if (!OPEN_JOINER_STATUSES.includes(r.status)) throw new ConflictException('This request is closed');
    const needsPay = joinerNeedsPay(r.role);
    if (needsPay && (r.status !== JOINER_STATUS.approved || r.probationPaise === null || r.confirmedPaise === null)) throw new ConflictException('Pay not set yet: enter the probation pay and the confirmed pay first');
    // Claim the request first so two clicks cannot make two logins.
    const claimed = await this.prisma.hrJoinerRequest.updateMany({
      // Also unchanged since it was read: a pay change made meanwhile (setPay leaves the status as it is) must not be lost.
      where: { id, status: r.status, updatedAt: r.updatedAt },
      data: { status: JOINER_STATUS.loginCreated, loginCreatedByStaffId: actor.id, loginCreatedAt: now },
    });
    if (claimed.count !== 1) throw new ConflictException('This request was just changed or its login was already created. Check the list and try again');

    const caller: JwtPayload = { sub: actor.id, role: actor.role, email: actor.email ?? null, code: actor.code ?? '' };
    let created;
    try {
      created = await this.staff.createStaff({ name: r.name, email: r.email ?? undefined, role: r.role, reportsToId: r.reportsToId ?? r.teamLeadId ?? undefined, joinedOn: day(r.joinedOn) }, caller, now);
    } catch (e) {
      // Nothing was made: put the request back so HR can fix the cause (for example a used email) and try again.
      await this.prisma.hrJoinerRequest.update({ where: { id }, data: { status: r.status, loginCreatedByStaffId: null, loginCreatedAt: null } });
      throw e;
    }
    // No login yet: drop the temporary password the staff service made, so nothing can sign in before the joining day.
    await this.prisma.staff.update({ where: { id: created.staff.id }, data: { tempPasswordHash: null, tempPasswordExpiresAt: null } });
    // A call agent keeps the track the candidate was interviewed on (Supply Hunter or Matchmaker).
    const trackRow = r.candidateId && r.role === 'call_agent' ? await this.prisma.hrCandidate.findUnique({ where: { id: r.candidateId }, select: { track: true } }) : null;
    // Owner decision 11 Dec 2026: every new joiner starts with the default probation end and notice (HR may change both).
    await this.prisma.staffProfile.upsert({
      where: { staffId: created.staff.id },
      create: { staffId: created.staff.id, probationEndsOn: probationEndFor(r.joinedOn), noticeDays: DEFAULT_NOTICE_DAYS, designation: designationForRole(r.role) ?? null, callTrack: trackRow?.track ?? null, updatedByStaffId: actor.id },
      update: {},
    });
    // Designation fills itself from the role (owner, 15 Dec 2026); HR can edit it. Only when it is empty, never over HR's words.
    const designation = designationForRole(r.role);
    if (designation) {
      await this.prisma.staffProfile.updateMany({ where: { staffId: created.staff.id, OR: [{ designation: null }, { designation: '' }] }, data: { designation } });
    }
    // The profile may already exist (the staff service makes it with the defaults), so the track is written on its own.
    if (trackRow?.track) await this.prisma.staffProfile.update({ where: { staffId: created.staff.id }, data: { callTrack: trackRow.track } });
    let paySet = false;
    if (needsPay && r.probationPaise !== null) {
      try {
        await this.payroll.setStartingSalary(created.staff.id, { monthlyPaise: r.probationPaise, effectiveFromMonth: istMonth(r.joinedOn), note: PAY_NOTE }, { id: actor.id, role: actor.role });
        paySet = true;
      } catch {
        // A frozen or locked month: the login stays made; the CEO sets the salary on the pay screen.
        paySet = false;
      }
    }
    await this.prisma.hrJoinerRequest.update({ where: { id }, data: { staffId: created.staff.id, paySet } });
    if (r.candidateId) {
      await this.prisma.hrCandidate.updateMany({ where: { id: r.candidateId, stage: 'offer_accepted' }, data: { stage: 'joined', joinedStaffId: created.staff.id, deleteAfter: null } });
    }
    await this.audit.log({ actorId: actor.id, action: 'hr.joiner_login_created', entityType: 'HrJoinerRequest', entityCode: id, changedFields: ['status', 'staffId', 'probationEndsOn', 'noticeDays'] });
    return {
      staff: { id: created.staff.id, code: created.staff.code, name: created.staff.name, role: created.staff.role },
      recordMade: true,
      paySet,
      payPending: needsPay && !paySet,
    };
  }

  /**
   * The temporary password for a joiner whose employee record is made but who has not signed in yet: the day-1 login
   * (also a new one when the first was lost or ran out after 72 hours). HR or the CEO, for the roles they may make logins for; never after the first sign-in
   * (then it is a reset, which stays with the Team Lead, Manager or CEO). Shown once, like the first one.
   */
  async newTempPassword(id: string, actor: Actor, now: Date = new Date()) {
    this.assertActor(actor);
    const r = await this.prisma.hrJoinerRequest.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Joiner request not found');
    this.assertMayHandle(r.role, actor);
    if (r.status !== JOINER_STATUS.loginCreated || !r.staffId) throw new ConflictException('Make the login first');
    const caller: JwtPayload = { sub: actor.id, role: actor.role, email: actor.email ?? null, code: actor.code ?? '' };
    const issued = await this.staff.issueNewJoinerTempPassword(r.staffId, caller, now);
    await this.audit.log({ actorId: actor.id, action: 'hr.joiner_temp_password', entityType: 'HrJoinerRequest', entityCode: id, changedFields: ['tempPassword'] });
    return {
      staff: { id: issued.staff.id, code: issued.staff.code, name: issued.staff.name, role: issued.staff.role },
      tempPassword: issued.tempPassword,
      tempPasswordExpiresAt: issued.tempPasswordExpiresAt,
      signIn: issued.signIn,
      paySet: r.paySet,
      payPending: false,
    };
  }
}

export type { JoinerRole };
