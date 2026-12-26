import { NoPickupEvaluationJob } from './no-pickup-evaluation.job';

jest.mock('../modules/call/contact-block', () => ({ messagesBlocked: jest.fn().mockResolvedValue(false) }));

/**
 * Owner, 26 Dec 2026: the automatic hit rule is paused (switch `automatic_hits`; no row means off). The daily sweep still
 * runs and writes its JobRun row, but it records no hit and does not even call recordHit. With the switch on it works as before.
 */
describe('no-pickup sweep while automatic hits are paused (26 Dec 2026)', () => {
  const seeker = { id: 'js-1', code: 'JS-00001', name: 'Test Worker', phone: '+910000000000', trades: [] as never[] };

  function build(switchOn: boolean) {
    const prisma = {
      jobSeeker: { findMany: jest.fn().mockResolvedValue([seeker]) },
      jobRun: { create: jest.fn().mockResolvedValue({}) },
    };
    const jobSeekerService = { recordHit: jest.fn().mockResolvedValue({ jobSeekerId: 'js-1' }) };
    const switches = { isOn: jest.fn().mockImplementation((key: string) => Promise.resolve(key === 'automatic_hits' && switchOn)) };
    const job = new NoPickupEvaluationJob(prisma as never, jobSeekerService as never, undefined, undefined, undefined, switches as never);
    return { job, prisma, jobSeekerService, switches };
  }

  it('records 0 hits and never calls recordHit when the switch is off', async () => {
    const { job, prisma, jobSeekerService, switches } = build(false);
    const result = await job.evaluateNoPickups();
    expect(result).toEqual({ evaluated: 1, hitsRecorded: 0, hitJobSeekerIds: [] });
    expect(jobSeekerService.recordHit).not.toHaveBeenCalled();
    expect(switches.isOn).toHaveBeenCalledWith('automatic_hits');
    expect(prisma.jobRun.create).toHaveBeenCalledWith({ data: expect.objectContaining({ outcome: 'success', hitsRecorded: 0 }) });
  });

  it('is paused when there is no switch at all (the default is paused)', async () => {
    const prisma = { jobSeeker: { findMany: jest.fn().mockResolvedValue([seeker]) }, jobRun: { create: jest.fn().mockResolvedValue({}) } };
    const jobSeekerService = { recordHit: jest.fn() };
    const job = new NoPickupEvaluationJob(prisma as never, jobSeekerService as never);
    await expect(job.evaluateNoPickups()).resolves.toEqual({ evaluated: 1, hitsRecorded: 0, hitJobSeekerIds: [] });
    expect(jobSeekerService.recordHit).not.toHaveBeenCalled();
  });

  it('with the switch on the sweep still asks for the no_pickup hit, as before', async () => {
    const { job, jobSeekerService } = build(true);
    const result = await job.evaluateNoPickups();
    expect(jobSeekerService.recordHit).toHaveBeenCalledWith('js-1', 'no_pickup', 'Automated daily no-pickup evaluation', 'system');
    expect(result.hitsRecorded).toBe(1);
  });
});
