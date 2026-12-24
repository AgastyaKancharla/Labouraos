import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { encryptCallRoutingPhone } from '../staff/call-routing-key';
import { CallService } from './call.service';
import { MemoryRecordingStorage, RECORDING_DOWNLOADER, RECORDING_STORAGE } from './recording-storage';

jest.setTimeout(180000);

/**
 * 23 Dec 2026 (owner, 22 Dec): incoming calls are recorded too. Their TeleCMI report is ingested and the file copied exactly
 * like an outgoing one (same path, same storage), played through the same route with the same audit log, and found by the CEO
 * Quality picks. Before this, only the outgoing path copied the file.
 */
describe('Incoming call recordings', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let calls: CallService;
  const storage = new MemoryRecordingStorage();
  const downloaded: string[] = [];
  const stamp = String(Date.now());
  const staffIds: string[] = [];
  const callIds: string[] = [];
  const KEY = 'telecmi_webhook_key_for_tests_32_chars_x';
  const APP = '9911223';
  const saved: Record<string, string | undefined> = {};
  const agentPhone = `98${stamp.slice(-8)}`;
  type P = { id: string; role: string; code: string };
  let ceo: P;
  let agent: P;
  const token = (p: P) => jwt.sign({ sub: p.id, email: `${p.id}@laboura.local`, role: p.role, code: p.code });
  const get = (p: P, path: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${token(p)}`);
  async function make(role: string, prefix: string, extra: Record<string, unknown> = {}): Promise<P> {
    const row = await prisma.staff.create({
      data: { code: `${prefix}-${stamp}`, name: `${prefix} Person`, email: `${prefix.toLowerCase()}.${stamp}@laboura.local`, passwordHash: 'hash', role, status: 'active', ...extra },
    });
    staffIds.push(row.id);
    return row;
  }
  const report = (over: Record<string, unknown>) => ({
    appid: APP, type: 'cdr', direction: 'inbound', cmiuuid: `in-${stamp}-${Math.random().toString(36).slice(2, 8)}`, user: `103_${APP}`, status: 'answered',
    to: 9812300001, from: 9200000000, time: Date.now(), answeredsec: 95, record: 'true', filename: `${Date.now()}_${APP}.mp3`, ...over,
  });

  beforeAll(async () => {
    for (const k of ['TELECMI_WEBHOOK_KEY', 'TELECMI_APP_ID', 'TELECMI_AGENTS']) saved[k] = process.env[k];
    process.env.TELECMI_WEBHOOK_KEY = KEY;
    process.env.TELECMI_APP_ID = APP;
    process.env.TELECMI_AGENTS = JSON.stringify({ [agentPhone]: `103_${APP}` });
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RECORDING_STORAGE).useValue(storage)
      .overrideProvider(RECORDING_DOWNLOADER).useValue({ download: async (ref: string) => { downloaded.push(ref); return Buffer.from('audio'); } })
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    calls = app.get(CallService);
    ceo = await make('ceo', 'CEOIR');
    const manager = await make('manager', 'MGRIR', { reportsToId: ceo.id });
    const lead = await make('team_lead', 'TLIR', { reportsToId: manager.id, teamName: 'Team IR' });
    agent = await make('call_agent', 'CAIR', { reportsToId: lead.id, teamLeadId: lead.id, callRoutingPhone: encryptCallRoutingPhone(`+91${agentPhone}`) });
  });

  afterAll(async () => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.callRecord.deleteMany({ where: { id: { in: callIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('an answered incoming call report is saved with its recording copied to storage, like an outgoing call', async () => {
    const r = report({});
    const out = (await calls.applyTeleCmiReport(KEY, r)) as { id: string; unchanged: boolean };
    callIds.push(out.id);
    expect(out.unchanged).toBe(false);
    const row = await prisma.callRecord.findUniqueOrThrow({ where: { id: out.id } });
    expect(row.direction).toBe('inbound');
    expect(row.staffId).toBe(agent.id);
    expect(row.answered).toBe(true);
    expect(row.recordingStoragePath).toBe(`calls/${row.id}.audio`);
    expect(storage.has(row.recordingStoragePath as string)).toBe(true);
    expect(downloaded).toContain(`telecmi-file:${r.filename}`);
    // A repeat of the same report copies nothing again.
    const before = downloaded.length;
    expect(((await calls.applyTeleCmiReport(KEY, r)) as { unchanged: boolean }).unchanged).toBe(true);
    expect(downloaded.length).toBe(before);
  });

  it('an incoming call TeleCMI did not record has no recording and no copy is tried', async () => {
    const before = downloaded.length;
    const out = (await calls.applyTeleCmiReport(KEY, report({ record: 'false', filename: undefined }))) as { id: string };
    callIds.push(out.id);
    const row = await prisma.callRecord.findUniqueOrThrow({ where: { id: out.id } });
    expect(row.recordingStoragePath).toBeNull();
    expect(downloaded.length).toBe(before);
  });

  it('outgoing calls are unchanged: the same status path still copies the recording to the same place', async () => {
    const out = await calls.applyStatus({
      provider: 'telecmi', providerCallId: `out-${stamp}`, status: 'completed', answered: true, startedAt: new Date(), answeredAt: new Date(), endedAt: new Date(), durationSec: 60,
      recordingUrl: `telecmi-file:out_${stamp}.mp3`, direction: 'outbound',
    });
    callIds.push(out.id);
    const row = await prisma.callRecord.findUniqueOrThrow({ where: { id: out.id } });
    expect(row.direction).toBe('outbound');
    expect(row.recordingStoragePath).toBe(`calls/${row.id}.audio`);
  });

  it('the agent and the CEO play an incoming recording through the same route, and every play is audit-logged', async () => {
    const rec = await prisma.callRecord.findFirstOrThrow({ where: { id: { in: callIds }, direction: 'inbound', recordingStoragePath: { not: null } } });
    const own = await get(agent, `/calls/${rec.id}/recording`);
    expect(own.status).toBe(200);
    expect(own.body.url).toContain(`calls/${rec.id}.audio`);
    expect((await get(ceo, `/calls/${rec.id}/recording`)).status).toBe(200);
    const plays = await prisma.auditLog.findMany({ where: { action: 'call.recording.listened', entityCode: rec.code } });
    expect(plays.map((p) => p.actorId).sort()).toEqual([agent.id, ceo.id].sort());
    // An incoming call with no recording gives nothing to play.
    const none = await prisma.callRecord.findFirstOrThrow({ where: { id: { in: callIds }, direction: 'inbound', recordingStoragePath: null } });
    expect((await get(ceo, `/calls/${none.id}/recording`)).status).toBe(404);
  });

  it('the history list marks an incoming answered call with a recording as playable (hasRecording), like an outgoing one', async () => {
    const rec = await prisma.callRecord.findFirstOrThrow({ where: { id: { in: callIds }, direction: 'inbound', recordingStoragePath: { not: null } } });
    const res = await get(agent, '/call-tab/recent');
    expect(res.status).toBe(200);
    const row = (res.body as Array<{ id: string; hasRecording: boolean; direction: string }>).find((c) => c.id === rec.id);
    expect(row).toMatchObject({ direction: 'inbound', hasRecording: true });
  });

  it('CEO Quality picks include an incoming answered call that has a recording, and leave out one without', async () => {
    const res = await get(ceo, `/ceo/quality/picks/${agent.id}`);
    expect(res.status).toBe(200);
    const picked = res.body.agents[0].picks.map((p: { callId: string }) => p.callId);
    const withRec = await prisma.callRecord.findFirstOrThrow({ where: { id: { in: callIds }, direction: 'inbound', recordingStoragePath: { not: null } } });
    const without = await prisma.callRecord.findFirstOrThrow({ where: { id: { in: callIds }, direction: 'inbound', recordingStoragePath: null } });
    expect(picked).toContain(withRec.id);
    expect(picked).not.toContain(without.id);
  });
});
