import { AppModule } from '../../app.module';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { phoneProofHash } from '../../common/number-proof/number-proof.service';
import { recordRing, settleRings } from '../telephony/agent-ring';
import { encryptCallRoutingPhone } from '../staff/call-routing-key';
import { CallService } from './call.service';
import { keepLiveEventShape } from '../telephony/live-event-shapes';
import { mapTeleCmiReport } from '../telephony/telecmi';

/** Each ring of an agent's phone, against the real table: ring, answer, miss, two agents in turn, repeats. */
describe('AgentRing', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const tag = `${Date.now()}`;
  const staffIds: string[] = [];
  const at = new Date('2031-03-03T05:00:00.000Z');
  const later = (s: number) => new Date(at.getTime() + s * 1000);
  const phone = '9200000123';

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    for (const key of ['A', 'B']) {
      const s = await prisma.staff.create({ data: { code: `RG-${key}-${tag}`, name: `Ring ${key}`, role: 'call_agent', passwordHash: 'x', status: 'active' } });
      staffIds.push(s.id);
    }
  }, 120000);

  afterAll(async () => {
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  const ring = (staffId: string, callId: string) => recordRing(prisma, { staffId, callId, phone, at });
  const rows = (callId: string) => prisma.agentRing.findMany({ where: { providerCallId: callId }, orderBy: { rangAt: 'asc' } });
  const outcomes = async (callId: string) => Object.fromEntries((await rows(callId)).map((r) => [r.staffId, r.outcome]));

  it('ring then answer; repeats change nothing and no number is stored', async () => {
    const call = `c1-${tag}`;
    await ring(staffIds[0], call);
    await ring(staffIds[0], call);
    expect(await rows(call)).toHaveLength(1);
    expect((await rows(call))[0]).toMatchObject({ outcome: 'unknown', customerPhoneHash: phoneProofHash(phone) });
    expect(JSON.stringify(await rows(call))).not.toContain(phone);
    const end = { callIds: [call], phone, at: later(5), answered: true, answeredBy: staffIds[0] };
    await settleRings(prisma, end);
    await settleRings(prisma, end);
    expect((await rows(call))[0]).toMatchObject({ outcome: 'answered', answeredAt: later(5) });
    // A later "missed" report for the same call never undoes the answer.
    await settleRings(prisma, { callIds: [call], phone, at: later(6), answered: false });
    expect(await outcomes(call)).toEqual({ [staffIds[0]]: 'answered' });
  });

  it('ring then missed', async () => {
    const call = `c2-${tag}`;
    await ring(staffIds[0], call);
    await settleRings(prisma, { callIds: [call], phone, at: later(20), answered: false });
    expect(await outcomes(call)).toEqual({ [staffIds[0]]: 'missed' });
  });

  it('two agents in turn: the first misses, the second answers (also when the report has another call id)', async () => {
    for (const [call, reportIds] of [[`c3-${tag}`, [`c3-${tag}`]], [`c4-${tag}`, [`other-${tag}`]]] as const) {
      await ring(staffIds[0], call);
      await ring(staffIds[1], call);
      await settleRings(prisma, { callIds: [...reportIds], phone, at, durationSec: 60, answered: true, answeredBy: staffIds[1] });
      expect(await outcomes(call)).toEqual({ [staffIds[0]]: 'missed', [staffIds[1]]: 'answered' });
    }
  });

  it('documented events: both agents of a Ring All team get a ring, settled by the report; shapes keep no number', async () => {
    const saved = { app: process.env.TELECMI_APP_ID, key: process.env.TELECMI_WEBHOOK_KEY, agents: process.env.TELECMI_AGENTS };
    const key = 'k'.repeat(40);
    const phones = [0, 1].map((i) => `92${tag.slice(-7)}${i}`);
    const agents = [`5007_${tag.slice(-8)}`, `5006_${tag.slice(-8)}`];
    Object.assign(process.env, {
      TELECMI_APP_ID: '1111113',
      TELECMI_WEBHOOK_KEY: key,
      TELECMI_AGENTS: JSON.stringify({ [phones[0]]: agents[0], [phones[1]]: agents[1] }),
    });
    const convs = [`all1-${tag}`, `all2-${tag}`];
    try {
      await prisma.teleCmiLiveEventShape.deleteMany({});
      for (const [i, id] of staffIds.entries()) await prisma.staff.update({ where: { id }, data: { callRoutingPhone: encryptCallRoutingPhone(phones[i]) } });
      const calls = app.get(CallService);
      const caller = `94${tag.slice(-8)}`;
      const base = (conv: string) => ({ app_id: 1111113, time: Date.now(), conversation_uuid: conv });
      const legB = (conv: string, user: string) => calls.applyTeleCmiReport(key, { ...base(conv), leg: 'b', type: 'event', status: 'started', direction: 'outbound', team: 'Support_1111113', user, cmiuuid: `${conv}-${user}`, from: caller });
      for (const conv of convs) {
        // The first call has no caller event (lost, or not sent): the rings are still recorded.
        if (conv === convs[1]) await calls.applyTeleCmiReport(key, { ...base(conv), type: 'event', direction: 'inbound', status: 'waiting', cmiuuid: conv, from: caller });
        for (const user of agents) await legB(conv, user);
        expect(await outcomes(conv)).toEqual({ [staffIds[0]]: 'unknown', [staffIds[1]]: 'unknown' });
      }
      const cdr = (conv: string) => ({ appid: 1111113, type: 'cdr', direction: 'inbound', cmiuuid: conv, conversation_uuid: conv, from: caller, team: 'Support_1111113', time: Date.now() });
      await calls.applyTeleCmiReport(key, { ...cdr(convs[0]), status: 'answered', user: agents[1], answeredsec: 11 });
      await calls.applyTeleCmiReport(key, { ...cdr(convs[1]), status: 'missed', hangup_reason: 'recv_bye' });
      expect(await outcomes(convs[0])).toEqual({ [staffIds[0]]: 'missed', [staffIds[1]]: 'answered' });
      expect(await outcomes(convs[1])).toEqual({ [staffIds[0]]: 'missed', [staffIds[1]]: 'missed' });

      const shapes = await calls.liveEventShapes();
      expect(shapes).toHaveLength(5);
      expect(shapes.filter((s) => s.result.startsWith('ring recorded'))).toHaveLength(4);
      expect(JSON.stringify(shapes)).not.toContain(caller);
      expect(JSON.stringify(shapes)).not.toContain(tag);
    } finally {
      for (const [name, value] of [['TELECMI_APP_ID', saved.app], ['TELECMI_WEBHOOK_KEY', saved.key], ['TELECMI_AGENTS', saved.agents]] as const) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
      await prisma.callRecord.deleteMany({ where: { providerCallId: `telecmi:${convs[0]}` } });
      await prisma.callbackTask.deleteMany({ where: { callId: `telecmi:${convs[1]}` } });
      await prisma.teleCmiLiveEventShape.deleteMany({});
    }
  }, 60000);

  it('only the last 200 live-event shapes are kept', async () => {
    await prisma.teleCmiLiveEventShape.deleteMany({});
    for (let i = 0; i < 203; i++) await keepLiveEventShape(prisma, { type: 'event', status: 'hangup' }, 'not a call report');
    expect(await prisma.teleCmiLiveEventShape.count()).toBe(200);
    await prisma.teleCmiLiveEventShape.deleteMany({});
  }, 60000);

  it("TeleCMI's report carries the conversation id of the ring events through", () => {
    const report = mapTeleCmiReport(
      { type: 'cdr', direction: 'inbound', status: 'missed', cmiuuid: 'u1', conversation_uuid: 'conv-9', from: 9200000123, app_id: 1, time: at.getTime() },
      '1',
      at,
    );
    expect(report).toMatchObject({ kind: 'missed_inbound', conversationId: 'conv-9' });
  });

  it('the webhook sequence: two agents rung in turn, the first misses, the second answers; a second call is missed', async () => {
    const saved = { app: process.env.TELECMI_APP_ID, key: process.env.TELECMI_WEBHOOK_KEY, agents: process.env.TELECMI_AGENTS };
    const key = 'k'.repeat(40);
    const phones = [0, 1].map((i) => `91${tag.slice(-7)}${i}`);
    Object.assign(process.env, {
      TELECMI_APP_ID: '1111113',
      TELECMI_WEBHOOK_KEY: key,
      TELECMI_AGENTS: JSON.stringify({ [phones[0]]: `201_${tag}`, [phones[1]]: `202_${tag}` }),
    });
    try {
      for (const [i, id] of staffIds.entries()) await prisma.staff.update({ where: { id }, data: { callRoutingPhone: encryptCallRoutingPhone(phones[i]) } });
      const calls = app.get(CallService);
      const base = () => ({ app_id: 1111113, time: Date.now() });
      const caller = `93${tag.slice(-8)}`;
      const waiting = (conv: string) => calls.applyTeleCmiReport(key, { ...base(), type: 'event', direction: 'inbound', status: 'waiting', cmiuuid: `w-${conv}`, conversation_uuid: conv, from: caller });
      const rings = (conv: string, agent: string) => calls.applyTeleCmiReport(key, { ...base(), type: 'event', direction: 'outbound', status: 'ringing', cmiuuid: `l-${conv}-${agent}`, conversation_uuid: conv, user: agent });

      const first = `seq1-${tag}`;
      await waiting(first);
      await rings(first, `201_${tag}`);
      await rings(first, `201_${tag}`);
      await rings(first, `202_${tag}`);
      const cdr = { ...base(), type: 'cdr', direction: 'inbound', status: 'answered', cmiuuid: `cdr-${first}`, conversation_uuid: first, from: caller, user: `202_${tag}`, answeredsec: 30 };
      await calls.applyTeleCmiReport(key, cdr);
      await calls.applyTeleCmiReport(key, cdr);
      expect(await outcomes(first)).toEqual({ [staffIds[0]]: 'missed', [staffIds[1]]: 'answered' });

      const second = `seq2-${tag}`;
      await waiting(second);
      await rings(second, `201_${tag}`);
      await calls.applyTeleCmiReport(key, { ...base(), type: 'cdr', direction: 'inbound', status: 'missed', cmiuuid: `cdr-${second}`, conversation_uuid: second, from: caller });
      expect(await outcomes(second)).toEqual({ [staffIds[0]]: 'missed' });
    } finally {
      for (const [name, value] of [['TELECMI_APP_ID', saved.app], ['TELECMI_WEBHOOK_KEY', saved.key], ['TELECMI_AGENTS', saved.agents]] as const) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
      await prisma.callRecord.deleteMany({ where: { providerCallId: `telecmi:cdr-seq1-${tag}` } });
      await prisma.callbackTask.deleteMany({ where: { callId: `telecmi:cdr-seq2-${tag}` } });
    }
  }, 60000);
});
