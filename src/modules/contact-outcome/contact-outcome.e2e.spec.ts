import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { randomUUID } from 'crypto';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { encryptDialledNumber } from '../whatsapp-inbox/dialled-number';
import { ContactOutcomeClock } from './contact-outcome.clock';
import { FutureFollowUpService } from './future-follow-up.service';
import { withoutPendingOutcome } from './pending-outcome';
import { phoneProofHash } from '../../common/number-proof/number-proof.service';

class MovableClock {
  at: Date | null = null;
  now(): Date {
    return this.at ?? new Date();
  }
}

/**
 * Contact outcomes (owner, 21 Dec 2026), over HTTP: an outcome for every answered call (also with no record), a missed call
 * closed with an outcome, the hard block, chat rounds that keep their history, corrections, the "Leads today" report with its
 * scope and denials, the scorecard information figure, and the "Future" WhatsApp.
 */
describe('Contact outcomes', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const clock = new MovableClock();
  const tag = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const staffIds: string[] = [];
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  const callIds: string[] = [];
  const callbackIds: string[] = [];
  const convIds: string[] = [];
  const seekerIds: string[] = [];
  let n = 0;
  const base = String(Math.floor(100000 + Math.random() * 899999));
  const phone = () => `+9190${base}${String(1000 + (n += 1))}`;

  async function staff(key: string, role: string, boss?: string) {
    const row = await prisma.staff.create({
      data: {
        code: `CO-${key}-${tag}`,
        name: `CO ${key}`,
        email: `co_${key.toLowerCase()}_${tag.toLowerCase()}@laboura.local`,
        passwordHash: await bcrypt.hash('Contact-Outcome-1!', 4),
        role,
        status: 'active',
        reportsToId: boss ?? null,
        teamLeadId: role === 'call_agent' ? (boss ?? null) : null,
      },
    });
    staffIds.push(row.id);
    ids[key] = row.id;
    tokens[key] = jwt.sign({ sub: row.id, role: row.role, code: row.code, email: row.email });
  }

  const get = (path: string, key: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${tokens[key]}`);
  const post = (path: string, key: string, body: object = {}) => request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${tokens[key]}`).send(body);

  async function answeredCall(staffKey: string, extra: Record<string, unknown> = {}) {
    const code = `CR-CO-${tag}-${callIds.length}`;
    const row = await prisma.callRecord.create({
      data: {
        code,
        provider: 'mock_telephony',
        providerCallId: `co_${tag}_${callIds.length}`,
        direction: 'outbound',
        providerStatus: 'completed',
        answered: true,
        answeredAt: new Date(),
        endedAt: new Date(),
        staffId: ids[staffKey],
        ...extra,
      },
    });
    callIds.push(row.id);
    return row;
  }

  async function chat(staffKey: string, extra: Record<string, unknown> = {}) {
    const row = await prisma.whatsAppConversation.create({
      data: { phone: phone(), status: 'open', assignedStaffId: ids[staffKey], assignedAt: new Date(), openedAt: new Date(), ...extra },
    });
    convIds.push(row.id);
    return row;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ContactOutcomeClock)
      .useValue(clock)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    await staff('CEO', 'ceo');
    await staff('MGR', 'manager', ids.CEO);
    await staff('MGR2', 'manager', ids.CEO);
    await staff('TLA', 'team_lead', ids.MGR);
    await staff('TLB', 'team_lead', ids.MGR2);
    await staff('A1', 'call_agent', ids.TLA);
    await staff('A2', 'call_agent', ids.TLA);
    await staff('B1', 'call_agent', ids.TLB);
    await staff('B2', 'call_agent', ids.TLB);
    await staff('D1', 'call_agent', ids.TLB);
    await staff('D2', 'call_agent', ids.TLB);
    await staff('G1', 'call_agent', ids.TLB);
    await staff('FIN', 'finance', ids.CEO);
    await staff('HR', 'hr', ids.CEO);
    await staff('QA', 'quality_auditor', ids.MGR);
    await staff('FA', 'field_agent', ids.TLA);
  }, 120000);

  afterAll(async () => {
    await prisma.contactOutcome.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.callTask.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.messageLog.deleteMany({ where: { subjectId: { in: [...seekerIds, ...convIds] } } });
    await prisma.contactBlock.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.whatsAppMessage.deleteMany({ where: { conversationId: { in: convIds } } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: convIds } } });
    await prisma.callbackTask.deleteMany({ where: { id: { in: callbackIds } } });
    await prisma.callRecord.deleteMany({ where: { id: { in: callIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  afterEach(() => {
    clock.at = null;
  });

  describe('calls', () => {
    it('an answered call to a number with no record gets an outcome; the phone is kept only as a hash', async () => {
      const dialled = '+919811100001';
      const call = await answeredCall('A1', { dialledPhoneEncrypted: encryptDialledNumber(dialled), dialledPhoneLast4: '0001' });
      const res = await post(`/calls/${call.id}/outcome`, 'A1', { outcome: 'question_answered' });
      expect(res.status).toBe(201);
      const row = await prisma.contactOutcome.findUniqueOrThrow({ where: { callRecordId: call.id } });
      expect(row).toMatchObject({ channel: 'call', outcome: 'question_answered', staffId: ids.A1, subjectId: null, source: 'call' });
      expect(row.phoneHash).toBe(phoneProofHash(dialled));
      expect(JSON.stringify(row)).not.toContain('9811100001');
      expect((await prisma.callRecord.findUniqueOrThrow({ where: { id: call.id } })).agentOutcome).toBe('other');
    });

    it('the old outcome values still work and are written to the history mapped', async () => {
      const call = await answeredCall('A1');
      expect((await post(`/calls/${call.id}/outcome`, 'A1', { agentOutcome: 'not_interested', reason: 'too costly' })).status).toBe(201);
      expect(await prisma.contactOutcome.findUniqueOrThrow({ where: { callRecordId: call.id } })).toMatchObject({ outcome: 'not_interested', reasons: [] });
      // An offer outcome has no place in the list: no history row, the call still gets it.
      const offer = await answeredCall('A1');
      expect((await post(`/calls/${offer.id}/outcome`, 'A1', { agentOutcome: 'accepted_offer' })).status).toBe(201);
      expect(await prisma.contactOutcome.count({ where: { callRecordId: offer.id } })).toBe(0);
    });

    it('refuses bad answers: reasons, the "other" note, the call back date, the future month', async () => {
      const call = await answeredCall('A1');
      const bad = async (body: object, code: string) => {
        const res = await post(`/calls/${call.id}/outcome`, 'A1', body);
        expect(res.status).toBe(400);
        expect(res.body.code).toBe(code);
      };
      await bad({ outcome: 'not_interested' }, 'REASON_REQUIRED');
      await bad({ outcome: 'not_interested', reasons: ['other'] }, 'OTHER_NOTE_REQUIRED');
      await bad({ outcome: 'call_back' }, 'FOLLOW_UP_DATE_REQUIRED');
      await bad({ outcome: 'future', month: '2020-01' }, 'MONTH_IN_PAST');
      expect(await prisma.contactOutcome.count({ where: { callRecordId: call.id } })).toBe(0);
      expect((await prisma.callRecord.findUniqueOrThrow({ where: { id: call.id } })).agentOutcome).toBeNull();
    });

    it('call_back puts a callback task on that date for the same agent; future on the 1st of the month', async () => {
      const seeker = await prisma.jobSeeker.create({ data: { code: `JS-CO${tag}1`, name: 'Task Person', phone: phone(), minSalary: 1, maxSalary: 2, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'lead' } });
      seekerIds.push(seeker.id);
      const a = await answeredCall('A1', { subjectType: 'job_seeker', subjectId: seeker.id });
      const when = new Date(Date.now() + 2 * 86_400_000);
      expect((await post(`/calls/${a.id}/outcome`, 'A1', { outcome: 'call_back', followUpAt: when.toISOString() })).status).toBe(201);
      expect(await prisma.callTask.findFirstOrThrow({ where: { sourceCallRecordId: a.id, kind: 'callback' } })).toMatchObject({ staffId: ids.A1, status: 'open', dueAt: when });
      const b = await answeredCall('A1', { subjectType: 'job_seeker', subjectId: seeker.id });
      const month = new Date(Date.now() + 70 * 86_400_000);
      const label = `${month.getUTCFullYear()}-${String(month.getUTCMonth() + 1).padStart(2, '0')}`;
      expect((await post(`/calls/${b.id}/outcome`, 'A1', { outcome: 'future', month: label })).status).toBe(201);
      const task = await prisma.callTask.findFirstOrThrow({ where: { sourceCallRecordId: b.id, kind: 'callback' } });
      expect(task.staffId).toBe(ids.A1);
      expect(task.dueAt.toISOString().endsWith('18:30:00.000Z')).toBe(true);
    });

    it('a missed call closed by hand can carry its outcome', async () => {
      const task = await prisma.callbackTask.create({ data: { callId: `CO-CB-${tag}-1`, phone: '+919822200001', status: 'assigned', assignedToStaffId: ids.A1 } });
      callbackIds.push(task.id);
      const res = await post(`/telephony/callbacks/${task.id}/complete`, 'A1', { outcome: 'no_reply' });
      expect(res.status).toBe(201);
      expect(await prisma.callbackTask.findUniqueOrThrow({ where: { id: task.id } })).toMatchObject({ status: 'completed' });
      expect(await prisma.contactOutcome.findFirstOrThrow({ where: { callbackTaskId: task.id } })).toMatchObject({ channel: 'missed_call', source: 'missed_call', outcome: 'no_reply', staffId: ids.A1 });
      // A bad answer is refused before the missed call is closed.
      const other = await prisma.callbackTask.create({ data: { callId: `CO-CB-${tag}-2`, phone: '+919822200002', status: 'assigned', assignedToStaffId: ids.A1 } });
      callbackIds.push(other.id);
      expect((await post(`/telephony/callbacks/${other.id}/complete`, 'A1', { outcome: 'not_interested' })).status).toBe(400);
      expect((await prisma.callbackTask.findUniqueOrThrow({ where: { id: other.id } })).status).toBe('assigned');
    });

    it('a call back of a missed call is written as a missed_call outcome', async () => {
      const dialled = '+919822200003';
      const at = new Date();
      const task = await prisma.callbackTask.create({ data: { callId: `CO-CB-${tag}-3`, phone: dialled, status: 'completed', completedAt: at, firstAttemptAt: at, assignedToStaffId: ids.A2 } });
      callbackIds.push(task.id);
      const call = await answeredCall('A2', { startedAt: at, dialledPhoneEncrypted: encryptDialledNumber(dialled) });
      expect((await post(`/calls/${call.id}/outcome`, 'A2', { outcome: 'registered' })).status).toBe(201);
      expect(await prisma.contactOutcome.findUniqueOrThrow({ where: { callRecordId: call.id } })).toMatchObject({ channel: 'missed_call', callbackTaskId: task.id, source: 'missed_call' });
    });
  });

  describe('the hard block', () => {
    it('a call agent with an answered call that has no outcome gets 409 OUTCOME_REQUIRED on the next call, then it clears', async () => {
      const seeker = await prisma.jobSeeker.create({ data: { code: `JS-CO${tag}2`, name: 'Block Person', phone: phone(), minSalary: 1, maxSalary: 2, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'lead' } });
      seekerIds.push(seeker.id);
      const pending = await answeredCall('A2');
      const refused = await post('/calls', 'A2', { subjectType: 'job_seeker', subjectId: seeker.id, purpose: 'general' });
      expect(refused.status).toBe(409);
      expect(refused.body).toMatchObject({ code: 'OUTCOME_REQUIRED', callRecordId: pending.id });
      expect((await get('/contact-outcomes/pending', 'A2')).body.pending).toMatchObject({ callRecordId: pending.id, hasRecord: false });
      expect((await post(`/calls/${pending.id}/outcome`, 'A2', { outcome: 'no_reply' })).status).toBe(201);
      const next = await post('/calls', 'A2', { subjectType: 'job_seeker', subjectId: seeker.id, purpose: 'general' });
      expect(next.body.code).not.toBe('OUTCOME_REQUIRED');
      expect((await get('/contact-outcomes/pending', 'A2')).body.pending).toBeNull();
    });

    it('outcome gate: /pending says gate:true and names the person, with the code, type, channel and end time', async () => {
      const seeker = await prisma.jobSeeker.create({ data: { code: `JS-CO${tag}G`, name: 'Gate Person', phone: phone(), minSalary: 1, maxSalary: 2, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'lead' } });
      seekerIds.push(seeker.id);
      const pending = await answeredCall('G1', { subjectType: 'job_seeker', subjectId: seeker.id });
      const res = await get('/contact-outcomes/pending', 'G1');
      expect(res.status).toBe(200);
      expect(res.body.gate).toBe(true);
      expect(res.body.pending).toMatchObject({ callRecordId: pending.id, hasRecord: true, name: 'Gate Person', subjectType: 'job_seeker', subjectCode: `JS-CO${tag}G`, channel: 'call' });
      expect(typeof res.body.pending.endedAt).toBe('string');
      expect(JSON.stringify(res.body)).not.toMatch(/\+?91\d{10}/);
      expect((await post(`/calls/${pending.id}/outcome`, 'G1', { outcome: 'no_reply' })).status).toBe(201);
      expect((await get('/contact-outcomes/pending', 'G1')).body).toEqual({ pending: null, gate: true });
    });

    it('outcome gate: a call with no record has no name (the screen says "Unknown number"); Team Lead, Manager and CEO get pending null and gate false', async () => {
      const call = await answeredCall('G1');
      const res = await get('/contact-outcomes/pending', 'G1');
      expect(res.body.pending).toMatchObject({ callRecordId: call.id, hasRecord: false, name: null, subjectType: null, subjectCode: null });
      for (const key of ['TLA', 'MGR', 'CEO']) {
        expect((await get('/contact-outcomes/pending', key)).body).toEqual({ pending: null, gate: false });
      }
      expect((await post(`/calls/${call.id}/outcome`, 'G1', { outcome: 'no_reply' })).status).toBe(201);
    });

    it('outcome gate: with the switch off (environment kill) /pending says gate:false but the hard block still stands', async () => {
      const call = await answeredCall('G1');
      process.env.RUNTIME_SWITCH_OUTCOME_GATE = 'off';
      try {
        const res = await get('/contact-outcomes/pending', 'G1');
        expect(res.body.gate).toBe(false);
        expect(res.body.pending).toMatchObject({ callRecordId: call.id });
      } finally {
        delete process.env.RUNTIME_SWITCH_OUTCOME_GATE;
      }
      expect((await get('/contact-outcomes/pending', 'G1')).body.gate).toBe(true);
      expect((await post(`/calls/${call.id}/outcome`, 'G1', { outcome: 'no_reply' })).status).toBe(201);
    });

    it('routing and the missed-call hand-out skip him; Team Lead, Manager and CEO are never blocked', async () => {
      const call = await answeredCall('D1');
      expect(await withoutPendingOutcome(prisma, [ids.D1, ids.D2])).toEqual([ids.D2]);
      await prisma.callRecord.update({ where: { id: call.id }, data: { agentOutcome: 'other' } });
      expect(await withoutPendingOutcome(prisma, [ids.D1, ids.D2])).toEqual([ids.D1, ids.D2]);
      for (const key of ['TLA', 'MGR', 'CEO']) {
        await answeredCall(key);
        const res = await post('/calls', key, { subjectType: 'job_seeker', subjectId: randomUUID(), purpose: 'general' });
        expect(res.body.code).not.toBe('OUTCOME_REQUIRED');
      }
    });

    it('a call before this rule started, a three-way interview and a call still ringing never block', async () => {
      const old = await answeredCall('B1', { createdAt: new Date('2026-12-01T05:00:00.000Z') });
      const interview = await answeredCall('B1', { purpose: 'phone_interview' });
      const ringing = await prisma.callRecord.create({ data: { code: `CR-CO-${tag}-r`, provider: 'mock_telephony', providerCallId: `co_${tag}_r`, providerStatus: 'answered', answered: true, staffId: ids.B1 } });
      callIds.push(ringing.id);
      expect(await withoutPendingOutcome(prisma, [ids.B1])).toEqual([ids.B1]);
      void old;
      void interview;
    });
  });

  describe('chats', () => {
    it('closing writes the history; a chat that continues is a new round and the first row is kept', async () => {
      const c = await chat('A1');
      const first = await post(`/whatsapp/conversations/${c.id}/outcome`, 'A1', { outcome: 'not_interested', reasons: ['found_job'] });
      expect(first.status).toBe(200);
      expect((await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: c.id } })).status).toBe('closed');
      // The person writes again: the chat reopens and its old outcome is wiped from the conversation.
      await prisma.whatsAppConversation.update({ where: { id: c.id }, data: { status: 'open', outcome: null, closedAt: null, openedAt: new Date(Date.now() + 1000) } });
      const second = await post(`/whatsapp/conversations/${c.id}/outcome`, 'A1', { outcome: 'call_back', followUpAt: new Date(Date.now() + 86_400_000).toISOString() });
      expect(second.status).toBe(200);
      const rows = await prisma.contactOutcome.findMany({ where: { conversationId: c.id }, orderBy: { round: 'asc' } });
      expect(rows.map((r) => [r.round, r.outcome, r.channel, r.source])).toEqual([[1, 'not_interested', 'whatsapp', 'walk_in_chat'], [2, 'call_back', 'whatsapp', 'walk_in_chat']]);
      expect(rows[0].reasons).toEqual(['found_job']);
      expect(rows[0].phoneHash).toBe(phoneProofHash(c.phone));
    });

    it('the six old chat outcomes still close a chat', async () => {
      const c = await chat('A1', { adSourceId: 'ad-1' });
      expect((await post(`/whatsapp/conversations/${c.id}/outcome`, 'A1', { outcome: 'call_booked' })).status).toBe(200);
      expect(await prisma.contactOutcome.findFirstOrThrow({ where: { conversationId: c.id } })).toMatchObject({ outcome: 'call_back', source: 'ad' });
      const d = await chat('A1');
      expect((await post(`/whatsapp/conversations/${d.id}/outcome`, 'A1', { outcome: 'bogus' })).status).toBe(400);
    });

    it('the chat is never closed by itself: 48 hours of silence is only a label and a filter', async () => {
      const old = new Date(Date.now() - 50 * 3_600_000);
      const c = await chat('B1', { lastOutboundAt: old, lastInboundAt: new Date(old.getTime() - 3_600_000), lastMessageAt: old });
      const res = await get('/whatsapp/conversations?filter=no_reply_48h', 'B1');
      expect(res.status).toBe(200);
      const row = (res.body.rows as Array<{ id: string; noReply48h: boolean; status: string }>).find((r) => r.id === c.id);
      expect(row).toMatchObject({ noReply48h: true, status: 'open' });
      expect((await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: c.id } })).status).toBe('open');
    });

    describe('outcome asked once (owner, 21 Dec 2026)', () => {
      const repliedChat = async (key: string, extra: Record<string, unknown> = {}) => {
        const c = await chat(key, { lastOutboundAt: new Date(), ...extra });
        await prisma.whatsAppMessage.create({ data: { conversationId: c.id, direction: 'out', kind: 'text', body: 'hello', status: 'sent', sentByStaffId: ids[key] } });
        return c;
      };
      const inSweep = async (key: string, id: string) => ((await get('/contact-outcomes/sweep', key)).body.chats as Array<{ conversationId: string }>).some((x) => x.conversationId === id);
      const reopen = (id: string) => prisma.whatsAppConversation.update({ where: { id }, data: { status: 'open', outcome: null, closedAt: null } });

      it('a chat leaves the sweep once its outcome is saved, and the detail says so; the person writing again asks again', async () => {
        const c = await repliedChat('A1', { lastInboundAt: new Date(Date.now() - 60_000) });
        expect(await inSweep('A1', c.id)).toBe(true);
        expect((await get(`/whatsapp/conversations/${c.id}`, 'A1')).body.outcomeDone).toBeNull();
        expect((await post(`/whatsapp/conversations/${c.id}/outcome`, 'A1', { outcome: 'question_answered' })).status).toBe(200);
        await reopen(c.id);
        expect(await inSweep('A1', c.id)).toBe(false);
        const detail = (await get(`/whatsapp/conversations/${c.id}`, 'A1')).body;
        expect(detail.outcomeDone).toMatchObject({ outcome: 'question_answered', label: 'Question answered', channel: 'whatsapp', canChange: true });
        // He writes again: a new round is owed.
        const later = new Date(Date.now() + 60_000);
        await prisma.whatsAppConversation.update({ where: { id: c.id }, data: { lastInboundAt: later, openedAt: later } });
        expect(await inSweep('A1', c.id)).toBe(true);
        expect((await get(`/whatsapp/conversations/${c.id}`, 'A1')).body.outcomeDone).toBeNull();
      });

      it('a call outcome for the same person (number or record) saved after his last message clears the chat; one saved before does not', async () => {
        const c = await repliedChat('A1', { lastInboundAt: new Date(Date.now() - 60_000) });
        const stale = await prisma.contactOutcome.create({
          data: { phoneHash: phoneProofHash(c.phone), channel: 'call', staffId: ids.A1, outcome: 'no_reply', createdAt: new Date(Date.now() - 3_600_000) },
        });
        expect(await inSweep('A1', c.id)).toBe(true);
        await prisma.contactOutcome.create({ data: { phoneHash: phoneProofHash(c.phone), channel: 'call', staffId: ids.A1, outcome: 'call_back', followUpAt: new Date(Date.now() + 86_400_000) } });
        expect(await inSweep('A1', c.id)).toBe(false);
        expect((await get(`/whatsapp/conversations/${c.id}`, 'A1')).body.outcomeDone).toMatchObject({ outcome: 'call_back', channel: 'call' });
        // By record id (another number on the call).
        const d = await repliedChat('A1', { lastInboundAt: new Date(Date.now() - 60_000), subjectType: 'job_seeker', subjectId: `js-${tag}` });
        expect(await inSweep('A1', d.id)).toBe(true);
        await prisma.contactOutcome.create({ data: { subjectType: 'job_seeker', subjectId: `js-${tag}`, channel: 'missed_call', staffId: ids.A1, outcome: 'registered' } });
        expect(await inSweep('A1', d.id)).toBe(false);
        void stale;
      });

      it('saving the same chat outcome twice makes one round; the person writing again makes round 2', async () => {
        const c = await repliedChat('A1', { lastInboundAt: new Date(Date.now() - 60_000), openedAt: new Date(Date.now() - 60_000) });
        expect((await post(`/whatsapp/conversations/${c.id}/outcome`, 'A1', { outcome: 'question_answered' })).status).toBe(200);
        await reopen(c.id);
        expect((await post(`/whatsapp/conversations/${c.id}/outcome`, 'A1', { outcome: 'no_reply' })).status).toBe(200);
        const rows = await prisma.contactOutcome.findMany({ where: { conversationId: c.id }, orderBy: { round: 'asc' } });
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ round: 1, outcome: 'no_reply' });
        await reopen(c.id);
        const later = new Date(Date.now() + 60_000);
        await prisma.whatsAppConversation.update({ where: { id: c.id }, data: { lastInboundAt: later, openedAt: later } });
        expect((await post(`/whatsapp/conversations/${c.id}/outcome`, 'A1', { outcome: 'already_registered' })).status).toBe(200);
        expect((await prisma.contactOutcome.findMany({ where: { conversationId: c.id } })).map((r) => r.round).sort()).toEqual([1, 2]);
      });

      it('Change corrects the same row (own, same day) and the detail shows the new outcome; another agent cannot change it', async () => {
        const c = await repliedChat('A1', { lastInboundAt: new Date(Date.now() - 60_000) });
        await post(`/whatsapp/conversations/${c.id}/outcome`, 'A1', { outcome: 'question_answered' });
        await reopen(c.id);
        const done = (await get(`/whatsapp/conversations/${c.id}`, 'A1')).body.outcomeDone as { id: string };
        expect((await post(`/contact-outcomes/${done.id}/correct`, 'A2', { outcome: 'no_reply' })).status).toBe(403);
        const res = await post(`/contact-outcomes/${done.id}/correct`, 'A1', { outcome: 'registered' });
        expect(res.status).toBe(201);
        expect((await get(`/whatsapp/conversations/${c.id}`, 'A1')).body.outcomeDone).toMatchObject({ id: done.id, outcome: 'registered' });
        expect(await prisma.contactOutcome.count({ where: { conversationId: c.id } })).toBe(1);
        expect(await inSweep('A1', c.id)).toBe(false);
      });
    });

    it('the end-of-day sweep lists chats he replied to today with no outcome', async () => {
      const c = await chat('A2', { lastOutboundAt: new Date() });
      await prisma.whatsAppMessage.create({ data: { conversationId: c.id, direction: 'out', kind: 'text', body: 'hello', status: 'sent', sentByStaffId: ids.A2 } });
      const silent = await chat('A2', { lastOutboundAt: new Date() });
      const res = await get('/contact-outcomes/sweep', 'A2');
      expect(res.status).toBe(200);
      const found = (res.body.chats as Array<{ conversationId: string }>).map((x) => x.conversationId);
      expect(found).toContain(c.id);
      expect(found).not.toContain(silent.id);
      expect((await get('/contact-outcomes/sweep', 'TLA')).status).toBe(403);
    });
  });

  describe('corrections', () => {
    async function row(staffKey: string) {
      const call = await answeredCall(staffKey);
      await post(`/calls/${call.id}/outcome`, staffKey, { outcome: 'no_reply' });
      return prisma.contactOutcome.findUniqueOrThrow({ where: { callRecordId: call.id } });
    }

    it('the agent changes his own outcome the same day, and the old one is kept', async () => {
      const r = await row('A1');
      const res = await post(`/contact-outcomes/${r.id}/correct`, 'A1', { outcome: 'registered' });
      expect(res.status).toBe(201);
      const after = await prisma.contactOutcome.findUniqueOrThrow({ where: { id: r.id } });
      expect(after).toMatchObject({ outcome: 'registered', correctedByStaffId: ids.A1 });
      expect(JSON.stringify(after.previous)).toContain('no_reply');
    });

    it('a day later the agent cannot; his Team Lead, his Manager and the CEO can, with a reason', async () => {
      const r = await row('A1');
      clock.at = new Date(Date.now() + 2 * 86_400_000);
      expect((await post(`/contact-outcomes/${r.id}/correct`, 'A1', { outcome: 'registered' })).status).toBe(403);
      expect((await post(`/contact-outcomes/${r.id}/correct`, 'TLA', { outcome: 'registered' })).status).toBe(400);
      expect((await post(`/contact-outcomes/${r.id}/correct`, 'TLA', { outcome: 'registered', correctionReason: 'He did register' })).status).toBe(201);
      expect((await post(`/contact-outcomes/${r.id}/correct`, 'MGR', { outcome: 'already_registered', correctionReason: 'Checked the record' })).status).toBe(201);
      expect((await post(`/contact-outcomes/${r.id}/correct`, 'CEO', { outcome: 'question_answered', correctionReason: 'Listened to the call' })).status).toBe(201);
      const after = await prisma.contactOutcome.findUniqueOrThrow({ where: { id: r.id } });
      expect(after.correctionReason).toBe('Listened to the call');
      expect(Array.isArray(after.previous) && (after.previous as unknown[]).length).toBe(3);
    });

    it('another team\'s Team Lead, another tree\'s Manager and every other role are refused', async () => {
      const r = await row('A2');
      clock.at = new Date(Date.now() + 2 * 86_400_000);
      const body = { outcome: 'registered', correctionReason: 'Not my person' };
      // correct: another team's Team Lead is refused
      expect((await post(`/contact-outcomes/${r.id}/correct`, 'TLB', body)).status).toBe(403);
      expect((await post(`/contact-outcomes/${r.id}/correct`, 'MGR2', body)).status).toBe(403);
      expect((await post(`/contact-outcomes/${r.id}/correct`, 'B1', body)).status).toBe(403);
      for (const key of ['FIN', 'HR', 'QA', 'FA']) expect((await post(`/contact-outcomes/${r.id}/correct`, key, body)).status).toBe(403);
      expect((await prisma.contactOutcome.findUniqueOrThrow({ where: { id: r.id } })).outcome).toBe('no_reply');
    });

    it('the audit log has codes and field names only: no note, no reason text, no phone', async () => {
      const call = await answeredCall('B1', { dialledPhoneEncrypted: encryptDialledNumber('+919833300009') });
      await post(`/calls/${call.id}/outcome`, 'B1', { outcome: 'not_interested', reasons: ['other'], note: 'secret typed words' });
      const rowDb = await prisma.contactOutcome.findUniqueOrThrow({ where: { callRecordId: call.id } });
      const logs = await prisma.auditLog.findMany({ where: { entityType: 'contact_outcome', entityCode: rowDb.id } });
      expect(logs.length).toBeGreaterThan(0);
      const text = JSON.stringify(logs);
      expect(text).not.toContain('secret typed words');
      expect(text).not.toContain('9833300009');
      expect(rowDb.note).toBe('secret typed words');
    });
  });

  describe('"Leads today" report', () => {
    async function seedDay() {
      const today = new Date();
      const mk = (staffKey: string, outcome: string, extra: Record<string, unknown> = {}) =>
        prisma.contactOutcome.create({ data: { staffId: ids[staffKey], channel: 'call', source: 'call', outcome, createdAt: today, ...extra } });
      await mk('B2', 'registered');
      await mk('B2', 'not_interested', { reasons: ['fee_too_high', 'does_not_trust'] });
      await mk('B2', 'not_interested', { reasons: ['fee_too_high'] });
      await mk('B2', 'no_reply', { channel: 'whatsapp', source: 'ad', conversationId: randomUUID(), openedAt: today });
      const calls = [await answeredCall('B2', { agentOutcome: 'other' }), await answeredCall('B2')];
      void calls;
      const missed = await prisma.callbackTask.create({ data: { callId: `CO-CB-${tag}-rep`, phone: '+919844400001', status: 'completed', assignedToStaffId: ids.B2, firstAttemptAt: today } });
      callbackIds.push(missed.id);
    }

    it('counts a seeded day for the agent, his Team Lead, the Manager and the CEO; each sees only their own scope', async () => {
      await seedDay();
      const agent = await get('/reports/contact-outcomes?groupBy=agent', 'B2');
      expect(agent.status).toBe(200);
      expect(agent.body.totals).toMatchObject({ callsAnswered: 2, missedCalls: 1, missedCallsCalledBack: 1 });
      expect(agent.body.outcomes.find((o: { code: string }) => o.code === 'not_interested').count).toBe(2);
      expect(agent.body.notInterestedReasons).toEqual([{ code: 'fee_too_high', label: 'Fee too high', count: 2 }, { code: 'does_not_trust', label: 'Does not trust', count: 1 }]);
      expect(agent.body.groups).toHaveLength(1);
      expect(agent.body.groups[0].label).toContain(`CO-B2-${tag}`);
      const bySource = await get('/reports/contact-outcomes?groupBy=source', 'B2');
      expect(bySource.body.groups.map((g: { key: string }) => g.key)).toEqual(expect.arrayContaining(['call', 'ad']));
      expect(bySource.body.funnel.landed).toBeGreaterThanOrEqual(4);
      // The same numbers for his Team Lead, his Manager and the CEO; not for another team's Team Lead or an agent beside him.
      for (const key of ['TLB', 'MGR2', 'CEO']) {
        const res = await get('/reports/contact-outcomes', key);
        expect(res.status).toBe(200);
        expect(res.body.totals.callsAnswered).toBeGreaterThanOrEqual(2);
      }
      // Another team's Team Lead and Manager, and an agent beside him, do not see his reasons.
      for (const key of ['TLA', 'MGR', 'B1']) {
        const res = await get('/reports/contact-outcomes', key);
        expect(res.status).toBe(200);
        expect(res.body.notInterestedReasons.find((r: { code: string }) => r.code === 'does_not_trust')).toBeUndefined();
      }
      const owners = (await get('/reports/contact-outcomes?groupBy=agent', 'TLA')).body.groups as Array<{ key: string }>;
      expect(owners.map((g) => g.key)).not.toContain(ids.B2);
    });

    it('Finance, HR, the Quality Auditor and a field agent are refused', async () => {
      for (const key of ['FIN', 'HR', 'QA', 'FA']) {
        expect((await get('/reports/contact-outcomes', key)).status).toBe(403);
        expect((await get('/contact-outcomes/options', key)).status).toBe(403);
      }
    });

    it('refuses a wrong date and a wrong grouping', async () => {
      expect((await get('/reports/contact-outcomes?from=21-12-2026', 'CEO')).status).toBe(400);
      expect((await get('/reports/contact-outcomes?groupBy=moon', 'CEO')).status).toBe(400);
      expect((await get('/reports/contact-outcomes?from=2026-01-01&to=2026-12-31', 'CEO')).status).toBe(400);
    });

    it('Home gives an agent his own numbers', async () => {
      const res = await get('/contact-outcomes/mine', 'B2');
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('outcomePercent');
      expect((await get('/contact-outcomes/mine', 'TLA')).status).toBe(403);
    });
  });

  describe('"Future": one automatic WhatsApp on the 1st', () => {
    async function futureRow(blocked = false) {
      const seeker = await prisma.jobSeeker.create({ data: { code: `JS-CO${tag}F${seekerIds.length}`, name: 'Sunita Rao', phone: phone(), minSalary: 1, maxSalary: 2, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'lead' } });
      seekerIds.push(seeker.id);
      if (blocked) {
        await prisma.contactBlock.create({ data: { subjectType: 'job_seeker', subjectId: seeker.id, kind: 'do_not_call', phoneHash: 'x', liveKey: `job_seeker|${seeker.id}|do_not_call` } });
      }
      const row = await prisma.contactOutcome.create({
        data: { staffId: ids.A1, channel: 'call', source: 'call', outcome: 'future', followUpMonth: '2027-02', followUpAt: new Date('2027-01-31T18:30:00.000Z'), subjectType: 'job_seeker', subjectId: seeker.id },
      });
      return { seeker, row };
    }
    const sentCount = (seekerId: string) => prisma.messageLog.count({ where: { subjectId: seekerId, template: 'future_follow_up' } });

    it('sends once in the morning, never twice', async () => {
      const { seeker, row } = await futureRow();
      const svc = app.get(FutureFollowUpService);
      const morning = new Date('2027-02-01T05:30:00.000Z'); // 11:00 IST
      const first = await svc.sweep(morning);
      expect(first.sent).toBeGreaterThanOrEqual(1);
      expect(await sentCount(seeker.id)).toBe(1);
      expect(await prisma.contactOutcome.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ futureMessageStatus: 'sent' });
      await svc.sweep(new Date(morning.getTime() + 120_000));
      expect(await sentCount(seeker.id)).toBe(1);
    });

    it('waits for 9 AM: nothing goes in quiet hours, and it goes when they end', async () => {
      const { seeker, row } = await futureRow();
      const svc = app.get(FutureFollowUpService);
      expect(await svc.sweep(new Date('2027-01-31T20:00:00.000Z'))).toMatchObject({ quietHours: true, sent: 0 }); // 1:30 AM IST on the 1st... before the 1st's due time is irrelevant
      expect(await sentCount(seeker.id)).toBe(0);
      expect((await prisma.contactOutcome.findUniqueOrThrow({ where: { id: row.id } })).futureMessageAt).toBeNull();
      await svc.sweep(new Date('2027-02-01T03:45:00.000Z')); // 9:15 IST
      expect(await sentCount(seeker.id)).toBe(1);
    });

    it('skips a person with a wrong-number or do-not-call block, once, and says why', async () => {
      const { seeker, row } = await futureRow(true);
      const svc = app.get(FutureFollowUpService);
      await svc.sweep(new Date('2027-02-01T05:30:00.000Z'));
      expect(await sentCount(seeker.id)).toBe(0);
      expect(await prisma.contactOutcome.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ futureMessageStatus: 'skipped_blocked' });
    });

    it('skips a job seeker under 18', async () => {
      const { seeker, row } = await futureRow();
      await prisma.jobSeeker.update({ where: { id: seeker.id }, data: { dateOfBirth: new Date('2012-05-05T00:00:00.000Z') } });
      await app.get(FutureFollowUpService).sweep(new Date('2027-02-01T05:30:00.000Z'));
      expect(await sentCount(seeker.id)).toBe(0);
      expect((await prisma.contactOutcome.findUniqueOrThrow({ where: { id: row.id } })).futureMessageStatus).toBe('skipped_under_18');
    });
  });
});
