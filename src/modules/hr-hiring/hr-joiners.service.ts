import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';
import { DEFAULT_NOTICE_DAYS, probationEndFor } from '../hr/hr-defaults';
import { HrClock } from '../hr-letters/hr-clock';
import { PayrollService } from '../finance/payroll.service';
import { StaffService } from '../staff/staff.service';
import { JOINER_ROLES, JOINER_STATUSES, assertPayPair, istMonth, JoinerRole } from './joiner-rules';

export interface Actor {
  id: string;
  role: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function onlyKeys(input: Record<string, unknown>, allowed: readonly string[]) {
  const unknown = Object.keys(input).filter((k) => !allowed.includes(k));
  if (unknown.length) throw new BadRequestException(`Cannot set: ${unknown.join(', ')}`);
}

function day(value: Date): string {
  return value.toISOString().slice(0, 10);
}

interface JoinerRow {
  id: string;
  candidateId: string | null;
  name: string;
  role: string;
  teamLeadId: string | null;
  email: string | null;
  joinedOn: Date;
  status: string;
  probationPaise: number | null;
  confirmedPaise: number | null;
  decidedAt: Date | null;
  staffId: string | null;
  loginCreatedAt: Date | null;
  paySet: boolean;
  confirmedPayAppliedAt: Date | null;
  confirmedPayAppliedMonth: string | null;
  createdAt: Date;
}

/**
 * "Create login" for HR (10 Dec 2026). HR raises a joiner request, the CEO approves it with the probation pay and
 * the confirmed pay (only the CEO sets pay), and HR then creates the login once. The login itself is made by the
 * normal staff service on the approving CEO's authority, so every rule of the staff screen still applies; HR can
 * only ask for roles that HR hires (call agent, field agent, team lead). The audit rows hold field names only.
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

  /** HR never sees an amount: only whether the CEO has set the pay. */
  private view(r: JoinerRow, actor: Actor, confirmedStaffIds: ReadonlySet<string> = new Set()) {
    const base = {
      id: r.id,
      candidateId: r.candidateId,
      name: r.name,
      role: r.role,
      teamLeadId: r.teamLeadId,
      email: r.email,
      joinedOn: day(r.joinedOn),
      status: r.status,
      payApproved: r.probationPaise !== null && r.confirmedPaise !== null,
      decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
      staffId: r.staffId,
      loginCreatedAt: r.loginCreatedAt ? r.loginCreatedAt.toISOString() : null,
      paySet: r.paySet,
      // Only a yes or no: HR never sees the amount. True once probation is confirmed and the CEO has not applied the confirmed pay.
      confirmedPayWaiting: r.status === 'login_created' && r.staffId !== null && r.confirmedPaise !== null && r.confirmedPayAppliedAt === null && confirmedStaffIds.has(r.staffId),
      confirmedPayAppliedAt: r.confirmedPayAppliedAt ? r.confirmedPayAppliedAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
    };
    return actor.role === 'ceo' ? { ...base, probationPaise: r.probationPaise, confirmedPaise: r.confirmedPaise } : base;
  }

  /** Of these staff ids, the ones whose probation is confirmed (StaffProfile.confirmedOn set). */
  private async confirmedStaffIds(ids: (string | null)[]): Promise<Set<string>> {
    const wanted = ids.filter((i): i is string => Boolean(i));
    if (wanted.length === 0) return new Set();
    const rows = await this.prisma.staffProfile.findMany({ where: { staffId: { in: wanted }, confirmedOn: { not: null } }, select: { staffId: true } });
    return new Set(rows.map((r) => r.staffId));
  }

  /** CEO only (route): joiners whose probation is confirmed and whose confirmed pay is not applied yet. */
  async confirmedPayDue(actor: Actor) {
    const rows = await this.prisma.hrJoinerRequest.findMany({ where: { status: 'login_created', staffId: { not: null }, confirmedPaise: { not: null }, confirmedPayAppliedAt: null }, orderBy: { createdAt: 'asc' }, take: 300 });
    const profiles = await this.prisma.staffProfile.findMany({ where: { staffId: { in: rows.map((r) => r.staffId).filter((i): i is string => Boolean(i)) }, confirmedOn: { not: null } }, select: { staffId: true, confirmedOn: true } });
    const confirmedOn = new Map(profiles.map((p) => [p.staffId, p.confirmedOn]));
    const due = rows.filter((r) => r.staffId && confirmedOn.has(r.staffId));
    return { total: due.length, rows: due.map((r) => ({ ...this.view(r, actor, new Set(confirmedOn.keys())), confirmedOn: day(confirmedOn.get(r.staffId as string) as Date), suggestedMonth: istMonth(confirmedOn.get(r.staffId as string) as Date) })) };
  }

  /** The CEO applies the confirmed pay once, from the month he picks. Claim first so two clicks cannot do it twice. */
  async applyConfirmedPay(id: string, body: Record<string, unknown>, actor: Actor) {
    const input = body ?? {};
    onlyKeys(input, ['effectiveFromMonth']);
    const r = await this.prisma.hrJoinerRequest.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Joiner request not found');
    if (r.status !== 'login_created' || !r.staffId || r.confirmedPaise === null) throw new ConflictException('This person has no confirmed pay waiting');
    if (r.confirmedPayAppliedAt) throw new ConflictException('The confirmed pay was already applied');
    const profile = await this.prisma.staffProfile.findUnique({ where: { staffId: r.staffId }, select: { confirmedOn: true } });
    if (!profile?.confirmedOn) throw new ConflictException('Probation is not confirmed yet');
    if (typeof input.effectiveFromMonth !== 'string') throw new BadRequestException('Choose the month the confirmed pay starts from');
    const month = input.effectiveFromMonth;
    const now = this.clock.now();
    const claimed = await this.prisma.hrJoinerRequest.updateMany({ where: { id, confirmedPayAppliedAt: null }, data: { confirmedPayAppliedAt: now, confirmedPayAppliedMonth: month } });
    if (claimed.count !== 1) throw new ConflictException('The confirmed pay was already applied');
    try {
      await this.payroll.setSalary(r.staffId, { monthlyPaise: r.confirmedPaise, effectiveFromMonth: month, note: 'Confirmed pay' }, { id: actor.id, role: actor.role });
    } catch (e) {
      await this.prisma.hrJoinerRequest.updateMany({ where: { id }, data: { confirmedPayAppliedAt: null, confirmedPayAppliedMonth: null } });
      throw e;
    }
    await this.audit.log({ actorId: actor.id, action: 'hr.confirmed_pay_applied', entityType: 'HrJoinerRequest', entityCode: id, changedFields: ['confirmedPayAppliedAt', 'confirmedPayAppliedMonth'] });
    return { id, staffId: r.staffId, appliedMonth: month };
  }

  async list(actor: Actor, status?: string) {
    if (status !== undefined && !(JOINER_STATUSES as readonly string[]).includes(status)) throw new BadRequestException(`Status must be one of ${JOINER_STATUSES.join(', ')}`);
    const rows = await this.prisma.hrJoinerRequest.findMany({ where: { status }, orderBy: { createdAt: 'desc' }, take: 300 });
    const confirmed = await this.confirmedStaffIds(rows.map((r) => r.staffId));
    return { total: rows.length, rows: rows.map((r) => this.view(r, actor, confirmed)) };
  }

  async request(body: Record<string, unknown>, actor: Actor) {
    const input = body ?? {};
    onlyKeys(input, ['candidateId', 'name', 'role', 'teamLeadId', 'email', 'joinedOn']);
    if (typeof input.joinedOn !== 'string' || !DAY.test(input.joinedOn)) throw new BadRequestException('Joining date must be a date like 2026-12-31');
    const joinedOn = new Date(`${input.joinedOn}T00:00:00.000Z`);
    if (Number.isNaN(joinedOn.getTime()) || day(joinedOn) !== input.joinedOn) throw new BadRequestException('Joining date is not a real date');

    let name: string;
    let role: string;
    let candidateId: string | null = null;
    if (input.candidateId !== undefined && input.candidateId !== null && input.candidateId !== '') {
      if (typeof input.candidateId !== 'string') throw new BadRequestException('Candidate must be an id');
      const candidate = await this.prisma.hrCandidate.findUnique({ where: { id: input.candidateId }, select: { id: true, name: true, role: true, stage: true } });
      if (!candidate) throw new NotFoundException('Candidate not found');
      if (candidate.stage !== 'offer_accepted') throw new ConflictException('Only a candidate who accepted the offer can be asked to join');
      const open = await this.prisma.hrJoinerRequest.findFirst({ where: { candidateId: candidate.id, status: { in: ['requested', 'approved'] } }, select: { id: true } });
      if (open) throw new ConflictException('There is already a joiner request for this candidate');
      candidateId = candidate.id;
      name = candidate.name;
      role = candidate.role;
    } else {
      if (typeof input.name !== 'string' || input.name.trim().length < 2 || input.name.trim().length > 80) throw new BadRequestException('Name must be 2 to 80 characters');
      name = input.name.trim();
      role = typeof input.role === 'string' ? input.role : '';
    }
    if (!(JOINER_ROLES as readonly string[]).includes(role)) throw new BadRequestException(`HR can ask for a login for: ${JOINER_ROLES.join(', ')}. Other roles are added by the CEO`);

    let email: string | null = null;
    if (input.email !== undefined && input.email !== null && input.email !== '') {
      if (typeof input.email !== 'string' || !EMAIL.test(input.email.trim())) throw new BadRequestException('A valid email is needed');
      email = input.email.trim().toLowerCase();
    }
    let teamLeadId: string | null = null;
    if (input.teamLeadId !== undefined && input.teamLeadId !== null && input.teamLeadId !== '') {
      if (typeof input.teamLeadId !== 'string') throw new BadRequestException('Team lead must be an id');
      const lead = await this.prisma.staff.findFirst({ where: { id: input.teamLeadId, role: 'team_lead', status: { not: 'deactivated' } }, select: { id: true } });
      if (!lead) throw new BadRequestException('Unknown team lead');
      teamLeadId = lead.id;
    }
    if ((role === 'call_agent' || role === 'field_agent') && !teamLeadId) throw new BadRequestException('Pick the team lead this agent reports to');
    if (role === 'team_lead' && teamLeadId) throw new BadRequestException('A team lead does not have a team lead');

    const row = await this.prisma.hrJoinerRequest.create({ data: { candidateId, name, role, teamLeadId, email, joinedOn, requestedByStaffId: actor.id } });
    await this.audit.log({ actorId: actor.id, action: 'hr.joiner_requested', entityType: 'HrJoinerRequest', entityCode: row.id, changedFields: ['role', 'joinedOn'] });
    return this.view(row, actor);
  }

  /** CEO only: sets the probation pay and the confirmed pay (whole rupees, in paise). */
  async approve(id: string, body: Record<string, unknown>, actor: Actor) {
    if (actor.role !== 'ceo') throw new ForbiddenException('Only the CEO approves a joiner and sets the pay');
    const input = body ?? {};
    onlyKeys(input, ['probationPaise', 'confirmedPaise']);
    const { probationPaise, confirmedPaise } = assertPayPair(input.probationPaise, input.confirmedPaise);
    const r = await this.prisma.hrJoinerRequest.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Joiner request not found');
    if (r.status !== 'requested' && r.status !== 'approved') throw new ConflictException('This request is already closed');
    const row = await this.prisma.hrJoinerRequest.update({ where: { id }, data: { status: 'approved', probationPaise, confirmedPaise, decidedByStaffId: actor.id, decidedAt: new Date() } });
    await this.audit.log({ actorId: actor.id, action: 'hr.joiner_approved', entityType: 'HrJoinerRequest', entityCode: id, changedFields: ['status', 'probationPaise', 'confirmedPaise'] });
    return this.view(row, actor);
  }

  async reject(id: string, actor: Actor) {
    if (actor.role !== 'ceo') throw new ForbiddenException('Only the CEO can turn a joiner request down');
    return this.close(id, 'rejected', actor);
  }

  async cancel(id: string, actor: Actor) {
    return this.close(id, 'cancelled', actor);
  }

  private async close(id: string, to: 'rejected' | 'cancelled', actor: Actor) {
    const r = await this.prisma.hrJoinerRequest.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Joiner request not found');
    if (r.status !== 'requested' && r.status !== 'approved') throw new ConflictException('This request is already closed');
    const row = await this.prisma.hrJoinerRequest.update({ where: { id }, data: { status: to, decidedByStaffId: actor.id, decidedAt: new Date() } });
    await this.audit.log({ actorId: actor.id, action: `hr.joiner_${to}`, entityType: 'HrJoinerRequest', entityCode: id, changedFields: ['status'] });
    return this.view(row, actor);
  }

  /**
   * Makes the login, once, for an approved request. The staff service runs on the approving CEO's authority (the CEO
   * approved this exact person, role and pay); the temporary password comes back here and is shown once.
   */
  async createLogin(id: string, actor: Actor, now: Date = new Date()) {
    const r = await this.prisma.hrJoinerRequest.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Joiner request not found');
    if (r.status === 'login_created') throw new ConflictException('The login for this request was already created');
    if (r.status !== 'approved' || r.probationPaise === null || r.confirmedPaise === null || !r.decidedByStaffId) throw new ConflictException('The CEO has not approved this joiner yet');
    const approver = await this.prisma.staff.findFirst({ where: { id: r.decidedByStaffId, role: 'ceo', status: { not: 'deactivated' } }, select: { id: true, role: true, email: true, code: true } });
    if (!approver) throw new ConflictException('The approving CEO account is no longer active. Ask the CEO to approve again');
    // Claim the request first so two clicks cannot make two logins.
    const claimed = await this.prisma.hrJoinerRequest.updateMany({ where: { id, status: 'approved' }, data: { status: 'login_created', loginCreatedByStaffId: actor.id, loginCreatedAt: now } });
    if (claimed.count !== 1) throw new ConflictException('The login for this request was already created');

    const ceo: JwtPayload = { sub: approver.id, role: 'ceo', email: approver.email, code: approver.code };
    let created;
    try {
      created = await this.staff.createStaff({ name: r.name, email: r.email ?? undefined, role: r.role, teamLeadId: r.teamLeadId ?? undefined, joinedOn: day(r.joinedOn) }, ceo, now);
    } catch (e) {
      // Nothing was made: put the request back so HR can fix the cause (for example a used email) and try again.
      await this.prisma.hrJoinerRequest.update({ where: { id }, data: { status: 'approved', loginCreatedByStaffId: null, loginCreatedAt: null } });
      throw e;
    }
    // Owner decision 11 Dec 2026: every new joiner starts with the default probation end and notice (HR may change both).
    await this.prisma.staffProfile.upsert({
      where: { staffId: created.staff.id },
      create: { staffId: created.staff.id, probationEndsOn: probationEndFor(r.joinedOn), noticeDays: DEFAULT_NOTICE_DAYS, updatedByStaffId: actor.id },
      update: {},
    });
    let paySet = false;
    try {
      await this.payroll.setSalary(created.staff.id, { monthlyPaise: r.probationPaise, effectiveFromMonth: istMonth(r.joinedOn), note: 'Probation pay' }, { id: approver.id, role: 'ceo' });
      paySet = true;
    } catch {
      paySet = false;
    }
    await this.prisma.hrJoinerRequest.update({ where: { id }, data: { staffId: created.staff.id, paySet } });
    if (r.candidateId) {
      await this.prisma.hrCandidate.updateMany({ where: { id: r.candidateId, stage: 'offer_accepted' }, data: { stage: 'joined', joinedStaffId: created.staff.id, deleteAfter: null } });
    }
    await this.audit.log({ actorId: actor.id, action: 'hr.joiner_login_created', entityType: 'HrJoinerRequest', entityCode: id, changedFields: ['status', 'staffId', 'probationEndsOn', 'noticeDays'] });
    return {
      staff: { id: created.staff.id, code: created.staff.code, name: created.staff.name, role: created.staff.role },
      tempPassword: created.tempPassword,
      tempPasswordExpiresAt: created.tempPasswordExpiresAt,
      signIn: created.signIn,
      paySet: actor.role === 'ceo' ? paySet : undefined,
      payPending: !paySet,
    };
  }
}

export type { JoinerRole };
