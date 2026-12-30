import { LiveEventsService } from '../../common/live/live-events.service';
import type { PrismaService } from '../../common/prisma/prisma.service';
import { encryptCallRoutingPhone } from '../staff/call-routing-key';
import { TeleCmiStatusKeeper, statusForAttendance } from './telecmi-status-keeper.service';

/** Owner, 30 Dec 2026: only an Active agent may be rung, whatever his browser last told TeleCMI. */
describe('TeleCmiStatusKeeper', () => {
  const saved = { ...process.env };
  const PHONES: Record<string, string> = { sahana: '9812300001', naseema: '9812300002' };
  let status: Record<string, string | null>;
  let sent: Array<{ id: string; status: string }>;
  let answer: () => Promise<unknown>;
  let live: LiveEventsService;
  let keeper: TeleCmiStatusKeeper;
  const settle = () => new Promise((r) => setTimeout(r, 20));

  beforeEach(() => {
    Object.assign(process.env, {
      CALL_ROUTING_KEY: 'browser_phone_routing_key_32_characters',
      TELECMI_PLATFORM: 'chub',
      TELECMI_APP_ID: '33339475',
      TELECMI_SECRET: 'app-secret',
      TELECMI_AGENTS: JSON.stringify({ [PHONES.sahana]: '5008_1', [PHONES.naseema]: '5010_1' }),
    });
    status = { sahana: 'available', naseema: 'available' };
    sent = [];
    answer = async () => ({ code: 200 });
    jest.spyOn(global, 'fetch' as never).mockImplementation((async (_url: string, init: { body: string }) => {
      const body = JSON.parse(init.body);
      sent.push({ id: body.id, status: body.status });
      const json = await answer();
      return { ok: true, json: async () => json };
    }) as never);
    const prisma = {
      staff: {
        findUnique: async ({ where }: { where: { id: string } }) => ({ callRoutingPhone: encryptCallRoutingPhone(`+91${PHONES[where.id]}`) }),
        findMany: async () => Object.keys(PHONES).map((id) => ({ id })),
      },
      attendanceSegment: {
        findFirst: async ({ where }: { where: { staffId: string } }) => (status[where.staffId] ? { status: status[where.staffId] } : null),
        findMany: async ({ where }: { where: { status: { notIn: string[] } } }) =>
          Object.entries(status).filter(([, s]) => s && !where.status.notIn.includes(s)).map(([staffId]) => ({ staffId })),
      },
    } as unknown as PrismaService;
    live = new LiveEventsService();
    keeper = new TeleCmiStatusKeeper(prisma, live);
    keeper.onModuleInit();
  });
  afterEach(() => {
    keeper.onModuleDestroy();
    process.env = { ...saved };
    jest.restoreAllMocks();
  });

  it('online passes only for Active and on a call', () => {
    for (const s of ['team_meeting', 'training', 'one_to_one', 'system_problem', 'short_break', 'lunch', 'after_call_notes', 'idle', 'start_of_day']) {
      expect(statusForAttendance('online', s)).toBe('break');
    }
    expect(statusForAttendance('online', 'available')).toBe('online');
    expect(statusForAttendance('online', 'on_call')).toBe('online');
    expect(statusForAttendance('online', null)).toBe('online');
    expect(statusForAttendance('offline', 'lunch')).toBe('offline');
  });

  it('a late "online" from the browser in a meeting is sent as break', async () => {
    status.sahana = 'team_meeting';
    await expect(keeper.say('sahana', '5008_1', 'online')).resolves.toBe(true);
    expect(sent).toEqual([{ id: '5008_1', status: 'break' }]);
  });

  it('a status change to a break tells TeleCMI at once; a change to Active is left to the screen', async () => {
    status.naseema = 'short_break';
    live.publish('naseema', 'attendance_status', { status: 'short_break' });
    live.publish('sahana', 'attendance_status', { status: 'available' });
    await settle();
    expect(sent).toEqual([{ id: '5010_1', status: 'break' }]);
  });

  it('when a call arrives, only the people who are not Active are held', async () => {
    status.sahana = 'lunch';
    await expect(keeper.holdEveryoneNotActive()).resolves.toBe(1);
    expect(sent).toEqual([{ id: '5008_1', status: 'break' }]);
  });

  it('back to Active while a break report is still on its way: online is sent last', async () => {
    let release: () => void = () => undefined;
    status.sahana = 'short_break';
    answer = () => new Promise((r) => { release = () => r({ code: 200 }); });
    const held = keeper.hold('sahana');
    await settle();
    status.sahana = 'available';
    const said = keeper.say('sahana', '5008_1', 'online');
    await settle();
    expect(sent.map((s) => s.status)).toEqual(['break']);
    answer = async () => ({ code: 200 });
    release();
    await Promise.all([held, said]);
    expect(sent.map((s) => s.status)).toEqual(['break', 'online']);
  });

  it('TeleCMI down or refusing never throws, and nothing is sent without TeleCMI settings', async () => {
    status.sahana = 'lunch';
    answer = async () => { throw new Error('down'); };
    await expect(keeper.hold('sahana')).resolves.toBe(false);
    delete process.env.TELECMI_SECRET;
    sent = [];
    await expect(keeper.holdEveryoneNotActive()).resolves.toBe(0);
    expect(sent).toEqual([]);
  });
});
