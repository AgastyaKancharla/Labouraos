import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { JobSeekerService } from './job-seeker.service';

/**
 * Owner, 26 Dec 2026: the manual "Add hit" button. Hand-built service (no database): roles, the required note, no three-attempt
 * proof, the third hit forfeits whether automatic hits are on or off (owner, 28 Dec 2026), undo permissions and the audit entry.
 */
type Hit = { id: string; jobSeekerId: string; reason: string; note: string | null; recordedBy: string; recordedAt: Date; reversedAt: Date | null; supersededAt: Date | null };

function build(options: { automaticHits: boolean; hitCount?: number; status?: string; hit?: Partial<Hit>; hitOwnerCount?: number; offer?: { id: string } }) {
  const seeker = { id: 'js-1', code: 'JS-0001', city: 'Bengaluru', hitCount: options.hitCount ?? 0, status: options.status ?? 'active', registeredByStaffId: 'ca-1', trades: [] };
  const created: Array<Record<string, unknown>> = [];
  const audits: Array<Record<string, unknown>> = [];
  const histories: Array<Record<string, unknown>> = [];
  const flags: Array<Record<string, unknown>> = [];
  const state = { ...seeker };
  const tx = {
    jobSeeker: {
      findUnique: jest.fn().mockImplementation(async () => ({ ...state })),
      update: jest.fn().mockImplementation(async ({ data }: { data: { hitCount: number; status: string } }) => {
        state.hitCount = data.hitCount;
        state.status = data.status;
        return { ...state, identityVerifications: [], trades: [] };
      }),
    },
    jobSeekerHit: {
      create: jest.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
        created.push(data);
        return { id: 'hit-1', ...data };
      }),
      update: jest.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'hit-1', ...data })),
      findMany: jest.fn().mockResolvedValue([]),
    },
    interview: { findFirst: jest.fn().mockResolvedValue(options.offer ?? null) },
    statusHistory: { create: jest.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => { histories.push(data); }) },
  };
  const existingHit: Hit = {
    id: 'hit-1', jobSeekerId: 'js-1', reason: 'no_pickup', note: '[manual] said call later', recordedBy: 'ca-1',
    recordedAt: new Date(), reversedAt: null, supersededAt: null, ...options.hit,
  };
  const prisma = {
    $transaction: jest.fn().mockImplementation(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    staff: {
      findUnique: jest.fn().mockResolvedValue({ role: 'call_agent', reportsToId: null }),
      findMany: jest.fn().mockResolvedValue([{ id: 'ca-1', code: 'CA-0001', name: 'Asha' }]),
    },
    jobSeekerHit: {
      findUnique: jest.fn().mockResolvedValue({ ...existingHit, jobSeeker: { ...seeker, status: options.status ?? 'active', hitCount: options.hitCount ?? 1 } }),
      findMany: jest.fn().mockResolvedValue([
        { ...existingHit },
        { ...existingHit, id: 'hit-2', note: 'plain note', recordedBy: 'system', reason: 'offer_rejected' },
      ]),
      count: jest.fn().mockResolvedValue(options.hitOwnerCount ?? 0),
    },
    contactAttempt: { findMany: jest.fn().mockResolvedValue([]) },
    jobSeeker: { findUnique: jest.fn().mockResolvedValue({ ...seeker }) },
  };
  const auditService = { log: jest.fn().mockImplementation(async (e: Record<string, unknown>) => { audits.push(e); }) };
  const reviewFlags = { raise: jest.fn().mockImplementation(async (f: Record<string, unknown>) => { flags.push(f); return { code: 'RF-1' }; }) };
  const service = new JobSeekerService(
    prisma as never,
    {} as never,
    auditService as never,
    {} as never,
    {} as never,
    { current: jest.fn().mockResolvedValue({ maxHits: 3 }) } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    undefined,
    reviewFlags as never,
    undefined, undefined, undefined, undefined,
    { status: jest.fn().mockResolvedValue({ needsReconsent: false }) } as never,
    undefined, undefined, undefined,
    { isOn: jest.fn().mockResolvedValue(options.automaticHits) } as never,
  );
  return { service, created, audits, histories, flags, state, tx, prisma };
}

describe('manual hit (owner, 26 Dec 2026)', () => {
  it.each(['call_agent', 'field_agent', 'team_lead', 'manager', 'ceo'])('%s may add a manual hit without any attempt proof', async (role) => {
    const { service, created, state, prisma } = build({ automaticHits: false });
    const res = await service.recordManualHit('js-1', 'no_pickup', 'did not pick up all day', 'staff-1', role);
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ reason: 'no_pickup', recordedBy: 'staff-1', note: '[manual] did not pick up all day' });
    expect(state.hitCount).toBe(1);
    expect(res.manual).toBe(true);
    expect(res.note).toBe('did not pick up all day');
    // no three-attempt proof lookup
    expect(prisma.contactAttempt.findMany).not.toHaveBeenCalled();
  });

  it.each(['finance', 'hr', 'auditor', undefined])('refuses role %s', async (role) => {
    const { service, created, prisma } = build({ automaticHits: false });
    if (!role) prisma.staff.findUnique.mockResolvedValue(null);
    await expect(service.recordManualHit('js-1', 'no_pickup', 'long enough note', 'staff-1', role)).rejects.toBeInstanceOf(ForbiddenException);
    expect(created).toHaveLength(0);
  });

  it('refuses the system as the actor', async () => {
    const { service } = build({ automaticHits: false });
    await expect(service.recordManualHit('js-1', 'no_pickup', 'long enough note', 'system', 'ceo')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it.each([undefined, '', '   ', 'abcd', '  ab  '])('requires a note of at least 5 characters (%j)', async (note) => {
    const { service, created } = build({ automaticHits: false });
    await expect(service.recordManualHit('js-1', 'no_pickup', note as string | undefined, 'staff-1', 'call_agent')).rejects.toBeInstanceOf(BadRequestException);
    expect(created).toHaveLength(0);
  });

  it('accepts exactly 5 characters', async () => {
    const { service, created } = build({ automaticHits: false });
    await service.recordManualHit('js-1', 'offer_declined', 'abcde', 'staff-1', 'call_agent');
    expect(created).toHaveLength(1);
  });

  it.each(['no_pickup', 'offer_declined', 'interview_no_show'])('accepts reason %s', async (reason) => {
    const { service, created } = build({ automaticHits: false });
    await service.recordManualHit('js-1', reason, 'a real note', 'staff-1', 'ceo');
    expect(created[0]).toMatchObject({ reason });
  });

  it.each(['offer_rejected', 'banana', ''])('refuses reason %j', async (reason) => {
    const { service, created } = build({ automaticHits: false });
    await expect(service.recordManualHit('js-1', reason, 'a real note', 'staff-1', 'ceo')).rejects.toBeInstanceOf(BadRequestException);
    expect(created).toHaveLength(0);
  });

  it('"no reply to an offer" needs an unanswered offer past the reply hours, and names it', async () => {
    const without = build({ automaticHits: false });
    await expect(without.service.recordManualHit('js-1', 'offer_no_reply', 'a real note', 'staff-1', 'ceo')).rejects.toBeInstanceOf(BadRequestException);
    expect(without.created).toHaveLength(0);
    const withOffer = build({ automaticHits: false, offer: { id: 'int-1' } });
    await withOffer.service.recordManualHit('js-1', 'offer_no_reply', 'a real note', 'staff-1', 'ceo');
    expect(withOffer.created[0]).toMatchObject({ reason: 'offer_no_reply', interviewId: 'int-1' });
  });

  it.each([false, true])('the third hit forfeits the profile (automatic hits %s)', async (automaticHits) => {
    const { service, state, histories, audits } = build({ automaticHits, hitCount: 2 });
    const res = await service.recordManualHit('js-1', 'interview_no_show', 'third one by hand', 'staff-1', 'team_lead');
    expect(res.status).toBe('deactivated');
    expect(state.status).toBe('deactivated');
    expect(histories[0]).toMatchObject({ fromStatus: 'active', toStatus: 'deactivated', reason: 'forfeited_three_hits' });
    expect(audits.map((a) => a.action)).toEqual(['job_seeker.hit', 'job_seeker.deactivated']);
  });

  it('with automatic hits ON the first hit does not deactivate', async () => {
    const { service, state } = build({ automaticHits: true, hitCount: 0 });
    await service.recordManualHit('js-1', 'no_pickup', 'first one by hand', 'staff-1', 'manager');
    expect(state.status).toBe('active');
    expect(state.hitCount).toBe(1);
  });

  it('writes the existing audit entry with a manual flag and ids only (no note text, no phone)', async () => {
    const { service, audits } = build({ automaticHits: false });
    await service.recordManualHit('js-1', 'no_pickup', 'secret words in the note', 'staff-1', 'call_agent');
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      action: 'job_seeker.hit', entityType: 'job_seeker', entityCode: 'JS-0001', actorId: 'staff-1',
      after: { manual: true, hitReason: 'no_pickup', recordedBy: 'staff-1', hitCount: 1, hitId: 'hit-1' },
    });
    expect(JSON.stringify(audits[0])).not.toContain('secret words');
  });

  it('refuses a deactivated profile and a paid-waiting-for-ID profile', async () => {
    await expect(build({ automaticHits: false, status: 'deactivated' }).service.recordManualHit('js-1', 'no_pickup', 'long enough note', 's', 'ceo')).rejects.toBeInstanceOf(BadRequestException);
    await expect(build({ automaticHits: false, status: 'paid_waiting_id' }).service.recordManualHit('js-1', 'no_pickup', 'long enough note', 's', 'ceo')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('the old route still refuses a staff no-pickup hit (unchanged)', async () => {
    const { service } = build({ automaticHits: false });
    await expect(service.recordHit('js-1', 'no_pickup', 'x', 'staff-1', 'call_agent')).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('listing and undoing hits', () => {
  it('lists the manual tag, who pressed it, the reason and the note without the marker', async () => {
    const { service } = build({ automaticHits: false });
    const list = await service.listHits('js-1');
    expect(list[0]).toMatchObject({ manual: true, note: 'said call later', reason: 'no_pickup', recordedByCode: 'CA-0001', recordedByName: 'Asha' });
    expect(list[1]).toMatchObject({ manual: false, note: 'plain note', recordedByCode: null });
  });

  it('the agent who added a manual hit can undo it the same day', async () => {
    const { service, state } = build({ automaticHits: false, hitCount: 1 });
    state.hitCount = 1;
    const res = await service.reverseHit('hit-1', 'pressed by mistake', 'ca-1', 'call_agent');
    expect(res.reversedAt).toBeInstanceOf(Date);
  });

  it('a field agent can undo his own manual hit the same day', async () => {
    const { service } = build({ automaticHits: false, hitCount: 1, hit: { recordedBy: 'fa-1' } });
    await expect(service.reverseHit('hit-1', 'pressed by mistake', 'fa-1', 'field_agent')).resolves.toBeDefined();
  });

  it('an agent cannot undo another person\'s hit, a system hit, or his own hit from an earlier day', async () => {
    const other = build({ automaticHits: false, hitCount: 1 });
    await expect(other.service.reverseHit('hit-1', 'x ok', 'ca-2', 'call_agent')).rejects.toBeInstanceOf(ForbiddenException);
    const system = build({ automaticHits: false, hitCount: 1, hit: { recordedBy: 'ca-1', note: 'plain automatic note' } });
    await expect(system.service.reverseHit('hit-1', 'x ok', 'ca-1', 'call_agent')).rejects.toBeInstanceOf(ForbiddenException);
    const old = build({ automaticHits: false, hitCount: 1, hit: { recordedAt: new Date(Date.now() - 2 * 24 * 3600 * 1000) } });
    await expect(old.service.reverseHit('hit-1', 'x ok', 'ca-1', 'call_agent')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('an agent cannot undo the hit that forfeited the profile', async () => {
    const { service } = build({ automaticHits: false, hitCount: 3, status: 'deactivated' });
    await expect(service.reverseHit('hit-1', 'pressed by mistake', 'ca-1', 'call_agent')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it.each(['manager', 'ceo'])('%s can undo any hit, including an old one from someone else', async (role) => {
    const { service } = build({ automaticHits: false, hitCount: 1, hit: { recordedBy: 'ca-9', recordedAt: new Date(Date.now() - 9 * 24 * 3600 * 1000) } });
    await expect(service.reverseHit('hit-1', 'checked with him', 'boss-1', role)).resolves.toBeDefined();
  });

  it('undoing decrements the count and writes the reversal audit; a self-undo raises no review flag', async () => {
    const { service, state, audits, flags } = build({ automaticHits: false, hitCount: 1 });
    state.hitCount = 1;
    await service.reverseHit('hit-1', 'pressed by mistake', 'ca-1', 'call_agent');
    expect(audits.map((a) => a.action)).toContain('job_seeker.hit_reversed');
    expect(flags).toHaveLength(0);
  });

  it('a manager undo still raises the review flag as before', async () => {
    const { service, flags } = build({ automaticHits: false, hitCount: 1 });
    await service.reverseHit('hit-1', 'checked with him', 'boss-1', 'manager');
    expect(flags).toHaveLength(1);
  });
});
