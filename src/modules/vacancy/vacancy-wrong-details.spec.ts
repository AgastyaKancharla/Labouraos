import { VacancyConfirmationService } from './vacancy-confirmation.service';

/** 3 Dec 2026 (deep check item 19): "Details are wrong" on the owner's vacancy page. */
describe('VacancyConfirmationService.reportWrongDetails', () => {
  const link = { purpose: 'vacancy_confirm', subjectType: 'vacancy', subjectId: 'v1', phone: '9876543210', createdByStaffId: 'agent-a' };
  const make = (vacancy: unknown, openFlag: unknown = null) => {
    const prisma = {
      vacancy: { findUnique: jest.fn().mockResolvedValue(vacancy) },
      reviewFlag: { findFirst: jest.fn().mockResolvedValue(openFlag) },
    };
    const links = { findByToken: jest.fn().mockResolvedValue(link) };
    const flags = { raise: jest.fn().mockResolvedValue({ id: 'f1' }) };
    const service = new VacancyConfirmationService(prisma as never, {} as never, {} as never, links as never, {} as never, {} as never, {} as never, undefined, flags as never);
    return { service, flags };
  };
  const waiting = { id: 'v1', code: 'VC-00031', status: 'awaiting_confirmation', businessId: 'b1', capturedByStaffId: 'agent-c' };

  it('the agent who sent the link gets a flag with the owner\'s words', async () => {
    const { service, flags } = make(waiting);
    await expect(service.reportWrongDetails('tok', '  Salary is   16000 ')).resolves.toEqual({ received: true });
    expect(flags.raise).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'vacancy_details_wrong', subjectId: 'v1', raisedForStaffId: 'agent-a',
      details: expect.objectContaining({ ownerNote: 'Salary is 16000', sentToLast4: '3210' }),
    }));
  });

  it('a second tap adds no second flag', async () => {
    const { service, flags } = make(waiting, { id: 'f0' });
    await service.reportWrongDetails('tok', 'Salary is wrong');
    expect(flags.raise).not.toHaveBeenCalled();
  });

  it('needs a few words, and only while waiting for confirmation', async () => {
    await expect(make(waiting).service.reportWrongDetails('tok', 'x')).rejects.toThrow(/few words/);
    await expect(make({ ...waiting, status: 'open' }).service.reportWrongDetails('tok', 'Salary is wrong')).rejects.toThrow(/no longer waiting/);
  });
});
