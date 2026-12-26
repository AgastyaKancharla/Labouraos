import { CallService } from './call.service';
import { encryptCallRoutingPhone } from '../staff/call-routing-key';

/**
 * 4 Dec (docs/testing/telecmi-research-4dec.md): TeleCMI's documented call
 * reports carry neither our `custom` value nor the click-to-call `request_id`.
 * An outgoing report is then matched by the agent + the number called + the
 * time; an answered incoming call becomes an inbound call record; recordings
 * travel as a file reference.
 */
describe('TeleCMI call reports reaching our calls', () => {
  const KEY = 'telecmi_webhook_key_for_tests_32_chars_x';
  const T = 1_790_000_000_000;
  const saved: Record<string, string | undefined> = {};

  beforeAll(() => {
    for (const k of ['TELECMI_WEBHOOK_KEY', 'TELECMI_APP_ID', 'TELECMI_AGENTS']) saved[k] = process.env[k];
    process.env.TELECMI_WEBHOOK_KEY = KEY;
    process.env.TELECMI_APP_ID = '1111113';
    process.env.TELECMI_AGENTS = '{"9812300001":"103_1111113"}';
  });
  afterAll(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  function build() {
    const prisma = {
      callRecord: {
        findUnique: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn(),
        update: jest.fn(),
      },
      staff: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'old-staff', status: 'inactive', callRoutingPhone: encryptCallRoutingPhone('+919812300001') },
          { id: 'staff-1', status: 'active', callRoutingPhone: encryptCallRoutingPhone('+919812300001') },
          { id: 'staff-2', status: 'active', callRoutingPhone: encryptCallRoutingPhone('+919812300002') },
        ]),
      },
      jobSeeker: { findUnique: jest.fn().mockResolvedValue({ id: 'js-1', phone: '+919100000000', preferredCallWindowStart: null, preferredCallWindowEnd: null }) },
      business: { findUnique: jest.fn().mockResolvedValue(null) },
      referral: { findUnique: jest.fn().mockResolvedValue(null) },
      contactAttempt: { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn() },
    };
    const copyJob = { run: jest.fn().mockResolvedValue(undefined), schedule: jest.fn() };
    const followThrough = { onStatusChanged: jest.fn().mockResolvedValue(undefined) };
    const router = { identify: jest.fn().mockResolvedValue({ type: 'job_seeker', id: 'js-9', code: 'JS-00009', name: 'X', ownerStaffId: null }) };
    const telephony = { handleInboundCall: jest.fn() };
    const service = new CallService(
      prisma as never,
      {} as never,
      { generateCode: jest.fn().mockResolvedValue('CL-00001') } as never,
      {} as never,
      copyJob as never,
      {} as never,
      { now: () => new Date(T) } as never,
      telephony as never,
      {} as never,
      {} as never,
      { onCallEnded: jest.fn(), onCallAnswered: jest.fn() } as never,
      followThrough as never,
      {} as never,
      router as never,
    );
    return { service, prisma, copyJob, router, telephony };
  }

  type Row = { provider: string; providerCallId: string; subjectType: string | null; subjectId: string | null };
  /** findMany answers: open calls for the "still open" query, closed ones for the "already applied" query. */
  function calls(prisma: ReturnType<typeof build>['prisma'], open: Row[], closed: Row[] = []) {
    prisma.callRecord.findMany.mockImplementation(async ({ where }: { where: { providerStatus: { in?: string[]; notIn?: string[] } } }) =>
      where.providerStatus.in ? open : closed,
    );
  }
  const openQuery = (prisma: ReturnType<typeof build>['prisma']) =>
    prisma.callRecord.findMany.mock.calls.map((c: unknown[]) => (c[0] as { where: Record<string, unknown> }).where).find((w: { providerStatus?: { in?: unknown } }) => w.providerStatus?.in);

  // TeleCMI's documented outgoing answered report shape: no custom, no request_id.
  const outbound = {
    type: 'cdr',
    appid: 1111113,
    to: 9100000000,
    cmiuuid: 'cmi-out-1',
    status: 'answered',
    user: '103_1111113',
    time: T,
    direction: 'outbound',
    answeredsec: 42,
    click_to_call: 'true',
    record: 'true',
    filename: '1790000000000_1111113.mp3',
  };

  it('matches an outgoing report by the agent, the number called and the time, then updates that call', async () => {
    const { service, prisma } = build();
    calls(prisma, [
      { provider: 'telecmi', providerCallId: 'req-other', subjectType: 'job_seeker', subjectId: 'js-other' },
      { provider: 'telecmi', providerCallId: 'req-1', subjectType: 'job_seeker', subjectId: 'js-1' },
    ]);
    prisma.jobSeeker.findUnique.mockImplementation(async ({ where }: { where: { id?: string } }) =>
      where.id === 'js-other' ? { id: 'js-other', phone: '+919999999999' } : where.id === 'js-1' ? { id: 'js-1', phone: '+919100000000' } : null,
    );
    const applyStatus = jest.spyOn(service, 'applyStatus').mockResolvedValue({ id: 'cr-1', code: 'CL-1', unchanged: false });

    await service.applyTeleCmiReport(KEY, outbound);

    // The agent 103_1111113 is the calling phone 9812300001: the active staff member with it, not the old one.
    const where = openQuery(prisma) as { createdAt: { gte: Date; lte: Date } };
    expect(where).toMatchObject({ provider: 'telecmi', direction: 'outbound', staffId: 'staff-1', providerStatus: { in: ['initiated', 'ringing', 'answered'] } });
    expect(where.createdAt.gte).toEqual(new Date(T - 2 * 60 * 60_000));
    expect(where.createdAt.lte).toEqual(new Date(T + 10 * 60_000));
    expect(applyStatus).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'telecmi', providerCallId: 'req-1', status: 'completed', answered: true, durationSec: 42, recordingUrl: 'telecmi-file:1790000000000_1111113.mp3' }),
    );
  });

  it('ignores an outgoing report when the number, the agent or the open call does not match', async () => {
    const { service, prisma } = build();
    const applyStatus = jest.spyOn(service, 'applyStatus');
    calls(prisma, [{ provider: 'telecmi', providerCallId: 'req-1', subjectType: 'job_seeker', subjectId: 'js-1' }]);
    prisma.jobSeeker.findUnique.mockResolvedValue({ id: 'js-1', phone: '+919999999999' });
    expect(await service.applyTeleCmiReport(KEY, outbound)).toEqual({ ignored: 'no matching TeleCMI call' });
    // An agent id that is not in TELECMI_AGENTS: no lookup at all.
    prisma.callRecord.findMany.mockClear();
    expect(await service.applyTeleCmiReport(KEY, { ...outbound, user: '999_1111113' })).toEqual({ ignored: 'no matching TeleCMI call' });
    expect(prisma.callRecord.findMany).not.toHaveBeenCalled();
    expect(applyStatus).not.toHaveBeenCalled();
  });

  it('still prefers our own call record id (custom) or TeleCMI call id when the report carries one', async () => {
    const { service, prisma } = build();
    prisma.callRecord.findUnique.mockImplementation(async ({ where }: { where: { id?: string } }) =>
      where.id === 'cr-7' ? { provider: 'telecmi', providerCallId: 'req-7' } : null,
    );
    const applyStatus = jest.spyOn(service, 'applyStatus').mockResolvedValue({ id: 'cr-7', code: 'CL-7', unchanged: false });
    await service.applyTeleCmiReport(KEY, { ...outbound, custom: 'cr-7' });
    expect(applyStatus).toHaveBeenCalledWith(expect.objectContaining({ providerCallId: 'req-7' }));
    expect(prisma.callRecord.findMany).not.toHaveBeenCalled();
  });

  it('PR 271 review: refuses a report when the same agent has two open calls to the same number', async () => {
    const { service, prisma } = build();
    const applyStatus = jest.spyOn(service, 'applyStatus');
    calls(prisma, [
      { provider: 'telecmi', providerCallId: 'req-2', subjectType: 'job_seeker', subjectId: 'js-1' },
      { provider: 'telecmi', providerCallId: 'req-1', subjectType: 'job_seeker', subjectId: 'js-1' },
    ]);
    expect(await service.applyTeleCmiReport(KEY, outbound)).toEqual({ ignored: 'no matching TeleCMI call' });
    expect(applyStatus).not.toHaveBeenCalled();
  });

  it('PR 271 review: a repeated report goes back to the call it already closed, never to another open call', async () => {
    const { service, prisma } = build();
    const applyStatus = jest.spyOn(service, 'applyStatus').mockResolvedValue({ id: 'cr-1', code: 'CL-1', unchanged: true });
    // req-1 was closed by the first delivery (startedAt = the report time); req-2 is a later open call to the same number.
    calls(prisma,
      [{ provider: 'telecmi', providerCallId: 'req-2', subjectType: 'job_seeker', subjectId: 'js-1' }],
      [{ provider: 'telecmi', providerCallId: 'req-1', subjectType: 'job_seeker', subjectId: 'js-1' }]);
    await service.applyTeleCmiReport(KEY, outbound);
    expect(applyStatus).toHaveBeenCalledTimes(1);
    expect(applyStatus).toHaveBeenCalledWith(expect.objectContaining({ providerCallId: 'req-1' }));
    const applied = prisma.callRecord.findMany.mock.calls[0][0].where;
    expect(applied).toMatchObject({ provider: 'telecmi', direction: 'outbound', staffId: 'staff-1', providerStatus: { notIn: ['initiated', 'ringing', 'answered'] }, startedAt: new Date(T) });
  });

  it('PR 271 review: a closed call with this time but to another number is not a repeat', async () => {
    const { service, prisma } = build();
    const applyStatus = jest.spyOn(service, 'applyStatus').mockResolvedValue({ id: 'cr-2', code: 'CL-2', unchanged: false });
    prisma.jobSeeker.findUnique.mockImplementation(async ({ where }: { where: { id?: string } }) =>
      where.id === 'js-other' ? { id: 'js-other', phone: '+919999999999' } : where.id === 'js-1' ? { id: 'js-1', phone: '+919100000000' } : null,
    );
    calls(prisma,
      [{ provider: 'telecmi', providerCallId: 'req-2', subjectType: 'job_seeker', subjectId: 'js-1' }],
      [{ provider: 'telecmi', providerCallId: 'req-x', subjectType: 'job_seeker', subjectId: 'js-other' }]);
    await service.applyTeleCmiReport(KEY, outbound);
    expect(applyStatus).toHaveBeenCalledWith(expect.objectContaining({ providerCallId: 'req-2' }));
  });

  it('PR 271 review: through applyStatus, the same report twice closes one call and leaves the other open', async () => {
    const { service, prisma } = build();
    const rows: Record<string, { id: string; code: string; provider: string; providerCallId: string; providerStatus: string; staffId: string | null; answeredAt: Date | null; endedAt: Date | null; startedAt: Date | null; durationSec: number | null; direction: string; subjectType: string; subjectId: string }> = {
      'req-1': { id: 'cr-1', code: 'CL-1', provider: 'telecmi', providerCallId: 'req-1', providerStatus: 'initiated', staffId: null, answeredAt: null, endedAt: null, startedAt: null, durationSec: null, direction: 'outbound', subjectType: 'job_seeker', subjectId: 'js-1' },
    };
    prisma.callRecord.findUnique.mockImplementation(async ({ where }: { where: { provider_providerCallId?: { providerCallId: string } } }) =>
      (where.provider_providerCallId && rows[where.provider_providerCallId.providerCallId]) ?? null,
    );
    prisma.callRecord.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
      Object.assign(rows['req-1'], data);
      return rows['req-1'];
    });
    prisma.callRecord.findMany.mockImplementation(async ({ where }: { where: { providerStatus: { in?: string[]; notIn?: string[] }; startedAt?: Date } }) =>
      Object.values(rows).filter((r) => (where.providerStatus.in
        ? where.providerStatus.in.includes(r.providerStatus)
        : !where.providerStatus.notIn!.includes(r.providerStatus) && r.startedAt?.getTime() === where.startedAt?.getTime())),
    );
    await service.applyTeleCmiReport(KEY, outbound);
    expect(rows['req-1'].providerStatus).toBe('completed');
    // A second open call to the same number is placed, then TeleCMI repeats the first report.
    rows['req-2'] = { ...rows['req-1'], id: 'cr-2', code: 'CL-2', providerCallId: 'req-2', providerStatus: 'initiated', answeredAt: null, endedAt: null, startedAt: null, durationSec: null };
    prisma.callRecord.update.mockClear();
    await service.applyTeleCmiReport(KEY, outbound);
    expect(prisma.callRecord.update).not.toHaveBeenCalled();
    expect(rows['req-2'].providerStatus).toBe('initiated');
  });

  it('copies the recording of a matched answered outgoing call through the file reference', async () => {
    const { service, prisma, copyJob } = build();
    calls(prisma, [{ provider: 'telecmi', providerCallId: 'req-1', subjectType: 'job_seeker', subjectId: 'js-1' }]);
    const existing = { id: 'cr-1', code: 'CL-1', provider: 'telecmi', providerCallId: 'req-1', providerStatus: 'initiated', staffId: null, answeredAt: null, endedAt: null, startedAt: null, durationSec: null, direction: 'outbound' };
    prisma.callRecord.findUnique.mockImplementation(async ({ where }: { where: { provider_providerCallId?: { providerCallId: string } } }) =>
      where.provider_providerCallId?.providerCallId === 'req-1' ? existing : null,
    );
    prisma.callRecord.update.mockResolvedValue({ ...existing, providerStatus: 'completed', answered: true, subjectType: null, subjectId: null });
    await service.applyTeleCmiReport(KEY, outbound);
    expect(copyJob.run).toHaveBeenCalledWith('cr-1', 'telecmi-file:1790000000000_1111113.mp3');
  });

  // TeleCMI's documented incoming answered report shape.
  const inbound = {
    appid: 1111113,
    type: 'cdr',
    direction: 'inbound',
    cmiuuid: 'cmi-in-1',
    user: '103_1111113',
    status: 'answered',
    to: 9812300001,
    from: 9200000000,
    time: T,
    answeredsec: 117,
    team: 'Support_1111113',
    record: 'true',
    filename: '1790000000001_1111113.mp3',
  };

  it('an answered incoming call becomes an inbound call record with who answered and who called; its recording is copied like an outgoing one', async () => {
    const { service, prisma, copyJob, router } = build();
    prisma.callRecord.create.mockResolvedValue({ id: 'cr-in', code: 'CL-00001' });
    const result = await service.applyTeleCmiReport(KEY, inbound);
    expect(result).toEqual({ id: 'cr-in', code: 'CL-00001', unchanged: false });
    expect(router.identify).toHaveBeenCalledWith('9200000000');
    expect(prisma.callRecord.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        provider: 'telecmi',
        providerCallId: 'telecmi:cmi-in-1',
        direction: 'inbound',
        staffId: 'staff-1',
        subjectType: 'job_seeker',
        subjectId: 'js-9',
        providerStatus: 'completed',
        answered: true,
        durationSec: 117,
        announcementPlayed: false,
      }),
    });
    expect(copyJob.run).toHaveBeenCalledWith('cr-in', 'telecmi-file:1790000000001_1111113.mp3');
  });

  it('an incoming call whose copy fails is queued for another try, and the report still succeeds', async () => {
    const { service, prisma, copyJob } = build();
    prisma.callRecord.create.mockResolvedValue({ id: 'cr-in', code: 'CL-00001' });
    copyJob.run.mockRejectedValue(new Error('TeleCMI not ready'));
    expect(await service.applyTeleCmiReport(KEY, inbound)).toEqual({ id: 'cr-in', code: 'CL-00001', unchanged: false });
    expect(copyJob.schedule).toHaveBeenCalledWith('cr-in', 'telecmi-file:1790000000001_1111113.mp3');
  });

  it('an incoming call TeleCMI did not record (no record flag) keeps no recording and tries no copy', async () => {
    const { service, prisma, copyJob } = build();
    prisma.callRecord.create.mockResolvedValue({ id: 'cr-in', code: 'CL-00001' });
    await service.applyTeleCmiReport(KEY, { ...inbound, record: 'false', filename: undefined });
    expect(copyJob.run).not.toHaveBeenCalled();
    expect(copyJob.schedule).not.toHaveBeenCalled();
  });

  it('a repeated incoming report that already has its recording copied copies nothing again', async () => {
    const { service, prisma, copyJob } = build();
    prisma.callRecord.findUnique.mockResolvedValue({ id: 'cr-in', code: 'CL-00001', recordingStoragePath: 'calls/cr-in.audio' });
    expect(await service.applyTeleCmiReport(KEY, inbound)).toEqual({ id: 'cr-in', code: 'CL-00001', unchanged: true });
    expect(copyJob.run).not.toHaveBeenCalled();
  });

  it('a repeated incoming report for a call still without its recording copies it now', async () => {
    const { service, prisma, copyJob } = build();
    prisma.callRecord.findUnique.mockResolvedValue({ id: 'cr-in', code: 'CL-00001', recordingStoragePath: null });
    await service.applyTeleCmiReport(KEY, inbound);
    expect(copyJob.run).toHaveBeenCalledWith('cr-in', 'telecmi-file:1790000000001_1111113.mp3');
    expect(prisma.callRecord.create).not.toHaveBeenCalled();
  });

  it('a repeated incoming report changes nothing', async () => {
    const { service, prisma } = build();
    prisma.callRecord.findUnique.mockResolvedValue({ id: 'cr-in', code: 'CL-00001' });
    expect(await service.applyTeleCmiReport(KEY, inbound)).toEqual({ id: 'cr-in', code: 'CL-00001', unchanged: true });
    expect(prisma.callRecord.create).not.toHaveBeenCalled();
  });

  it('two copies of the same incoming report arriving together: the second is a no-op, not an error', async () => {
    const { service, prisma } = build();
    prisma.callRecord.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'cr-in', code: 'CL-00001' });
    prisma.callRecord.create.mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }));
    expect(await service.applyTeleCmiReport(KEY, inbound)).toEqual({ id: 'cr-in', code: 'CL-00001', unchanged: true });
  });

  it('an incoming call from an unknown number or an agent not in TELECMI_AGENTS is still kept, without a person or staff', async () => {
    const { service, prisma, router } = build();
    router.identify.mockResolvedValue(null);
    prisma.callRecord.create.mockResolvedValue({ id: 'cr-in', code: 'CL-00001' });
    await service.applyTeleCmiReport(KEY, { ...inbound, user: '555_1111113' });
    expect(prisma.callRecord.create).toHaveBeenCalledWith({ data: expect.objectContaining({ staffId: null, subjectType: null, subjectId: null }) });
  });

  it('an ignored report (a live event) logs only the reason and the field names, never a value', async () => {
    const { service } = build();
    const warn = jest.spyOn((service as unknown as { logger: { warn: (m: string) => void } }).logger, 'warn').mockImplementation(() => undefined);
    // 26 Dec 2026: `waiting` now shows the caller's number (see the ring tests below); a hangup event is still ignored.
    const event = { type: 'event', direction: 'inbound', cmiuuid: 'cmi-x', from: 9200000000, app_id: 1111113, time: T, status: 'hangup', 'bad key!': 1 };
    expect(await service.applyTeleCmiReport(KEY, event)).toEqual({ ignored: 'not a call report' });
    expect(warn).toHaveBeenCalledWith('TeleCMI report ignored: not a call report (fields: type,direction,cmiuuid,from,app_id,time,status)');
    expect(JSON.stringify(warn.mock.calls)).not.toContain('9200000000');
  });

  it('a wrong key is refused before anything is read', async () => {
    const { service, prisma } = build();
    await expect(service.applyTeleCmiReport('wrong', inbound)).rejects.toThrow('Invalid TeleCMI webhook key');
    expect(prisma.callRecord.findUnique).not.toHaveBeenCalled();
  });
  describe('live ringing events show the caller on the call bar (26 Dec 2026)', () => {
    const waiting = { type: 'event', direction: 'inbound', status: 'waiting', cmiuuid: 'cmi-r1', conversation_uuid: 'conv-1', from: 9200000000, to: 8000000000, app_id: 1111113, time: T };
    const agentLeg = { type: 'event', direction: 'outbound', status: 'ringing', cmiuuid: 'cmi-r2', conversation_uuid: 'conv-1', user: '103_1111113', team: 't1', app_id: 1111113, time: T };

    function withLive() {
      const made = build();
      const announceRinging = jest.fn().mockResolvedValue(2);
      Object.assign(made.router, { announceRinging });
      return { ...made, announceRinging };
    }

    it('a waiting event tells every signed-in call agent (no agent named), saves nothing and does not touch the call lists', async () => {
      const { service, prisma, telephony, announceRinging } = withLive();
      expect(await service.applyTeleCmiReport(KEY, waiting)).toEqual({ announced: 2 });
      expect(announceRinging).toHaveBeenCalledWith('9200000000', null);
      expect(telephony.handleInboundCall).not.toHaveBeenCalled();
      expect(prisma.callRecord.create).not.toHaveBeenCalled();
      expect(prisma.callRecord.update).not.toHaveBeenCalled();
    });

    it('the event TeleCMI sends for the agent it rings reaches that agent, with the number remembered from the waiting event', async () => {
      const { service, announceRinging } = withLive();
      await service.applyTeleCmiReport(KEY, waiting);
      announceRinging.mockClear();
      await service.applyTeleCmiReport(KEY, agentLeg);
      expect(announceRinging).toHaveBeenCalledWith('9200000000', 'staff-1');
    });

    it('an agent event for a call whose caller we never saw shows nothing; a repeated delivery shows nothing twice', async () => {
      const { service, announceRinging } = withLive();
      expect(await service.applyTeleCmiReport(KEY, { ...agentLeg, conversation_uuid: 'conv-unknown' })).toEqual({ ignored: 'ring of a call we have no caller for' });
      expect(announceRinging).not.toHaveBeenCalled();
      await service.applyTeleCmiReport(KEY, waiting);
      expect(await service.applyTeleCmiReport(KEY, waiting)).toEqual({ ignored: 'ring already shown' });
      expect(announceRinging).toHaveBeenCalledTimes(1);
    });

    it('never throws: a failing lookup is answered as ignored and logs no number', async () => {
      const { service, announceRinging } = withLive();
      const warn = jest.spyOn((service as unknown as { logger: { warn: (m: string) => void } }).logger, 'warn').mockImplementation(() => undefined);
      announceRinging.mockRejectedValue(new Error('database is down'));
      expect(await service.applyTeleCmiReport(KEY, waiting)).toEqual({ ignored: 'ring not shown' });
      expect(JSON.stringify(warn.mock.calls)).not.toContain('9200000000');
    });

    it('a ring for another app is refused like any other report', async () => {
      const { service } = withLive();
      await expect(service.applyTeleCmiReport(KEY, { ...waiting, app_id: 5 })).rejects.toThrow('Report for another TeleCMI app');
    });
  });
});
