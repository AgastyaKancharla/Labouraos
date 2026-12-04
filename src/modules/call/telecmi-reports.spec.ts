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
    prisma.callRecord.findMany.mockResolvedValue([
      { provider: 'telecmi', providerCallId: 'req-other', subjectType: 'job_seeker', subjectId: 'js-other' },
      { provider: 'telecmi', providerCallId: 'req-1', subjectType: 'job_seeker', subjectId: 'js-1' },
    ]);
    prisma.jobSeeker.findUnique.mockImplementation(async ({ where }: { where: { id?: string } }) =>
      where.id === 'js-other' ? { id: 'js-other', phone: '+919999999999' } : where.id === 'js-1' ? { id: 'js-1', phone: '+919100000000' } : null,
    );
    const applyStatus = jest.spyOn(service, 'applyStatus').mockResolvedValue({ id: 'cr-1', code: 'CL-1', unchanged: false });

    await service.applyTeleCmiReport(KEY, outbound);

    // The agent 103_1111113 is the calling phone 9812300001: the active staff member with it, not the old one.
    const where = prisma.callRecord.findMany.mock.calls[0][0].where;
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
    prisma.callRecord.findMany.mockResolvedValue([{ provider: 'telecmi', providerCallId: 'req-1', subjectType: 'job_seeker', subjectId: 'js-1' }]);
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

  it('copies the recording of a matched answered outgoing call through the file reference', async () => {
    const { service, prisma, copyJob } = build();
    prisma.callRecord.findMany.mockResolvedValue([{ provider: 'telecmi', providerCallId: 'req-1', subjectType: 'job_seeker', subjectId: 'js-1' }]);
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

  it('an answered incoming call becomes an inbound call record with who answered and who called; no recording copy yet', async () => {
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
    expect(copyJob.run).not.toHaveBeenCalled();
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
    const event = { type: 'event', direction: 'inbound', cmiuuid: 'cmi-x', from: 9200000000, app_id: 1111113, time: T, status: 'waiting', 'bad key!': 1 };
    expect(await service.applyTeleCmiReport(KEY, event)).toEqual({ ignored: 'not a call report' });
    expect(warn).toHaveBeenCalledWith('TeleCMI report ignored: not a call report (fields: type,direction,cmiuuid,from,app_id,time,status)');
    expect(JSON.stringify(warn.mock.calls)).not.toContain('9200000000');
  });

  it('a wrong key is refused before anything is read', async () => {
    const { service, prisma } = build();
    await expect(service.applyTeleCmiReport('wrong', inbound)).rejects.toThrow('Invalid TeleCMI webhook key');
    expect(prisma.callRecord.findUnique).not.toHaveBeenCalled();
  });
});
