import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { IdService } from '../../common/id/id.service';
import { MessagingService } from '../message/messaging.service';
import { AuditService } from '../../common/audit/audit.service';
import { UpiCollectionService } from './upi-collection.service';

/** Owner, 19 Dec 2026: the agent sets the first-hire plan; the business never changes it on its ₹499 link. */
describe('the ₹499 link: the plan is the agent\'s, never changed on the link', () => {
  const payment = { id: 'pay-1', code: 'PAY-00099', type: 'first_hire_fee', status: 'pending', businessId: 'biz-1' };
  const paymentFindUnique = jest.fn();
  const businessFindUnique = jest.fn();
  const businessUpdate = jest.fn();
  const placementFindFirst = jest.fn();
  const log = jest.fn();
  const prisma = {
    payment: { findUnique: paymentFindUnique },
    business: { findUnique: businessFindUnique, update: businessUpdate },
    placement: { findFirst: placementFindFirst },
  } as unknown as PrismaService;
  const service = new UpiCollectionService(
    prisma, {} as IdService, {} as MessagingService, undefined, undefined, undefined, { log } as unknown as AuditService,
  );
  const summary = jest.spyOn(service, 'getPublicSummary');

  beforeEach(() => {
    jest.clearAllMocks();
    paymentFindUnique.mockResolvedValue(payment);
    businessFindUnique.mockResolvedValue({ id: 'biz-1', code: 'BZ-00001', city: 'Bengaluru', firstHirePlan: 'starter' });
    placementFindFirst.mockResolvedValue(null);
    summary.mockResolvedValue({ forWhat: 'first_hire' } as never);
  });

  it('asking for the plan the agent set answers with the page again, and writes nothing', async () => {
    await expect(service.chooseFirstHirePlanByLink('token-1', 'starter')).resolves.toEqual({ forWhat: 'first_hire' });
    expect(businessUpdate).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it('refuses any other plan from the link: the customer is told to call the agent, nothing is written', async () => {
    await expect(service.chooseFirstHirePlanByLink('token-1', 'guarantee')).rejects.toThrow(/Your Laboura agent sets the plan/);
    businessFindUnique.mockResolvedValueOnce({ id: 'biz-1', code: 'BZ-00001', city: 'Bengaluru', firstHirePlan: 'guarantee' });
    await expect(service.chooseFirstHirePlanByLink('token-1', 'starter')).rejects.toBeInstanceOf(ConflictException);
    expect(businessUpdate).not.toHaveBeenCalled();
  });

  it('refuses another plan name, a paid link, another kind of link, and a plan other than the first placement\'s', async () => {
    await expect(service.chooseFirstHirePlanByLink('token-1', 'half')).rejects.toBeInstanceOf(BadRequestException);
    paymentFindUnique.mockResolvedValueOnce({ ...payment, status: 'succeeded' });
    await expect(service.chooseFirstHirePlanByLink('token-1', 'starter')).rejects.toBeInstanceOf(ConflictException);
    paymentFindUnique.mockResolvedValueOnce({ ...payment, type: 'activation' });
    await expect(service.chooseFirstHirePlanByLink('token-1', 'starter')).rejects.toBeInstanceOf(NotFoundException);
    placementFindFirst.mockResolvedValueOnce({ id: 'pl-1', firstHirePlan: 'guarantee' });
    await expect(service.chooseFirstHirePlanByLink('token-1', 'starter')).rejects.toBeInstanceOf(ConflictException);
    expect(businessUpdate).not.toHaveBeenCalled();
  });
});
