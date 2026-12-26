import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { appPaymentsOn, assertAppPaymentsOn } from '../../common/customer-auth/app-payment';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { CustomerScopeService } from '../../common/customer-auth/customer-scope.service';
import { CUSTOMER_ERROR_CODES, CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { FirstHireService } from '../first-hire/first-hire.service';
import { PricingService } from '../pricing/pricing.service';
import { PrismaService } from '../../common/prisma/prisma.service';

type Body = Record<string, unknown>;
type Status = Awaited<ReturnType<FirstHireService['status']>>;

/**
 * The ₹499 first hire in the customer app (owner, 1–2 Dec 2026): a business sees its own first-hire
 * status, picks ₹499 (company policy, the default) or 15% with the guarantee, pays the ₹499 by UPI
 * after signing, and can add the guarantee to a ₹499 first hire while that worker is still in the job.
 *
 * Only the caller's own business (CustomerScopeService.profile). The rules, money and payments are
 * FirstHireService's; this only scopes, records the customer as the actor and words errors for the app.
 */
@Injectable()
export class CustomerFirstHireService {
  constructor(
    private readonly scope: CustomerScopeService,
    private readonly firstHire: FirstHireService,
    private readonly pricing: PricingService,
    private readonly prisma: PrismaService,
    // Global in the app; absent (a unit test): paying in the app reads as off.
    @Optional() private readonly switches?: RuntimeSwitchService,
  ) {}

  /**
   * Choosing the plan and paying are the owner's decisions (the person who signs the agreement):
   * a manager, HR, supervisor or branch contact may look but not change or pay (Codex review, #249).
   * An account being deleted can only look, cancel the deletion or sign out (security review M4).
   */
  private async ownerBusinessId(accountId: string, profileId: string): Promise<string> {
    const profile = await this.scope.profile(accountId, profileId, 'business');
    if (!profile.businessId) {
      throw new CustomerApiError(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.PROFILE_NOT_FOUND, 'This business profile is not available.');
    }
    if (profile.role !== 'owner' || profile.branchId) {
      throw new CustomerApiError(HttpStatus.FORBIDDEN, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'Only the business owner can choose the first hire or pay for it.');
    }
    const account = await this.prisma.customerAccount.findUniqueOrThrow({ where: { id: accountId }, select: { status: true } });
    if (account.status === 'deletion_requested') {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.DELETION_PENDING, 'This account is being deleted. Cancel the deletion first.');
    }
    return profile.businessId;
  }

  private async businessId(accountId: string, profileId: string): Promise<string> {
    const profile = await this.scope.profile(accountId, profileId, 'business');
    if (!profile.businessId) {
      throw new CustomerApiError(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.PROFILE_NOT_FOUND, 'This business profile is not available.');
    }
    return profile.businessId;
  }

  private actor(accountId: string) {
    return { id: `customer:${accountId}`, role: 'customer' };
  }

  /**
   * The app's view: the business's own first hire, without internal ids, plus what the 15% option
   * gives (from Settings, so the screen never writes a number of its own).
   */
  private async view(status: Status) {
    const { businessId: _businessId, ...rest } = status;
    void _businessId;
    const [policy, payOn] = await Promise.all([this.pricing.current(), appPaymentsOn(this.switches)]);
    const first = rest.firstPlacement;
    return {
      ...rest,
      // Paying in the app off: what is asked and where it stands stay visible, the UPI link and QR do not.
      payment: payOn ? rest.payment : withoutUpi(rest.payment),
      firstPlacement: first && !payOn ? { ...first, upgradePayment: withoutUpi(first.upgradePayment) } : first,
      guarantee: {
        windowDays: policy.replacementWindowDays,
        freeReplacements: policy.maxFreeReplacements,
        searchDays: policy.replacementSearchDays,
      },
    };
  }

  /** Nest errors from the shared service become the app's error shape (code + message). */
  private async wrap<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof CustomerApiError) throw error;
      if (error instanceof BadRequestException) {
        throw new CustomerApiError(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.VALIDATION, messageOf(error), {});
      }
      if (error instanceof ConflictException || error instanceof ForbiddenException) {
        throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.NOT_ALLOWED, messageOf(error), {});
      }
      if (error instanceof NotFoundException) {
        throw new CustomerApiError(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.PROFILE_NOT_FOUND, messageOf(error));
      }
      throw error;
    }
  }

  async status(accountId: string, profileId: string) {
    const businessId = await this.businessId(accountId, profileId);
    return this.view(await this.firstHire.status(businessId));
  }

  /** ₹499 ('starter') or 15% with the guarantee ('guarantee'), before the first person is selected. */
  async choosePlan(accountId: string, profileId: string, body: Body) {
    const businessId = await this.ownerBusinessId(accountId, profileId);
    return this.wrap(async () => this.view(await this.firstHire.choosePlan(businessId, body?.plan, this.actor(accountId))));
  }

  /**
   * Pay the ₹499 in the app: the UPI link and QR. A request still waiting for the bank is shown
   * again rather than a second one made (pressing "Pay" twice never makes two requests).
   */
  async pay(accountId: string, profileId: string) {
    const businessId = await this.ownerBusinessId(accountId, profileId);
    await assertAppPaymentsOn(this.switches);
    return this.wrap(async () => {
      const current = await this.firstHire.status(businessId);
      if (current.payment?.status === 'pending' && 'upiUri' in current.payment) return this.view(current);
      const result = await this.firstHire.requestPayment(businessId, this.actor(accountId));
      return this.view(result.status);
    });
  }

  /** Add the guarantee to a ₹499 first hire (15% less the ₹499), while the worker is still in the job. */
  async addGuarantee(accountId: string, profileId: string) {
    const businessId = await this.ownerBusinessId(accountId, profileId);
    await assertAppPaymentsOn(this.switches);
    return this.wrap(async () => {
      const current = await this.firstHire.status(businessId);
      const first = current.firstPlacement;
      if (!first) throw new ConflictException('No one has been selected yet: choose 15% before the first person is selected.');
      if (first.upgradePayment?.status === 'pending' && 'upiUri' in first.upgradePayment) return this.view(current);
      return this.view(await this.firstHire.requestUpgrade(first.code, this.actor(accountId)));
    });
  }
}

/** The request without its UPI link and QR code. */
function withoutUpi<P extends { upiUri?: string; qrSvg?: string } | object | null>(payment: P): P {
  if (!payment) return payment;
  const { upiUri: _uri, qrSvg: _qr, ...rest } = payment as { upiUri?: string; qrSvg?: string };
  void _uri;
  void _qr;
  return rest as P;
}

function messageOf(error: HttpException): string {
  const response = error.getResponse();
  if (typeof response === 'string') return response;
  const message = (response as { message?: unknown }).message;
  return Array.isArray(message) ? String(message[0]) : typeof message === 'string' ? message : error.message;
}
