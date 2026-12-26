import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AnonymisationService } from '../../common/anonymisation/anonymisation.service';
import { AuditService } from '../../common/audit/audit.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { PrismaService } from '../../common/prisma/prisma.service';
import { DataRequestActor, DataRequestService, istDateKey, LONG_NUMBER } from '../data-request/data-request.service';
import { LIVE_VACANCY_STATUSES } from '../vacancy/live-vacancy-count';
import { CustomerRequestsService } from './customer-requests.service';

/** A person selected or working through Laboura: nothing says yet what is kept, so nothing is erased. */
const LIVE_PLACEMENT_STATUSES = ['awaiting_payment', 'confirmed', 'active'];
const LIVE_INTERVIEW_STATUSES = ['offered', 'confirmed'];
const OPEN_STATUSES = ['requested', 'in_progress'];
const DAY_MS = 24 * 60 * 60 * 1000;

const RECORD_SELECT = { select: { id: true, code: true, name: true, anonymisedAt: true } } as const;
const REQUEST_SELECT = {
  id: true, accountId: true, status: true, reason: true, proof: true, guaranteeRunning: true, refundLossAcknowledged: true,
  refundOwedAtRequest: true, dataRequestId: true, handledByStaffId: true, createdAt: true,
  account: {
    select: {
      id: true, phone: true, displayName: true,
      profiles: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true, kind: true, role: true, branchId: true, status: true, revokedAt: true,
          jobSeeker: RECORD_SELECT, referral: RECORD_SELECT, business: RECORD_SELECT,
        },
      },
    },
  },
} as const satisfies Prisma.CustomerDeletionRequestSelect;

type RequestRow = Prisma.CustomerDeletionRequestGetPayload<{ select: typeof REQUEST_SELECT }>;
type RecordKind = 'job_seeker' | 'business' | 'referral';

interface LinkedRecord {
  profileId: string;
  kind: RecordKind;
  /** owner, manager, hr, supervisor (business); self (others). */
  role: string;
  /** A business profile that is not the owner of the whole business. */
  staffMember: boolean;
  recordId: string;
  code: string;
  name: string;
  erasedAt: Date | null;
}

interface MoneyFlags {
  guaranteeRunning: boolean;
  refundOwed: boolean;
}

export interface DeletionDeskRow {
  id: string;
  /** requested, in_progress, done, refused */
  status: string;
  askedAt: string;
  ageDays: number;
  reason: string | null;
  proof: string;
  /** What the app saw when they asked, and whether they accepted losing the refund. */
  atRequest: { guaranteeRunning: boolean; refundOwed: boolean; refundLossAcknowledged: boolean };
  /** The same two now; null when they could not be worked out. */
  now: MoneyFlags | null;
  account: { id: string; name: string | null; phone: string | null };
  profiles: { id: string; kind: RecordKind; role: string; code: string; name: string; erasedAt: string | null; blockers: string[] }[];
  dataRequests: { id: string; code: string; status: string }[];
  handledBy: { id: string; name: string | null } | null;
  /** Records still to erase, and nothing in the way. */
  canErase: boolean;
  /** Why it cannot be closed as done yet (empty: it can). */
  doneBlockers: string[];
}

/**
 * The staff side of "Delete my account" (docs/customer-app-api.md §11). CEO only, like the register of
 * data requests (C-Privacy) it feeds: Start logs an erasure request (DR-) for each of the person's
 * records, Erase runs the one anonymise service every other erasure uses, and Done closes the app
 * account only once every record is erased. Where no rule says what to keep, the step is refused with
 * the reason; nothing is guessed. Every action is audited, without the person's details or the note.
 */
@Injectable()
export class CustomerDeletionDeskService {
  private readonly logger = new Logger(CustomerDeletionDeskService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: CustomerAuthClock,
    private readonly audit: AuditService,
    private readonly dataRequests: DataRequestService,
    private readonly anonymisation: AnonymisationService,
    private readonly requests: CustomerRequestsService,
  ) {}

  /** Open requests, oldest first. */
  async list(actor: DataRequestActor) {
    this.assertCeo(actor);
    const found = await this.prisma.customerDeletionRequest.findMany({
      where: { status: { in: OPEN_STATUSES } },
      orderBy: { createdAt: 'asc' },
      take: 200,
      select: REQUEST_SELECT,
    });
    const rows: DeletionDeskRow[] = [];
    for (const row of found) rows.push(await this.view(row));
    return {
      summary: { open: rows.length, waiting: rows.filter((r) => r.status === 'requested').length, inProgress: rows.filter((r) => r.status === 'in_progress').length },
      rows,
    };
  }

  /** Work starts: the person can no longer cancel in the app, and each record gets its DR- in the register. */
  async start(actor: DataRequestActor, id: string): Promise<DeletionDeskRow> {
    this.assertCeo(actor);
    const row = await this.load(id);
    // Conditional, so a cancel in the app at the same moment wins or loses cleanly.
    const claimed = await this.prisma.customerDeletionRequest.updateMany({
      where: { id: row.id, status: 'requested' },
      data: { status: 'in_progress', handledByStaffId: actor.id },
    });
    if (claimed.count !== 1) throw new ConflictException('This request is already started, closed or cancelled by the person');
    const codes: string[] = [];
    try {
      let firstId: string | null = null;
      for (const record of this.records(row)) {
        // A team member's request is not a request to erase the whole business.
        if (record.erasedAt || record.staffMember) continue;
        const dataRequest = await this.openDataRequest(actor, record, row.createdAt);
        codes.push(dataRequest.code);
        firstId ??= dataRequest.id;
      }
      if (firstId) await this.prisma.customerDeletionRequest.update({ where: { id: row.id }, data: { dataRequestId: firstId } });
    } catch (error) {
      // Not started after all: the next Start picks up any DR- already logged.
      await this.prisma.customerDeletionRequest.updateMany({
        where: { id: row.id, status: 'in_progress' },
        data: { status: 'requested', handledByStaffId: null },
      });
      throw error;
    }
    await this.audit.log({
      actorId: actor.id, action: 'customer.deletion_started', entityType: 'customer_account', entityCode: row.accountId,
      before: { status: 'requested' }, after: { status: 'in_progress', dataRequests: codes }, changedFields: ['status', 'dataRequestId', 'handledByStaffId'],
    });
    return this.view(await this.load(id));
  }

  /** Erases (anonymises) every record of the person, or none: all the checks run first. */
  async erase(actor: DataRequestActor, id: string): Promise<DeletionDeskRow> {
    this.assertCeo(actor);
    const row = await this.loadInProgress(id);
    const waiting = this.records(row).filter((r) => !r.erasedAt);
    if (!waiting.length) throw new ConflictException('There is no record left to erase. Close the request as done.');
    const flags = await this.moneyFlags(row.accountId);
    const blockers: string[] = [];
    for (const record of waiting) blockers.push(...(await this.blockers(row, record, flags)));
    if (blockers.length) throw new ConflictException(`Not erased. ${blockers.join(' ')}`);
    const erased: string[] = [];
    for (const record of waiting) {
      // The same service, reason and audit row as POST /job-seekers/:id/erase and /businesses/:id/erase.
      await this.anonymisation.anonymise(record.kind, record.recordId, 'DPDP erasure request', actor.id);
      await this.prisma.customerProfile.updateMany({
        where: { id: record.profileId, status: 'active' },
        data: { status: 'revoked', revokedAt: this.clock.now() },
      });
      erased.push(record.code);
    }
    await this.audit.log({
      actorId: actor.id, action: 'customer.deletion_records_erased', entityType: 'customer_account', entityCode: row.accountId,
      after: { records: erased }, changedFields: ['profiles'],
    });
    return this.view(await this.load(id));
  }

  /** done (every record erased, the app account closed) or refused (nothing erased, the account opens again). */
  async close(actor: DataRequestActor, id: string, dto: { outcome?: unknown; outcomeNote?: unknown }): Promise<{ id: string; status: string }> {
    this.assertCeo(actor);
    const outcome = dto?.outcome === 'done' ? 'done' : dto?.outcome === 'refused' ? 'refused' : null;
    if (!outcome) throw new BadRequestException('Outcome must be done or refused');
    const note = this.note(dto.outcomeNote);
    const row = await this.loadInProgress(id);
    const records = this.records(row);
    if (outcome === 'done') {
      const blockers = await this.doneBlockers(row, records, await this.moneyFlags(row.accountId));
      if (blockers.length) throw new ConflictException(`Not closed. ${blockers.join(' ')}`);
    } else if (records.some((r) => r.erasedAt)) {
      throw new ConflictException('A record is already erased, so this request can no longer be refused. Erase the rest and close it as done.');
    }

    // The register first: if the next step fails, this request is still open and closing it again picks up from there.
    for (const dataRequest of await this.linkedDataRequests(row, records)) {
      if (dataRequest.status !== 'closed') await this.dataRequests.close(actor, dataRequest.id, { outcome, outcomeNote: note });
    }
    const now = this.clock.now();
    if (outcome === 'done') await this.closeAccount(row, actor.id, note, now);
    else await this.reopenAccount(row, actor.id, note, now);
    await this.audit.log({
      actorId: actor.id, action: outcome === 'done' ? 'customer.deletion_done' : 'customer.deletion_refused',
      entityType: 'customer_account', entityCode: row.accountId,
      before: { status: 'in_progress' }, after: { status: outcome, accountStatus: outcome === 'done' ? 'deleted' : 'active' },
      changedFields: ['status', 'outcomeNote', 'handledAt', 'accountStatus'],
    });
    return { id: row.id, status: outcome };
  }

  // ─── Closing ──────────────────────────────────────────────────────────

  /**
   * The app account itself: no personal data, no way to sign in, every phone signed out. The mobile's
   * identity goes, so the number can sign up again as a new person (§11). "A worker left" reports and
   * partners' leads stay without the account (§7.3b, §8.2).
   */
  private async closeAccount(row: RequestRow, staffId: string, note: string, now: Date): Promise<void> {
    const accountId = row.accountId;
    await this.prisma.$transaction(async (tx) => {
      const closed = await tx.customerDeletionRequest.updateMany({
        where: { id: row.id, status: 'in_progress' },
        data: { status: 'done', handledByStaffId: staffId, handledAt: now, outcomeNote: note },
      });
      if (closed.count !== 1) throw new ConflictException('This request was closed by someone else');
      await tx.customerIdentity.deleteMany({ where: { accountId } });
      await tx.customerSession.updateMany({ where: { accountId, revokedAt: null }, data: { revokedAt: now, endedReason: 'deleted' } });
      await tx.customerDevice.updateMany({ where: { accountId }, data: { pushToken: null, pushTokenUpdatedAt: now, revokedAt: now } });
      await tx.customerProfile.updateMany({ where: { accountId, status: 'active' }, data: { status: 'revoked', revokedAt: now } });
      await tx.customerWorkerLeftReport.updateMany({ where: { accountId }, data: { accountId: null } });
      await tx.customerReferralLead.updateMany({ where: { accountId }, data: { accountId: null } });
      await tx.customerAccount.update({
        where: { id: accountId },
        data: {
          status: 'deleted', deletedAt: now, phone: null, phoneVerifiedAt: null, email: null, displayName: null, lastProfileId: null,
          pinHash: null, pinSetAt: null, pinFailedAttempts: 0, pinLockedUntil: null, pinLockCount: 0, pinSetupAllowedUntil: null,
        },
      });
    });
  }

  /** Refused: the account works again, as after a cancel in the app. */
  private async reopenAccount(row: RequestRow, staffId: string, note: string, now: Date): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const closed = await tx.customerDeletionRequest.updateMany({
        where: { id: row.id, status: 'in_progress' },
        data: { status: 'refused', handledByStaffId: staffId, handledAt: now, outcomeNote: note },
      });
      if (closed.count !== 1) throw new ConflictException('This request was closed by someone else');
      await tx.customerAccount.updateMany({ where: { id: row.accountId, status: 'deletion_requested' }, data: { status: 'active' } });
    });
  }

  // ─── What stands in the way ───────────────────────────────────────────

  private async blockers(row: RequestRow, record: LinkedRecord, flags: MoneyFlags | null): Promise<string[]> {
    if (record.erasedAt) return [];
    const { code, recordId } = record;
    if (record.kind === 'business') {
      if (record.staffMember) return [`${code}: this person works for the business in the app and is not its owner, so erasing the business is not what they asked. There is no rule for this yet.`];
      const others = await this.prisma.customerProfile.count({ where: { businessId: recordId, status: 'active', accountId: { not: row.accountId } } });
      if (others) return [`${code}: other people use this business in the app too. There is no rule for this yet.`];
    }
    const out: string[] = [];
    if (record.kind === 'job_seeker') {
      if (!flags) out.push(`${code}: could not check if a refund is owed. Try again.`);
      else if (flags.refundOwed) out.push(`${code}: a refund is still owed. It is paid first, then the account is deleted.`);
      else if (flags.guaranteeRunning && !row.refundLossAcknowledged) out.push(`${code}: the refund guarantee is running and the person has not confirmed that deleting ends it.`);
    }
    if (record.kind !== 'referral') {
      const subject = record.kind === 'job_seeker' ? { jobSeekerId: recordId } : { businessId: recordId };
      const [placements, interviews] = await Promise.all([
        this.prisma.placement.count({ where: { ...subject, status: { in: LIVE_PLACEMENT_STATUSES } } }),
        this.prisma.interview.count({ where: { ...subject, status: { in: LIVE_INTERVIEW_STATUSES } } }),
      ]);
      if (placements) out.push(`${code}: has a live placement. There is no rule yet on what to keep, so this waits until the placement ends.`);
      if (interviews) out.push(`${code}: has an open interview. Cancel it or record its result first.`);
    }
    if (record.kind === 'business') {
      const vacancies = await this.prisma.vacancy.count({ where: { businessId: recordId, status: { in: LIVE_VACANCY_STATUSES } } });
      if (vacancies) out.push(`${code}: has an open vacancy. Close it first.`);
    }
    // The anonymise service's own refusals: an open claim, a bypass flag, unpaid money.
    const check = await this.anonymisation.canAnonymise(record.kind, recordId);
    if (!check.allowed) out.push(`${code}: ${check.reason ?? 'cannot be erased now'}.`);
    return out;
  }

  private async doneBlockers(row: RequestRow, records: LinkedRecord[], flags: MoneyFlags | null): Promise<string[]> {
    const out: string[] = [];
    const left = records.filter((r) => !r.erasedAt).map((r) => r.code);
    if (left.length) out.push(`Erase first: ${left.join(', ')}.`);
    if (!flags) out.push('Could not check if a refund is owed. Try again.');
    else if (flags.refundOwed) out.push('A refund is still owed. It is paid first, then the account is deleted.');
    if (row.dataRequestId) {
      const logged = await this.prisma.dataRequest.findUnique({ where: { id: row.dataRequestId }, select: { code: true, status: true, subjectId: true, subjectCode: true } });
      if (logged && logged.status !== 'closed' && !records.some((r) => r.recordId === logged.subjectId)) {
        out.push(`${logged.subjectCode} is no longer linked to this account. Check whose record it is and close ${logged.code} in the register first.`);
      }
    }
    return out;
  }

  /** Worked out now by the code the app itself asks (GET /me/deletion). */
  private async moneyFlags(accountId: string): Promise<MoneyFlags | null> {
    try {
      const info = await this.requests.deletionInfo(accountId);
      return { guaranteeRunning: info.guaranteeRunning, refundOwed: info.refundOwed };
    } catch (error) {
      this.logger.warn(`Refund check for a deletion request failed: ${(error as Error).message}`);
      return null;
    }
  }

  // ─── Reading ──────────────────────────────────────────────────────────

  private async load(id: string): Promise<RequestRow> {
    const row = await this.prisma.customerDeletionRequest.findUnique({ where: { id }, select: REQUEST_SELECT });
    if (!row) throw new NotFoundException('Deletion request not found');
    return row;
  }

  private async loadInProgress(id: string): Promise<RequestRow> {
    const row = await this.load(id);
    if (row.status === 'requested') throw new ConflictException('Start this request first');
    if (row.status !== 'in_progress') throw new ConflictException('This request is already closed or was cancelled by the person');
    return row;
  }

  /**
   * The person's records: every active link, plus a link that ended after they asked because the record
   * was erased (the app cuts an erased record off by itself). A link that ended for another reason, like
   * a corrected number, is no longer theirs.
   */
  private records(row: RequestRow): LinkedRecord[] {
    const out: LinkedRecord[] = [];
    for (const p of row.account.profiles) {
      const record = p.jobSeeker ?? p.referral ?? p.business;
      if (!record) continue;
      const erasedAfterAsking = Boolean(record.anonymisedAt && p.revokedAt && p.revokedAt.getTime() >= row.createdAt.getTime());
      if (p.status !== 'active' && !erasedAfterAsking) continue;
      const kind: RecordKind = p.jobSeeker ? 'job_seeker' : p.referral ? 'referral' : 'business';
      out.push({
        profileId: p.id, kind, role: p.role, staffMember: kind === 'business' && (p.role !== 'owner' || Boolean(p.branchId)),
        recordId: record.id, code: record.code, name: record.name, erasedAt: record.anonymisedAt,
      });
    }
    return out;
  }

  private async linkedDataRequests(row: RequestRow, records: LinkedRecord[]) {
    const or: Prisma.DataRequestWhereInput[] = records
      .filter((r) => !r.staffMember)
      .map((r) => ({ subjectType: r.kind, subjectId: r.recordId, status: { not: 'closed' } }));
    if (row.dataRequestId) or.push({ id: row.dataRequestId });
    if (!or.length) return [];
    return this.prisma.dataRequest.findMany({
      where: { kind: 'erasure', OR: or },
      orderBy: { createdAt: 'asc' },
      select: { id: true, code: true, status: true },
    });
  }

  /** The record's open erasure request in the register, or a new one, marked in progress. */
  private async openDataRequest(actor: DataRequestActor, record: LinkedRecord, askedAt: Date): Promise<{ id: string; code: string }> {
    const existing = await this.prisma.dataRequest.findFirst({
      where: { kind: 'erasure', subjectType: record.kind, subjectId: record.recordId, status: { not: 'closed' } },
      select: { id: true, code: true, status: true },
    });
    const dataRequest = existing ?? await this.dataRequests.create(actor, {
      kind: 'erasure', subjectCode: record.code, receivedOn: istDateKey(askedAt), details: 'Asked in the Laboura app: delete my account',
    });
    if (dataRequest.status === 'open') await this.dataRequests.update(actor, dataRequest.id, { status: 'in_progress' });
    return { id: dataRequest.id, code: dataRequest.code };
  }

  private async view(row: RequestRow): Promise<DeletionDeskRow> {
    const records = this.records(row);
    const [flags, dataRequests, staff] = await Promise.all([
      this.moneyFlags(row.accountId),
      this.linkedDataRequests(row, records),
      row.handledByStaffId ? this.prisma.staff.findUnique({ where: { id: row.handledByStaffId }, select: { id: true, name: true } }) : null,
    ]);
    const profiles: DeletionDeskRow['profiles'] = [];
    for (const r of records) {
      profiles.push({
        id: r.profileId, kind: r.kind, role: r.role, code: r.code, name: r.name, erasedAt: r.erasedAt ? r.erasedAt.toISOString() : null,
        blockers: await this.blockers(row, r, flags),
      });
    }
    const waiting = profiles.filter((p) => !p.erasedAt);
    return {
      id: row.id,
      status: row.status,
      askedAt: row.createdAt.toISOString(),
      ageDays: Math.max(0, Math.floor((this.clock.now().getTime() - row.createdAt.getTime()) / DAY_MS)),
      reason: row.reason,
      proof: row.proof,
      atRequest: { guaranteeRunning: row.guaranteeRunning, refundOwed: row.refundOwedAtRequest, refundLossAcknowledged: row.refundLossAcknowledged },
      now: flags,
      account: { id: row.account.id, name: row.account.displayName, phone: row.account.phone },
      profiles,
      dataRequests,
      handledBy: row.handledByStaffId ? { id: row.handledByStaffId, name: staff?.name ?? null } : null,
      canErase: row.status === 'in_progress' && waiting.length > 0 && waiting.every((p) => !p.blockers.length),
      doneBlockers: row.status === 'in_progress' ? await this.doneBlockers(row, records, flags) : ['Start this request first.'],
    };
  }

  private note(value: unknown): string {
    const text = typeof value === 'string' ? value.trim() : '';
    if (!text) throw new BadRequestException('Write what was done or why it is refused (the note)');
    if (text.length > 1000) throw new BadRequestException('The note is too long (at most 1000 characters)');
    if (LONG_NUMBER.test(text)) throw new BadRequestException('Leave out phone, Aadhaar and account numbers: name the person by their JS-, BZ- or RF- code');
    return text;
  }

  private assertCeo(actor: DataRequestActor): void {
    if (actor.role !== 'ceo') throw new ForbiddenException('Only the CEO handles data requests');
  }
}
