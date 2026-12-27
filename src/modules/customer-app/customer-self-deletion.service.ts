import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AnonymisationService } from '../../common/anonymisation/anonymisation.service';
import { AuditService } from '../../common/audit/audit.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { CUSTOMER_ERROR_CODES, CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CustomerSignInService } from '../customer-account/customer-sign-in.service';
import { DataRequestService, istDateKey, SYSTEM_DATA_REQUEST_ACTOR } from '../data-request/data-request.service';
import { notificationLink } from '../notification/notification.constants';
import { NotificationService } from '../notification/notification.service';
import { closeCustomerAccount, LinkedRecord, linkedRecords, PROFILE_SELECT } from './customer-account-closure';
import { CustomerRequestsService, KEPT_BY_LAW } from './customer-requests.service';

const NOTE = "Erased at once at the person's own request in the app.";

export type DeleteNowResult =
  | { status: 'done'; keptByLaw: string[] }
  | { status: 'in_progress' };

/**
 * "Delete now" in the app (POST /me/deletion/now, docs/customer-app-api.md §11): when nothing stands in the way, the
 * account is deleted at once, with the same checks, the same erase and the same closing as the CEO's desk. Every
 * check runs before anything is used up or erased. If a step fails once work has started, the request stays
 * `in_progress` on the desk, which finishes it. Payments, invoices and permission records are never removed.
 */
@Injectable()
export class CustomerSelfDeletionService {
  private readonly logger = new Logger(CustomerSelfDeletionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: CustomerAuthClock,
    private readonly audit: AuditService,
    private readonly dataRequests: DataRequestService,
    private readonly anonymisation: AnonymisationService,
    private readonly requests: CustomerRequestsService,
    private readonly signIn: CustomerSignInService,
    private readonly notifications: NotificationService,
  ) {}

  async deleteNow(accountId: string, sessionId: string, body: Record<string, unknown>): Promise<DeleteNowResult> {
    const info = await this.requests.deletionInfo(accountId);
    // Already being worked on (the desk started it, or another tap of this button): nothing more to do here.
    if (info.openRequest?.status === 'in_progress') return { status: 'in_progress' };
    // Blocked: the PIN is not used up.
    if (info.blockers.length) {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.DELETE_BLOCKED,
        'The account cannot be deleted right now', { blockers: info.blockers });
    }
    const acknowledged = body.refundLossAcknowledged === true;
    if (info.warningRequired && !acknowledged) {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.GUARANTEE_WARNING_REQUIRED,
        'Deleting your account now ends your ₹499 refund guarantee',
        { guaranteeRunning: info.guaranteeRunning, refundOwed: info.refundOwed });
    }
    let proof: string = info.proof;
    if (info.proof === 'otp' || info.proof === 'pin') await this.signIn.consumeStepUp(sessionId, 'delete_account');
    else proof = await this.signIn.assertFreshExternalProof(accountId, (body.proof ?? {}) as { provider?: unknown; idToken?: unknown; nonce?: unknown });

    const request = await this.claim(accountId, sessionId, body, {
      proof, guaranteeRunning: info.guaranteeRunning, acknowledged: info.warningRequired && acknowledged,
    });
    if (!request) return { status: 'in_progress' };

    try {
      await this.erase(accountId, request);
      await closeCustomerAccount(this.prisma, { id: request.id, accountId }, { staffId: null, note: NOTE, now: this.clock.now() });
    } catch (error) {
      this.logger.error(`Delete now stopped for request ${request.id}; it waits on the CEO's desk: ${error instanceof Error ? error.name : 'error'}`);
      await this.tellCeo(request.id, 'An app account deletion needs finishing', 'It stopped part-way. Finish it under Delete my account requests.');
      return { status: 'in_progress' };
    }
    // The account is gone: a failure from here on must not read as "not deleted".
    try {
      await this.audit.log({
        actorId: `customer:${accountId}`, action: 'customer.deletion_done', entityType: 'customer_account', entityCode: accountId,
        before: { status: 'in_progress' }, after: { status: 'done', accountStatus: 'deleted', by: 'self' },
        changedFields: ['status', 'outcomeNote', 'handledAt', 'accountStatus'],
      });
    } catch (error) {
      this.logger.error(`Audit of a finished deletion failed for request ${request.id}: ${error instanceof Error ? error.name : 'error'}`);
    }
    await this.tellCeo(request.id, '1 app account was deleted', 'Deleted at once by the person in the app. Nothing to do.');
    return { status: 'done', keptByLaw: [...KEPT_BY_LAW] };
  }

  /**
   * The request row, `in_progress`: a new one, or the person's waiting one claimed with the same conditional update
   * as the desk's Start. One lock per account, so two calls never both work on it. Null: someone else has it.
   */
  private async claim(
    accountId: string,
    sessionId: string,
    body: Record<string, unknown>,
    facts: { proof: string; guaranteeRunning: boolean; acknowledged: boolean },
  ): Promise<{ id: string; createdAt: Date } | null> {
    const now = this.clock.now();
    const reason = typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim().slice(0, 300) : null;
    const request = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`customer-deletion:${accountId}`}))`);
      const open = await tx.customerDeletionRequest.findFirst({
        where: { accountId, status: { in: ['requested', 'in_progress'] } },
        select: { id: true, status: true, createdAt: true },
      });
      if (open) {
        const claimed = await tx.customerDeletionRequest.updateMany({
          where: { id: open.id, status: 'requested' },
          data: {
            status: 'in_progress', proof: facts.proof, guaranteeRunning: facts.guaranteeRunning,
            refundLossAcknowledged: facts.acknowledged, refundOwedAtRequest: false, otpVerifiedAt: now,
          },
        });
        if (claimed.count !== 1) return null;
      }
      const row = open ?? await tx.customerDeletionRequest.create({
        data: {
          accountId, reason, createdAt: now,
          status: 'in_progress', proof: facts.proof, guaranteeRunning: facts.guaranteeRunning,
          refundLossAcknowledged: facts.acknowledged, refundOwedAtRequest: false, otpVerifiedAt: now,
        },
        select: { id: true, createdAt: true },
      });
      // As a waiting request does: other phones out, no push token on any.
      await tx.customerAccount.update({ where: { id: accountId }, data: { status: 'deletion_requested' } });
      await tx.customerSession.updateMany({ where: { accountId, revokedAt: null, id: { not: sessionId } }, data: { revokedAt: now, endedReason: 'deleted' } });
      await tx.customerDevice.updateMany({ where: { accountId, pushToken: { not: null } }, data: { pushToken: null, pushTokenUpdatedAt: now } });
      return { id: row.id, createdAt: row.createdAt };
    });
    if (request) {
      await this.audit.log({
        actorId: `customer:${accountId}`, action: 'customer.deletion_requested', entityType: 'customer_account', entityCode: accountId,
        after: { guaranteeRunning: facts.guaranteeRunning, refundOwed: false, proof: facts.proof, atOnce: true },
      });
    }
    return request;
  }

  /** The register row (DR-), the one anonymise service, the profile link ended, then the register closed. */
  private async erase(accountId: string, request: { id: string; createdAt: Date }): Promise<void> {
    const profiles = await this.prisma.customerProfile.findMany({ where: { accountId }, orderBy: { createdAt: 'asc' }, select: PROFILE_SELECT });
    // Staff of a business never come here: that is a blocker.
    const records = linkedRecords(profiles, request.createdAt).filter((r) => !r.staffMember);
    const registered: { id: string; code: string }[] = [];
    for (const record of records) {
      if (record.erasedAt) continue;
      registered.push(await this.register(record, request.createdAt));
    }
    if (registered[0]) await this.prisma.customerDeletionRequest.update({ where: { id: request.id }, data: { dataRequestId: registered[0].id } });
    const erased: string[] = [];
    for (const record of records) {
      if (record.erasedAt) continue;
      await this.anonymisation.anonymise(record.kind, record.recordId, 'DPDP erasure request', `customer:${accountId}`);
      await this.prisma.customerProfile.updateMany({
        where: { id: record.profileId, status: 'active' },
        data: { status: 'revoked', revokedAt: this.clock.now() },
      });
      erased.push(record.code);
    }
    await this.audit.log({
      actorId: `customer:${accountId}`, action: 'customer.deletion_records_erased', entityType: 'customer_account', entityCode: accountId,
      after: { records: erased }, changedFields: ['profiles'],
    });
    for (const dataRequest of registered) {
      await this.dataRequests.close(SYSTEM_DATA_REQUEST_ACTOR, dataRequest.id, { outcome: 'done', outcomeNote: NOTE });
    }
  }

  private async register(record: LinkedRecord, askedAt: Date): Promise<{ id: string; code: string }> {
    const existing = await this.prisma.dataRequest.findFirst({
      where: { kind: 'erasure', subjectType: record.kind, subjectId: record.recordId, status: { not: 'closed' } },
      select: { id: true, code: true, status: true },
    });
    const dataRequest = existing ?? await this.dataRequests.create(SYSTEM_DATA_REQUEST_ACTOR, {
      kind: 'erasure', subjectCode: record.code, receivedOn: istDateKey(askedAt),
      details: 'Asked in the Laboura app: delete my account, done at once',
    });
    if (dataRequest.status === 'open') await this.dataRequests.update(SYSTEM_DATA_REQUEST_ACTOR, dataRequest.id, { status: 'in_progress' });
    return { id: dataRequest.id, code: dataRequest.code };
  }

  /** A bell for the CEO: no name, no number. Best effort. */
  private async tellCeo(requestId: string, title: string, body: string): Promise<void> {
    try {
      const ceos = await this.prisma.staff.findMany({ where: { role: 'ceo', status: 'active' }, select: { id: true } });
      for (const ceo of ceos) {
        await this.notifications.open({
          recipientStaffId: ceo.id, kind: 'app_account_deleted', title, body,
          link: notificationLink('ceo', 'app_account_deleted'), subjectType: 'customer_deletion', subjectId: requestId,
        });
      }
    } catch (error) {
      this.logger.warn(`The CEO bell for a deletion could not be opened: ${error instanceof Error ? error.name : 'error'}`);
    }
  }
}
