import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { IdService } from '../../common/id/id.service';
import { MessagingService } from '../message/messaging.service';
import { AuditService } from '../../common/audit/audit.service';
import { UpiCollectionService } from './upi-collection.service';

/** Owner, 18 Dec 2026: the business picks ₹499 or 15% on its own ₹499 link, before paying. */
describe('the ₹499 link: the business chooses its first-hire plan', () => {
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

  it('saves the guarantee (15%) and answers with the page again', async () => {
    await expect(service.chooseFirstHirePlanByLink('token-1', 'guarantee')).resolves.toEqual({ forWhat: 'first_hire' });
    expect(businessUpdate).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'biz-1' }, data: expect.objectContaining({ firstHirePlan: 'guarantee' }) }));
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ action: 'business.first_hire_plan_chosen', actorId: 'pay-link:PAY-00099' }));
  });

  it('picking ₹499 (the default) on purpose is saved too, so the page then shows the way to pay', async () => {
    await service.chooseFirstHirePlanByLink('token-1', 'starter');
    expect(businessUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ firstHirePlan: 'starter', firstHirePlanChangedAt: expect.any(Date) }) }));
  });

  it('refuses another plan name, a paid link, another kind of link, and a business whose first person is selected', async () => {
    await expect(service.chooseFirstHirePlanByLink('token-1', 'half')).rejects.toBeInstanceOf(BadRequestException);
    paymentFindUnique.mockResolvedValueOnce({ ...payment, status: 'succeeded' });
    await expect(service.chooseFirstHirePlanByLink('token-1', 'guarantee')).rejects.toBeInstanceOf(ConflictException);
    paymentFindUnique.mockResolvedValueOnce({ ...payment, type: 'activation' });
    await expect(service.chooseFirstHirePlanByLink('token-1', 'guarantee')).rejects.toBeInstanceOf(NotFoundException);
    placementFindFirst.mockResolvedValueOnce({ id: 'pl-1' });
    await expect(service.chooseFirstHirePlanByLink('token-1', 'guarantee')).rejects.toBeInstanceOf(ConflictException);
    expect(businessUpdate).not.toHaveBeenCalled();
  });
});
