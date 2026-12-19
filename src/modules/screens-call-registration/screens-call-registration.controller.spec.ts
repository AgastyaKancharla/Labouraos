import { ExecutionContext, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { INTERCEPTORS_METADATA } from '@nestjs/common/constants';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { ScreensCallRegistrationController } from './screens-call-registration.controller';

describe('ScreensCallRegistrationController access', () => {
  const reflector = new Reflector();
  // Records "registered by" the signed-in staff member, so a Team Lead's
  // own-team check on the id routes passes and only the role list decides.
  const own = { id: 'x', registeredByStaffId: 'staff-1', accountAgentId: 'staff-1', leadCreatedByStaffId: null, verificationStatus: 'verified' };
  const prisma = {
    // count and staff.findMany: a Manager's read is checked against his tree's records (managerRecordWheres); this one is his.
    jobSeeker: { findFirst: jest.fn(async () => own), count: jest.fn(async () => 1) },
    referral: { findFirst: jest.fn(async () => own), count: jest.fn(async () => 1) },
    business: { findFirst: jest.fn(async () => own), count: jest.fn(async () => 1) },
    staff: { findMany: jest.fn(async () => []) },
    signupTracker: { findMany: jest.fn(async () => []) },
  };
  const guard = new RbacGuard(reflector, prisma as unknown as PrismaService);
  const handlers = [
    'options', 'pincode', 'jobSeeker', 'signedConsent', 'record', 'findReferralPartner', 'searchBusinesses', 'business', 'referral',
  ] as const;
  const contextFor = (handler: (...args: never[]) => unknown, role: string) => ({
    getHandler: () => handler,
    getClass: () => ScreensCallRegistrationController,
    switchToHttp: () => ({ getRequest: () => ({ method: 'GET', params: { id: 'x' }, path: '/screens/call-registration', route: { path: '/screens/call-registration/search' }, user: { role, sub: 'staff-1' } }) }),
  }) as unknown as ExecutionContext;

  it('lets everyone who registers people read every endpoint', async () => {
    for (const name of handlers) {
      const handler = ScreensCallRegistrationController.prototype[name] as (...args: never[]) => unknown;
      for (const role of ['call_agent', 'field_agent', 'team_lead', 'manager', 'ceo']) {
        await expect(guard.canActivate(contextFor(handler, role))).resolves.toBe(true);
      }
    }
  });

  it('denies Finance every endpoint', async () => {
    for (const name of handlers) {
      const handler = ScreensCallRegistrationController.prototype[name] as (...args: never[]) => unknown;
      await expect(guard.canActivate(contextFor(handler, 'finance'))).rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it('masks phone numbers (except for the CEO) and strips money for Managers on every answer', () => {
    const interceptors = Reflect.getMetadata(INTERCEPTORS_METADATA, ScreensCallRegistrationController) as unknown[];
    expect(interceptors).toContain(PiiMaskingInterceptor);
  });

  it('owner, 19 Dec 2026: a Karnataka PIN code gives its district and centre; anything else is 404', () => {
    // pincode route: a PIN code is not a record
    const controller = new ScreensCallRegistrationController({} as never);
    expect(controller.pincode('570001')).toMatchObject({ district: 'Mysuru', state: 'Karnataka' });
    expect(() => controller.pincode('600001')).toThrow(NotFoundException);
    expect(() => controller.pincode('abc')).toThrow(NotFoundException);
  });
});
