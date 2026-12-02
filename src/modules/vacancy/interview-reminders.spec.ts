import { InterviewRemindersService } from './interview-reminders.service';

/** 3 Dec 2026 (item 18): one reminder each to the job seeker and the owner. */
describe('InterviewRemindersService', () => {
  // 3 Dec 2026, 6 PM IST = 12:30 UTC.
  const now = new Date('2026-12-03T12:30:00Z');
  const row = {
    id: 'iv1', slotStartsAt: new Date('2026-12-04T04:30:00Z'), jobSeekerId: 'js1', businessId: 'b1',
    jobSeeker: { name: 'Ravi Kumar' }, business: { name: 'Sri Sai Bakery' }, vacancy: { branchId: null },
  };
  const make = (rows: unknown[], logged = false) => {
    const prisma = {
      interview: { findMany: jest.fn().mockResolvedValue(rows) },
      messageLog: { findFirst: jest.fn().mockResolvedValue(logged ? { id: 'm' } : null) },
      businessBranch: { findUnique: jest.fn() },
    };
    const messaging = { sendPreferWhatsApp: jest.fn().mockResolvedValue({ status: 'sent' }) };
    return { service: new InterviewRemindersService(prisma as never, messaging as never), prisma, messaging };
  };

  it('the evening before a 10 AM interview, both get a reminder', async () => {
    const { service, messaging } = make([row]);
    expect(await service.sendDue(now)).toBe(2);
    expect(messaging.sendPreferWhatsApp).toHaveBeenCalledWith(expect.objectContaining({ template: 'interview_reminder', subjectId: 'js1', variables: expect.objectContaining({ firstName: 'Ravi', businessName: 'Sri Sai Bakery' }) }));
    expect(messaging.sendPreferWhatsApp).toHaveBeenCalledWith(expect.objectContaining({ template: 'interview_reminder_owner', subjectId: 'b1', variables: expect.objectContaining({ candidateFirstName: 'Ravi' }) }));
  });

  it('never twice', async () => {
    const { service, messaging } = make([row], true);
    expect(await service.sendDue(now)).toBe(0);
    expect(messaging.sendPreferWhatsApp).not.toHaveBeenCalled();
  });

  it('nothing at night', async () => {
    const { service, prisma } = make([row]);
    expect(await service.sendDue(new Date('2026-12-03T17:00:00Z'))).toBe(0); // 10:30 PM IST
    expect(prisma.interview.findMany).not.toHaveBeenCalled();
  });
});
