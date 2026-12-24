import { CallRecord } from '@prisma/client';
import { CallFollowThroughService } from './call-follow-through.service';
import { encryptDialledNumber } from '../whatsapp-inbox/dialled-number';

/**
 * 23 Dec 2026: with the switch reach_rule ON an unanswered call back stamps the first-try time (scorecard metric 8) but
 * does NOT close the missed call; an answered one closes it. With the switch OFF every call back closes it, exactly as before.
 */
describe('reach_rule: a missed call closes only when we reach the person (switch on); off = the old way', () => {
  const OLD_KEY = process.env.CALL_ROUTING_KEY;
  beforeAll(() => {
    process.env.CALL_ROUTING_KEY = 'k'.repeat(40);
  });
  afterAll(() => {
    if (OLD_KEY === undefined) delete process.env.CALL_ROUTING_KEY;
    else process.env.CALL_ROUTING_KEY = OLD_KEY;
  });

  type Task = { phone: string; status: string; createdAt: Date; firstAttemptAt: Date | null; completedAt: Date | null; closedReason?: string | null; jobSeekerId?: string | null };

  type W = { status?: { in: string[] }; createdAt?: { lte?: Date; gte?: Date }; firstAttemptAt?: null; OR?: { phone?: { in?: string[]; endsWith?: string }; jobSeekerId?: string }[] };

  /** A small in-memory callbackTask table that honours the filters the service uses. */
  function setup(tasks: Task[], reachRule = false) {
    const matches = (t: Task, where: W): boolean => {
      if (where.status?.in && !where.status.in.includes(t.status)) return false;
      if (where.createdAt?.lte && t.createdAt > where.createdAt.lte) return false;
      if (where.createdAt?.gte && t.createdAt < where.createdAt.gte) return false;
      if (where.firstAttemptAt === null && t.firstAttemptAt !== null) return false;
      if (where.OR) {
        const hit = where.OR.some((o) => {
          if (o.phone?.in) return o.phone.in.includes(t.phone);
          if (o.phone?.endsWith) return t.phone.endsWith(o.phone.endsWith);
          if (o.jobSeekerId) return t.jobSeekerId === o.jobSeekerId;
          return false;
        });
        if (!hit) return false;
      }
      return true;
    };
    const prisma = {
      callbackTask: {
        updateMany: jest.fn(async ({ where, data }: { where: W; data: Partial<Task> }) => {
          const hit = tasks.filter((t) => matches(t, where));
          hit.forEach((t) => Object.assign(t, data));
          return { count: hit.length };
        }),
      },
      jobSeeker: { findUnique: jest.fn().mockResolvedValue({ phone: '+919876543210' }) },
      callTask: { updateMany: jest.fn().mockResolvedValue({ count: 0 }), create: jest.fn().mockResolvedValue({}), findFirst: jest.fn().mockResolvedValue(null) },
      contactBlock: { findMany: jest.fn().mockResolvedValue([]) },
      messageLog: { findFirst: jest.fn().mockResolvedValue({ id: 'sent' }) },
      callRecord: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const live = { publish: jest.fn() };
    const switches = { isOn: jest.fn(async (key: string) => key === 'reach_rule' && reachRule) };
    const service = new CallFollowThroughService(prisma as never, {} as never, {} as never, { raise: jest.fn() } as never, live as never, switches as never);
    return { service, prisma };
  }

  const missedAt = new Date('2026-12-21T05:00:00Z');
  const callAt = new Date('2026-12-21T06:00:00Z');
  const call = (over: Partial<CallRecord> = {}): CallRecord =>
    ({
      id: 'call-1',
      staffId: 'agent-1',
      subjectType: null,
      subjectId: null,
      direction: 'outbound',
      answered: false,
      providerStatus: 'no_answer',
      startedAt: callAt,
      endedAt: new Date('2026-12-21T06:00:30Z'),
      createdAt: callAt,
      agentOutcome: null,
      dialledPhoneEncrypted: encryptDialledNumber('+919876543210'),
      dialledPhoneLast4: '3210',
      ...over,
    }) as unknown as CallRecord;
  const task = (over: Partial<Task> = {}): Task => ({ phone: '+919876543210', status: 'pending', createdAt: missedAt, firstAttemptAt: null, completedAt: null, ...over });

  it('switch OFF: an unanswered call back closes the missed call (old behaviour) and stamps the first try', async () => {
    const tasks = [task()];
    await setup(tasks, false).service.onStatusChanged(null, call());
    expect(tasks[0]).toMatchObject({ status: 'completed', firstAttemptAt: callAt });
    expect(tasks[0].closedReason).toBeUndefined();
  });

  it('switch ON: an unanswered call back stamps the first try and leaves the missed call open (metric 8 keeps working)', async () => {
    const tasks = [task(), task({ createdAt: new Date('2026-12-21T05:30:00Z') })];
    await setup(tasks, true).service.onStatusChanged(null, call());
    expect(tasks.map((t) => t.status)).toEqual(['pending', 'pending']);
    expect(tasks.map((t) => t.firstAttemptAt)).toEqual([callAt, callAt]);
    expect(tasks.map((t) => t.completedAt)).toEqual([null, null]);
  });

  it('switch ON: the first-try time is kept from the first try, not moved by a later one', async () => {
    const first = new Date('2026-12-21T05:10:00Z');
    const tasks = [task({ firstAttemptAt: first })];
    await setup(tasks, true).service.onStatusChanged(null, call());
    expect(tasks[0].firstAttemptAt).toEqual(first);
    expect(tasks[0].status).toBe('pending');
  });

  it('switch ON: an ANSWERED call back closes every open missed call of the number, with the reason', async () => {
    const tasks = [task(), task({ createdAt: new Date('2026-12-21T05:30:00Z'), status: 'assigned' })];
    await setup(tasks, true).service.onStatusChanged(null, call({ answered: true, providerStatus: 'completed' }));
    expect(tasks.map((t) => t.status)).toEqual(['completed', 'completed']);
    expect(tasks.map((t) => t.closedReason)).toEqual(['reached_call', 'reached_call']);
    expect(tasks[0].firstAttemptAt).toEqual(callAt);
  });

  it('switch ON: "busy" said by the agent on a call the phone system saw as answered is not reaching them', async () => {
    const tasks = [task()];
    await setup(tasks, true).service.onStatusChanged(null, call({ answered: true, providerStatus: 'completed', agentOutcome: 'busy' }));
    expect(tasks[0].status).toBe('pending');
  });

  it('switch ON: a call back does not touch a missed call that came after it', async () => {
    const tasks = [task({ createdAt: new Date('2026-12-21T07:00:00Z') })];
    await setup(tasks, true).service.onStatusChanged(null, call({ answered: true, providerStatus: 'completed' }));
    expect(tasks[0].status).toBe('pending');
  });
});
