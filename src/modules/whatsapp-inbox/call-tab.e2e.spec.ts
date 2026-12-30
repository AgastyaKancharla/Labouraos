import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceService } from '../attendance/attendance.service';
import { encryptCallRoutingPhone } from '../staff/call-routing-key';
import { liveKeyOf, phoneHash } from '../call/contact-block';
import { extensionOfAgent } from './call-tab.service';
import { resolveRegistrationPrefill } from './lead-call.service';
import { decryptDialledNumber, encryptDialledNumber } from './dialled-number';

/** 7 Dec: the Call tab's dial pad, recent calls and the team to hand a call to. */
describe('Call tab (dial pad, recent calls, team)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = String(Date.now());
  const staffIds: string[] = [];
  const seekerIds: string[] = [];
  let n = 0;
  const newPhone = () => `+9178${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;
  type S = { id: string; role: string; code: string; phone: string };
  let agent: S;
  let lead: S;
  let field: S;
  const bearer = (s: S) => `Bearer ${jwt.sign({ sub: s.id, role: s.role, code: s.code, email: null })}`;
  const api = () => request(app.getHttpServer());

  async function makeStaff(role: string): Promise<S> {
    const phone = newPhone();
    const i = staffIds.length;
    const s = await prisma.staff.create({
      data: {
        code: `CT-${role.slice(0, 3).toUpperCase()}-${stamp}-${i}`,
        name: `Tab ${role} ${i}`,
        email: `ct-${role}-${stamp}-${i}@laboura.local`,
        passwordHash: await bcrypt.hash('Tab-Password-1', 4),
        role,
        status: 'active',
        callRoutingPhone: encryptCallRoutingPhone(phone),
      },
    });
    staffIds.push(s.id);
    return { id: s.id, role: s.role, code: s.code, phone };
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    agent = await makeStaff('call_agent');
    lead = await makeStaff('team_lead');
    field = await makeStaff('field_agent');
    process.env.TELECMI_AGENTS = JSON.stringify({ [agent.phone.slice(-10)]: '101_1111112', [lead.phone.slice(-10)]: '102_1111112' });
    await app.get(AttendanceService).login(agent.id, {});
    await app.get(AttendanceService).setStatus(agent.id, 'available');
  }, 120000);

  afterAll(async () => {
    delete process.env.TELECMI_AGENTS;
    await prisma.contactBlock.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.consent.deleteMany({ where: { subjectType: 'job_seeker', subjectId: { in: seekerIds } } });
    await prisma.callbackTask.deleteMany({ where: { callId: { startsWith: `ct-${stamp}` } } });
    await prisma.callRecord.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.jobSeekerTrade.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.attendanceDay?.deleteMany?.({ where: { staffId: { in: staffIds } } }).catch(() => undefined);
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } }).catch(() => undefined);
    await app.close();
  });

  it('extension of a TeleCMI agent id is the part before the underscore', () => {
    expect(extensionOfAgent('101_1111112')).toBe('101');
    expect(extensionOfAgent('bad id_1')).toBeNull();
  });

  it('a number on a record is not dialled: the answer says whose it is, so the screen calls through the record', async () => {
    const phone = newPhone();
    const seeker = await prisma.jobSeeker.create({
      data: { code: `JS-C${stamp.slice(-5)}`, name: 'Known Person', phone, minSalary: 1500000, maxSalary: 1800000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'lead', trades: { create: { trade: 'Cook', isPrimary: true } } },
    });
    seekerIds.push(seeker.id);
    const res = await api().post('/call-tab/dial').set('Authorization', bearer(agent)).send({ phone: phone.slice(-10) });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ known: true, subjectType: 'job_seeker', subjectId: seeker.id });
    expect(await prisma.callRecord.count({ where: { staffId: agent.id } })).toBe(0);
  });

  it('a number with no record is dialled as an unknown number and returns a reference to add the details after the call', async () => {
    const phone = newPhone();
    const res = await api().post('/call-tab/dial').set('Authorization', bearer(agent)).send({ phone });
    expect(res.status).toBe(200);
    expect(res.body.known).toBe(false);
    expect(res.body.callRecordId).toBeTruthy();
    expect(resolveRegistrationPrefill(res.body.prefill, agent.id, new Date())).toBe(phone);
    expect(resolveRegistrationPrefill(res.body.prefill, lead.id, new Date())).toBeNull();
    const record = await prisma.callRecord.findUniqueOrThrow({ where: { id: res.body.callRecordId } });
    expect(record).toMatchObject({ subjectType: null, subjectId: null, staffId: agent.id, purpose: 'general' });
  });

  it('a do-not-call number is refused, a bad number is refused, and a field agent cannot use the dial pad', async () => {
    const phone = newPhone();
    const seeker = await prisma.jobSeeker.create({
      data: { code: `JS-D${stamp.slice(-5)}`, name: 'Blocked Person', phone, minSalary: 1500000, maxSalary: 1800000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'lead', trades: { create: { trade: 'Cook', isPrimary: true } } },
    });
    seekerIds.push(seeker.id);
    await prisma.contactBlock.create({
      data: { subjectType: 'job_seeker', subjectId: seeker.id, kind: 'do_not_call', phoneHash: phoneHash(phone), byStaffId: lead.id, liveKey: liveKeyOf({ subjectType: 'job_seeker', subjectId: seeker.id }, 'do_not_call') },
    });
    const blocked = await api().post('/call-tab/dial').set('Authorization', bearer(agent)).send({ phone });
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('DO_NOT_CALL');
    await api().post('/call-tab/dial').set('Authorization', bearer(agent)).send({ phone: '12345' }).expect(400);
    await api().post('/call-tab/dial').set('Authorization', bearer(agent)).send({}).expect(400);
    await api().post('/call-tab/dial').set('Authorization', bearer(field)).send({ phone: newPhone() }).expect(403);
  });

  it('recent calls are the asker\'s own, newest first, with the person\'s name when there is one', async () => {
    const res = await api().get('/call-tab/recent').set('Authorization', bearer(agent));
    expect(res.status).toBe(200);
    expect(res.body.length).toBeGreaterThanOrEqual(1);
    expect(res.body[0]).toMatchObject({ direction: 'outbound', name: null });
    const other = await api().get('/call-tab/recent').set('Authorization', bearer(lead));
    expect(other.body).toEqual([]);
  });

  describe('the call log: dialled, received, missed, "Call again" and "Register"', () => {
    const noTenDigits = (body: unknown) => JSON.stringify(body, (key, value) => (key === 'id' || key === 'at' ? undefined : value));
    let dialledPhone: string;
    let dialledRowId: string;
    let missedTaskId: string;
    let missedPhone: string;

    it('a dialled new number keeps its number sealed on the server and the log shows only the last 4 digits', async () => {
      dialledPhone = newPhone();
      const res = await api().post('/call-tab/dial').set('Authorization', bearer(agent)).send({ phone: dialledPhone });
      expect(res.status).toBe(200);
      dialledRowId = res.body.callRecordId;
      const record = await prisma.callRecord.findUniqueOrThrow({ where: { id: dialledRowId } });
      expect(record.dialledPhoneEncrypted).toBeTruthy();
      expect(record.dialledPhoneEncrypted).not.toContain(dialledPhone.slice(-10));
      expect(decryptDialledNumber(record.dialledPhoneEncrypted as string)).toBe(dialledPhone);
      expect(record.dialledPhoneLast4).toBe(dialledPhone.slice(-4));
      const log = await api().get('/call-tab/recent').set('Authorization', bearer(agent));
      const row = log.body.find((r: { id: string }) => r.id === dialledRowId);
      expect(row).toMatchObject({ kind: 'dialled', direction: 'outbound', name: null, last4: dialledPhone.slice(-4), canRedial: true, canRegister: true });
      expect(noTenDigits(log.body)).not.toMatch(/\d{10}/);
      expect(noTenDigits(log.body)).not.toContain(dialledPhone.slice(-10));
    });

    it('missed incoming calls handed to this person are in the log (newest first), as the last 4 digits only; others\' are not', async () => {
      missedPhone = newPhone();
      const mine = await prisma.callbackTask.create({ data: { callId: `ct-${stamp}-m1`, phone: missedPhone, status: 'assigned', assignedToStaffId: agent.id, assignedAt: new Date() } });
      missedTaskId = mine.id;
      await prisma.callbackTask.create({ data: { callId: `ct-${stamp}-m2`, phone: newPhone(), status: 'assigned', assignedToStaffId: lead.id, assignedAt: new Date() } });
      const log = await api().get('/call-tab/recent').set('Authorization', bearer(agent));
      expect(log.status).toBe(200);
      const row = log.body.find((r: { id: string }) => r.id === missedTaskId);
      expect(row).toMatchObject({ kind: 'missed', direction: 'inbound', status: 'missed', answered: false, name: null, last4: missedPhone.slice(-4), canRedial: true, canRegister: true });
      expect(log.body[0].id).toBe(missedTaskId);
      expect(noTenDigits(log.body)).not.toMatch(/\d{10}/);
      const theirs = await api().get('/call-tab/recent').set('Authorization', bearer(lead));
      expect(theirs.body).toHaveLength(1);
      expect(theirs.body[0]).toMatchObject({ kind: 'missed' });
    });

    it('23 Dec: 120 open missed people (many tasks each) are ALL reachable, one row per person, newest first, in pages; true total; others\' not shown', async () => {
      const owner = await makeStaff('call_agent');
      const other = await makeStaff('call_agent');
      const base = Date.now() - 3_600_000;
      const phones = Array.from({ length: 120 }, (_, i) => `+9170${stamp.slice(-4)}${String(i).padStart(4, '0')}`);
      const rows = [];
      let k = 0;
      for (let i = 0; i < phones.length; i += 1) {
        for (let j = 0; j < 3; j += 1) {
          rows.push({ callId: `ct-${stamp}-bulk-${k += 1}`, phone: phones[i], status: 'assigned', assignedToStaffId: owner.id, assignedAt: new Date(), createdAt: new Date(base + i * 1000 + j) });
        }
      }
      rows.push({ callId: `ct-${stamp}-bulk-done`, phone: newPhone(), status: 'completed', assignedToStaffId: owner.id, assignedAt: new Date(), createdAt: new Date(base) });
      rows.push({ callId: `ct-${stamp}-bulk-other`, phone: newPhone(), status: 'assigned', assignedToStaffId: other.id, assignedAt: new Date(), createdAt: new Date(base) });
      await prisma.callbackTask.createMany({ data: rows });
      const page1 = await api().get('/call-tab/missed?offset=0&limit=50').set('Authorization', bearer(owner)).expect(200);
      expect(page1.body.total).toBe(120);
      expect(page1.body.rows).toHaveLength(50);
      expect(page1.body.hasMore).toBe(true);
      const page2 = await api().get('/call-tab/missed?offset=50&limit=50').set('Authorization', bearer(owner)).expect(200);
      const page3 = await api().get('/call-tab/missed?offset=100&limit=50').set('Authorization', bearer(owner)).expect(200);
      expect(page3.body.rows).toHaveLength(20);
      expect(page3.body.hasMore).toBe(false);
      const all = [...page1.body.rows, ...page2.body.rows, ...page3.body.rows] as { id: string; at: string }[];
      expect(new Set(all.map((r) => r.id)).size).toBe(120);
      const times = all.map((r) => Date.parse(r.at));
      expect([...times].sort((a, b) => b - a)).toEqual(times);
      expect(noTenDigits(all)).not.toMatch(/\d{10}/);
      // the plain log still answers (first page of missed) and another agent sees only theirs
      const log = await api().get('/call-tab/recent').set('Authorization', bearer(owner)).expect(200);
      expect(log.body.filter((r: { kind: string }) => r.kind === 'missed')).toHaveLength(50);
      const none = await api().get('/call-tab/recent?missed=none').set('Authorization', bearer(owner)).expect(200);
      expect(none.body.filter((r: { kind: string }) => r.kind === 'missed')).toHaveLength(0);
      const theirs = await api().get('/call-tab/missed').set('Authorization', bearer(other)).expect(200);
      expect(theirs.body.total).toBe(1);
    });

    it('the log says which outcome an answered call has, or that it is due; every missed ring is listed for its owner only', async () => {
      const me = await makeStaff('call_agent');
      const mk = (code: string, extra: Record<string, unknown> = {}) =>
        prisma.callRecord.create({ data: { code: `${code}-${stamp}`, provider: 'telecmi', providerCallId: `${code}-${stamp}`, direction: 'outbound', staffId: me.id, providerStatus: 'completed', answered: true, durationSec: 1, endedAt: new Date(), ...extra } });
      const due = await mk('OD1');
      const done = await mk('OD2');
      const missedOut = await mk('OD3', { providerStatus: 'no_answer', answered: false });
      await prisma.contactOutcome.create({ data: { channel: 'call', callRecordId: done.id, staffId: me.id, outcome: 'question_answered' } });
      const returned = newPhone();
      const task = await prisma.callbackTask.create({ data: { callId: `ct-${stamp}-cb`, phone: returned, status: 'completed', completedAt: new Date(), assignedToStaffId: me.id, assignedAt: new Date(), createdAt: new Date(Date.now() - 60_000) } });
      const again = await prisma.callbackTask.create({ data: { callId: `ct-${stamp}-cb2`, phone: returned, status: 'assigned', assignedToStaffId: me.id, assignedAt: new Date() } });
      const log = await api().get('/call-tab/recent').set('Authorization', bearer(me)).expect(200);
      const row = (id: string) => log.body.find((r: { id: string }) => r.id === id);
      expect(row(due.id)).toMatchObject({ outcomeDue: true, outcomeLabel: null, retryAt: null });
      expect(row(done.id)).toMatchObject({ outcomeDue: false, outcomeLabel: 'Question answered' });
      expect(row(missedOut.id).outcomeDue).toBe(false);
      expect(row(missedOut.id).retryAt).toBeTruthy();
      const rings = await api().get('/call-tab/missed-log').set('Authorization', bearer(me)).expect(200);
      expect(rings.body.map((r: { id: string }) => r.id)).toEqual([again.id, task.id]);
      expect(rings.body[0]).toMatchObject({ kind: 'missed', last4: returned.slice(-4), calledBackAt: null });
      expect(rings.body[1].calledBackAt).toBeTruthy();
      expect(noTenDigits(rings.body)).not.toContain(returned.slice(-10));
      const other = await api().get('/call-tab/missed-log').set('Authorization', bearer(lead)).expect(200);
      expect(other.body.map((r: { id: string }) => r.id)).not.toContain(task.id);
      await api().get('/call-tab/missed-log').set('Authorization', bearer(field)).expect(403);
      await prisma.contactOutcome.deleteMany({ where: { staffId: me.id } });
    });

    it('answered incoming calls are "received"; an unanswered incoming record is not listed twice', async () => {
      await prisma.callRecord.create({
        data: { code: `CT-IN-${stamp}`, provider: 'telecmi', providerCallId: `ct-${stamp}-in1`, direction: 'inbound', staffId: agent.id, providerStatus: 'completed', answered: true, agentOutcome: 'other', durationSec: 15, startedAt: new Date(), dialledPhoneLast4: '0878', dialledPhoneEncrypted: null },
      });
      await prisma.callRecord.create({
        data: { code: `CT-IN2-${stamp}`, provider: 'telecmi', providerCallId: `ct-${stamp}-in2`, direction: 'inbound', staffId: agent.id, providerStatus: 'missed', answered: false },
      });
      const log = await api().get('/call-tab/recent').set('Authorization', bearer(agent));
      const received = log.body.filter((r: { kind: string }) => r.kind === 'received');
      expect(received).toHaveLength(1);
      expect(received[0]).toMatchObject({ answered: true, durationSec: 15, last4: '0878', canRedial: false, canRegister: false });
      expect(log.body.map((r: { code: string | null }) => r.code)).not.toContain(`CT-IN2-${stamp}`);
    });

    it('Call again on a dialled new number places the call from the number the server kept, with the same rules as the dial pad', async () => {
      const before = await prisma.callRecord.count({ where: { staffId: agent.id, direction: 'outbound' } });
      const res = await api().post(`/call-tab/recent/${dialledRowId}/redial`).set('Authorization', bearer(agent)).send({});
      expect(res.status).toBe(200);
      expect(res.body.known).toBe(false);
      expect(resolveRegistrationPrefill(res.body.prefill, agent.id, new Date())).toBe(dialledPhone);
      expect(await prisma.callRecord.count({ where: { staffId: agent.id, direction: 'outbound' } })).toBe(before + 1);
      const fresh = await prisma.callRecord.findUniqueOrThrow({ where: { id: res.body.callRecordId } });
      expect(decryptDialledNumber(fresh.dialledPhoneEncrypted as string)).toBe(dialledPhone);
    });

    it('only the person who owns the row can call again or register from it (anyone else gets 404), and a field agent is refused', async () => {
      // call-tab redial: another person's row is 404
      await api().post(`/call-tab/recent/${dialledRowId}/redial`).set('Authorization', bearer(lead)).send({}).expect(404);
      // call-tab prefill: another person's row is 404
      await api().post(`/call-tab/recent/${dialledRowId}/prefill`).set('Authorization', bearer(lead)).send({}).expect(404);
      // call-tab callMissed: another person's row is 404
      await api().post(`/call-tab/missed/${missedTaskId}/call`).set('Authorization', bearer(lead)).send({}).expect(404);
      // call-tab prefillMissed: another person's row is 404
      await api().post(`/call-tab/missed/${missedTaskId}/prefill`).set('Authorization', bearer(lead)).send({}).expect(404);
      await api().post(`/call-tab/recent/${dialledRowId}/redial`).set('Authorization', bearer(field)).send({}).expect(403);
      await api().post('/call-tab/recent/not-a-row/redial').set('Authorization', bearer(agent)).send({}).expect(404);
    });

    it('Register gives a prefill reference for the owner only, and never the number', async () => {
      const call = await api().post(`/call-tab/recent/${dialledRowId}/prefill`).set('Authorization', bearer(agent)).send({});
      expect(call.status).toBe(200);
      expect(resolveRegistrationPrefill(call.body.prefill, agent.id, new Date())).toBe(dialledPhone);
      expect(resolveRegistrationPrefill(call.body.prefill, lead.id, new Date())).toBeNull();
      expect(JSON.stringify(call.body)).not.toContain(dialledPhone.slice(-10));
      const missed = await api().post(`/call-tab/missed/${missedTaskId}/prefill`).set('Authorization', bearer(agent)).send({});
      expect(resolveRegistrationPrefill(missed.body.prefill, agent.id, new Date())).toBe(missedPhone);
    });

    it('Call again on a missed call dials the missed number through the dial pad rules (not registered: dialled as a new number)', async () => {
      const res = await api().post(`/call-tab/missed/${missedTaskId}/call`).set('Authorization', bearer(agent)).send({});
      expect(res.status).toBe(200);
      expect(res.body.known).toBe(false);
      const record = await prisma.callRecord.findUniqueOrThrow({ where: { id: res.body.callRecordId } });
      expect(decryptDialledNumber(record.dialledPhoneEncrypted as string)).toBe(missedPhone);
    });

    it('a number that has since been registered is called through the record, and a do-not-call number is refused', async () => {
      const phone = newPhone();
      const first = await api().post('/call-tab/dial').set('Authorization', bearer(agent)).send({ phone });
      const seeker = await prisma.jobSeeker.create({
        data: { code: `JS-R${stamp.slice(-5)}`, name: 'Now Registered', phone, minSalary: 1500000, maxSalary: 1800000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'lead', trades: { create: { trade: 'Cook', isPrimary: true } } },
      });
      seekerIds.push(seeker.id);
      const again = await api().post(`/call-tab/recent/${first.body.callRecordId}/redial`).set('Authorization', bearer(agent)).send({});
      expect(again.status).toBe(200);
      expect(again.body).toMatchObject({ known: true, subjectType: 'job_seeker', subjectId: seeker.id });
      const reg = await api().post(`/call-tab/recent/${first.body.callRecordId}/prefill`).set('Authorization', bearer(agent)).send({});
      expect(reg.status).toBe(409);
      await prisma.contactBlock.create({
        data: { subjectType: 'job_seeker', subjectId: seeker.id, kind: 'do_not_call', phoneHash: phoneHash(phone), byStaffId: lead.id, liveKey: liveKeyOf({ subjectType: 'job_seeker', subjectId: seeker.id }, 'do_not_call') },
      });
      const blocked = await api().post(`/call-tab/recent/${first.body.callRecordId}/redial`).set('Authorization', bearer(agent)).send({});
      expect(blocked.status).toBe(403);
      expect(blocked.body.code).toBe('DO_NOT_CALL');
    });

    it('a number kept only as a record\'s WhatsApp number is that person, not a new number: no Register, Call again goes through the record', async () => {
      const wa = newPhone();
      const seeker = await prisma.jobSeeker.create({
        data: { code: `JS-W${stamp.slice(-5)}`, name: 'Whatsapp Only', phone: newPhone(), whatsappPhone: wa, minSalary: 1500000, maxSalary: 1800000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'lead', trades: { create: { trade: 'Cook', isPrimary: true } } },
      });
      seekerIds.push(seeker.id);
      const task = await prisma.callbackTask.create({ data: { callId: `ct-${stamp}-wa`, phone: wa, status: 'assigned', assignedToStaffId: agent.id, assignedAt: new Date() } });
      await prisma.callRecord.create({
        data: { code: `CT-WA-${stamp}`, provider: 'telecmi', providerCallId: `ct-${stamp}-wa-in`, direction: 'inbound', staffId: agent.id, providerStatus: 'completed', answered: true, agentOutcome: 'other', durationSec: 5, startedAt: new Date(), dialledPhoneEncrypted: encryptDialledNumber(wa), dialledPhoneLast4: wa.slice(-4) },
      });
      const log = await api().get('/call-tab/recent').set('Authorization', bearer(agent));
      const missed = log.body.find((r: { id: string }) => r.id === task.id);
      expect(missed).toMatchObject({ kind: 'missed', subjectType: 'job_seeker', subjectId: seeker.id, name: 'Whatsapp Only', canRegister: false, last4: null });
      const received = log.body.find((r: { code: string | null }) => r.code === `CT-WA-${stamp}`);
      expect(received).toMatchObject({ subjectId: seeker.id, canRegister: false, last4: null });
    });

    it('an older call with no kept number cannot be called again (409), not guessed', async () => {
      const old = await prisma.callRecord.create({
        data: { code: `CT-OLD-${stamp}`, provider: 'telecmi', providerCallId: `ct-${stamp}-old`, direction: 'outbound', staffId: agent.id, providerStatus: 'no_answer', answered: false },
      });
      const res = await api().post(`/call-tab/recent/${old.id}/redial`).set('Authorization', bearer(agent)).send({});
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('NUMBER_NOT_KEPT');
      const log = await api().get('/call-tab/recent').set('Authorization', bearer(agent));
      expect(log.body.find((r: { id: string }) => r.id === old.id)).toMatchObject({ canRedial: false, canRegister: false });
    });
  });

  it('the team to hand a call to: staff with a TeleCMI user, never the asker, with the extension and whether free', async () => {
    const res = await api().get('/call-tab/team').set('Authorization', bearer(agent));
    expect(res.status).toBe(200);
    const names = res.body.map((m: { id: string }) => m.id);
    expect(names).toContain(lead.id);
    expect(names).not.toContain(agent.id);
    expect(res.body.find((m: { id: string }) => m.id === lead.id)).toMatchObject({ extension: '102', role: 'team_lead' });
    // Nothing that looks like a phone number leaves the server.
    // (Ids are random UUIDs and can hold ten digits in a row by chance, so they are left out of the check.)
    expect(JSON.stringify(res.body, (key, value) => (key === 'id' ? undefined : value))).not.toMatch(/\d{10}/);
  });

  describe('add to call (owner, 19 Dec 2026: add the business, or the job seeker, so all three talk)', () => {
    const businessIds: string[] = [];
    afterAll(async () => {
      await prisma.vacancy.deleteMany({ where: { businessId: { in: businessIds } } });
      await prisma.businessBranch.deleteMany({ where: { businessId: { in: businessIds } } });
      await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    });

    it('gives the job seeker\'s whole number to the browser phone, audited with the last 4 digits only', async () => {
      const phone = newPhone();
      const seeker = await prisma.jobSeeker.create({
        data: { code: `JS-A${stamp.slice(-5)}`, name: 'Add Me', phone, minSalary: 1500000, maxSalary: 1800000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'lead', trades: { create: { trade: 'Cook', isPrimary: true } } },
      });
      seekerIds.push(seeker.id);
      // Review on #492: without his call-recording consent he is not added to a recorded call.
      const noConsent = await api().post('/call-tab/add-to-call').set('Authorization', bearer(agent)).send({ subjectType: 'job_seeker', subjectId: seeker.id });
      expect(noConsent.status).toBe(403);
      expect(noConsent.body.code).toBe('CONSENT_REQUIRED');
      await prisma.consent.create({
        data: { subjectType: 'job_seeker', subjectId: seeker.id, purpose: 'call_recording', granted: true, noticeVersion: '1.3', language: 'en', method: 'sms_link', grantedAt: new Date() },
      });
      const res = await api().post('/call-tab/add-to-call').set('Authorization', bearer(agent)).send({ subjectType: 'job_seeker', subjectId: seeker.id }).expect(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toMatchObject({ dialTarget: `91${phone.slice(-10)}`, label: `Add Me · ${seeker.code}` });
      const logged = await prisma.auditLog.findFirst({ where: { actorId: agent.id, action: 'pii.full_phone_viewed', entityCode: seeker.code }, orderBy: { createdAt: 'desc' } });
      expect(logged?.after).toMatchObject({ screen: 'add_to_call' });
      expect(JSON.stringify(logged)).not.toContain(phone.slice(-10));
    });

    it('for a vacancy, the branch contact person\'s number; else the business\'s own number', async () => {
      const ownPhone = newPhone();
      const branchPhone = newPhone();
      const business = await prisma.business.create({
        data: { code: `BZ-A${stamp.slice(-5)}`, name: 'Add Hotel', phone: ownPhone, ownerName: 'Owner', locality: 'JP Nagar', city: 'Bengaluru', verificationStatus: 'verified' },
      });
      businessIds.push(business.id);
      const branch = await prisma.businessBranch.create({
        data: { businessId: business.id, name: 'Branch 2', contactPersonName: 'Manager', contactPersonRole: 'manager', contactPersonPhone: branchPhone, locality: 'BTM' },
      });
      const vacancy = await prisma.vacancy.create({
        data: { code: `VC-A${stamp.slice(-5)}`, businessId: business.id, branchId: branch.id, tradeSkill: 'cook', headcount: 1, salaryMinPaise: 1500000, salaryMaxPaise: 1800000, status: 'open' },
      });
      const viaVacancy = await api().post('/call-tab/add-to-call').set('Authorization', bearer(agent)).send({ subjectType: 'business', subjectId: business.id, vacancyId: vacancy.id }).expect(200);
      expect(viaVacancy.body.dialTarget).toBe(`91${branchPhone.slice(-10)}`);
      const own = await api().post('/call-tab/add-to-call').set('Authorization', bearer(agent)).send({ subjectType: 'business', subjectId: business.code }).expect(200);
      expect(own.body.dialTarget).toBe(`91${ownPhone.slice(-10)}`);
      // A vacancy of another business is not found.
      await api().post('/call-tab/add-to-call').set('Authorization', bearer(agent)).send({ subjectType: 'business', subjectId: business.id, vacancyId: 'nope' }).expect(404);
    });

    it('refuses "do not call", an unknown subject, a field agent, and a Team Lead outside his team', async () => {
      const blocked = await prisma.jobSeeker.findFirstOrThrow({ where: { id: { in: seekerIds }, name: 'Blocked Person' } });
      const res = await api().post('/call-tab/add-to-call').set('Authorization', bearer(agent)).send({ subjectType: 'job_seeker', subjectId: blocked.id });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('DO_NOT_CALL');
      await api().post('/call-tab/add-to-call').set('Authorization', bearer(agent)).send({ subjectType: 'referral', subjectId: blocked.id }).expect(400);
      await api().post('/call-tab/add-to-call').set('Authorization', bearer(agent)).send({ subjectType: 'job_seeker' }).expect(400);
      await api().post('/call-tab/add-to-call').set('Authorization', bearer(agent)).send({ subjectType: 'job_seeker', subjectId: 'not-there' }).expect(404);
      await api().post('/call-tab/add-to-call').set('Authorization', bearer(field)).send({ subjectType: 'job_seeker', subjectId: blocked.id }).expect(403);
      // The Team Lead's team has no one who registered this person.
      const seeker = await prisma.jobSeeker.findFirstOrThrow({ where: { id: { in: seekerIds }, name: 'Add Me' } });
      await prisma.jobSeeker.update({ where: { id: seeker.id }, data: { registeredByStaffId: field.id } });
      await api().post('/call-tab/add-to-call').set('Authorization', bearer(lead)).send({ subjectType: 'job_seeker', subjectId: seeker.id }).expect(403);
    });
  });
});
