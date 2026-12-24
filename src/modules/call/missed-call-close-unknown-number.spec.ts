import { CallRecord } from '@prisma/client';
import { CallFollowThroughService } from './call-follow-through.service';
import { encryptDialledNumber } from '../whatsapp-inbox/dialled-number';

/**
 * 21 Dec 2026: a call back to a number with NO record (dial pad, "Call again"
 * on a missed row) must close that number's open missed call, the same as a
 * call back to a registered person does.
 */
describe('missed call closes after a call back to a number with no record', () => {
  const OLD_KEY = process.env.CALL_ROUTING_KEY;
  beforeAll(() => {
    process.env.CALL_ROUTING_KEY = 'k'.repeat(40);
  });
  afterAll(() => {
    if (OLD_KEY === undefined) delete process.env.CALL_ROUTING_KEY;
    else process.env.CALL_ROUTING_KEY = OLD_KEY;
  });

  type Task = { phone: string; status: string; createdAt: Date; firstAttemptAt: Date | null; completedAt: Date | null; jobSeekerId?: string | null };

  type W = { status?: { in: string[] }; createdAt?: { lte?: Date; gte?: Date }; firstAttemptAt?: null; OR?: { phone?: { in?: string[]; endsWith?: string }; jobSeekerId?: string }[] };

  /** A small in-memory callbackTask table that honours the filters the service uses. */
  function setup(tasks: Task[]) {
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
    const service = new CallFollowThroughService(prisma as never, {} as never, {} as never, { raise: jest.fn() } as never, live as never);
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
      dialledPhoneEncrypted: encryptDialledNumber('+919876543210'),
      dialledPhoneLast4: '3210',
      ...over,
    }) as unknown as CallRecord;
  const task = (over: Partial<Task> = {}): Task => ({ phone: '+919876543210', status: 'pending', createdAt: missedAt, firstAttemptAt: null, completedAt: null, ...over });

  it('sets firstAttemptAt and completes the open missed call, answered or not', async () => {
    for (const over of [{}, { answered: true, answeredAt: callAt }]) {
      const t = task();
      const { service } = setup([t]);
      await service.onStatusChanged(null, call(over));
      expect(t.firstAttemptAt).toEqual(callAt);
      expect(t.status).toBe('completed');
      expect(t.completedAt).toEqual(new Date('2026-12-21T06:00:30Z'));
    }
  });

  it('a repeated webhook changes nothing', async () => {
    const t = task();
    const { service } = setup([t]);
    await service.onStatusChanged(null, call());
    const snapshot = { ...t };
    await service.onStatusChanged({ answered: false }, call({ endedAt: new Date('2026-12-21T06:05:00Z') }));
    expect(t).toEqual(snapshot);
  });

  it('closes only that number, only missed calls before the call, and only the last 14 days', async () => {
    const other = task({ phone: '+919999999999' });
    const later = task({ createdAt: new Date('2026-12-21T07:00:00Z') });
    const old = task({ createdAt: new Date('2026-12-01T05:00:00Z') });
    const done = task({ status: 'completed' });
    const target = task({ phone: '9876543210' }); // an older spelling of the same number
    const { service } = setup([other, later, old, done, target]);
    await service.onStatusChanged(null, call());
    expect(other.status).toBe('pending');
    expect(later.status).toBe('pending');
    expect(old.status).toBe('pending');
    expect(done.firstAttemptAt).toBeNull();
    expect(target.status).toBe('completed');
  });

  it('does nothing for an inbound call, a call still ringing, no agent, or no sealed number', async () => {
    for (const over of [{ direction: 'inbound' }, { providerStatus: 'initiated' }, { staffId: null }, { dialledPhoneEncrypted: null }, { dialledPhoneEncrypted: 'not-sealed' }]) {
      const t = task();
      const { service } = setup([t]);
      await service.onStatusChanged(null, call(over as Partial<CallRecord>));
      expect(t.status).toBe('pending');
      expect(t.firstAttemptAt).toBeNull();
    }
  });

  it('record path is unchanged: closes by the record phone', async () => {
    const t = task();
    const { service, prisma } = setup([t]);
    await service.onStatusChanged(null, call({ subjectType: 'job_seeker', subjectId: 'js-1', dialledPhoneEncrypted: null }));
    expect(prisma.jobSeeker.findUnique).toHaveBeenCalled();
    expect(t.status).toBe('completed');
    expect(t.firstAttemptAt).toEqual(callAt);
  });
});
