import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { phoneProofHash } from '../../common/number-proof/number-proof.service';
import { encryptDialledNumber } from '../whatsapp-inbox/dialled-number';
import { ReachRuleService } from './reach-rule.service';

/**
 * The missed-call rule with the switch on (27 Dec 2026), on a real database, with a fixed clock in 2031 so other specs' data
 * stays out: chats found on another number of the record, a saved result, a registration, a call marked busy, customers, two
 * spellings of one number, the sweep reading all open rows in pages, and the read-only CEO dry run.
 */
const NOW = new Date('2031-03-12T10:00:00.000Z'); // Wednesday 15:30 IST
const z = (iso: string) => new Date(iso);

describe('Reach rule with the switch on (27 Dec 2026)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let reach: ReachRuleService;
  let switches: RuntimeSwitchService;
  const stamp = String(Date.now());
  const staffIds: string[] = [];
  const convIds: string[] = [];
  const seekerIds: string[] = [];
  const businessIds: string[] = [];
  let n = 0;
  const newTen = () => `78${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;
  type S = { id: string; role: string; code: string };
  let ceo: S;
  let manager: S;
  let agent: S;
  const bearer = (s: S) => `Bearer ${jwt.sign({ sub: s.id, role: s.role, code: s.code, email: null })}`;

  async function makeStaff(role: string, code: string): Promise<S> {
    const i = staffIds.length;
    const s = await prisma.staff.create({ data: { code, name: `Reach2 ${role} ${i}`, email: `reach2-${role}-${stamp}-${i}@laboura.local`, passwordHash: await bcrypt.hash('Reach-Password-1', 4), role, status: 'active' } });
    staffIds.push(s.id);
    return { id: s.id, role: s.role, code: s.code };
  }
  async function ring(ten: string, at: string, extra: Record<string, unknown> = {}, spelling: (t: string) => string = (t) => `+91${t}`) {
    n += 1;
    return prisma.callbackTask.create({ data: { callId: `rr2-${stamp}-${n}`, phone: spelling(ten), status: 'pending', createdAt: z(at), ...extra } });
  }
  async function callBack(ten: string, at: string, answered: boolean, extra: Record<string, unknown> = {}) {
    n += 1;
    return prisma.callRecord.create({
      data: { code: `RR2-C-${stamp}-${n}`, provider: 'mock', providerCallId: `rr2-${stamp}-c${n}`, providerStatus: answered ? 'completed' : 'no_answer', answered, direction: 'outbound', staffId: agent.id, startedAt: z(at), createdAt: z(at), dialledPhoneEncrypted: encryptDialledNumber(`+91${ten}`), dialledPhoneLast4: ten.slice(-4), ...extra },
    });
  }
  async function chat(ten: string, extra: Record<string, unknown> = {}) {
    const c = await prisma.whatsAppConversation.create({ data: { phone: `+91${ten}`, lastMessageAt: z('2031-03-12T05:00:00Z'), ...extra } });
    convIds.push(c.id);
    return c;
  }
  const msg = (conversationId: string, direction: 'in' | 'out', at: string, extra: Record<string, unknown> = {}) =>
    prisma.whatsAppMessage.create({ data: { conversationId, direction, kind: 'text', body: direction === 'in' ? 'hello there' : 'hi from us', status: direction === 'in' ? 'received' : 'sent', createdAt: z(at), ...extra } });
  const viewNew = async (ten: string, now = NOW) => (await reach.viewPeople([{ phone: `+91${ten}` }], now, { rule: 'new' })).get(ten)!;
  const viewDefault = async (ten: string, now = NOW) => (await reach.viewPeople([{ phone: `+91${ten}` }], now)).get(ten)!;
  const task = (id: string) => prisma.callbackTask.findUniqueOrThrow({ where: { id } });
  async function seeker(ten: string, extra: Record<string, unknown> = {}) {
    n += 1;
    const row = await prisma.jobSeeker.create({
      data: { code: `JS-R2-${stamp}-${n}`, name: `Reach2 Seeker ${n}`, phone: `+91${ten}`, status: 'lead', city: 'Bengaluru', phoneVerified: true, minSalary: 1500000, maxSalary: 2000000, guaranteeFloorPaise: 1500000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', ...extra },
    });
    seekerIds.push(row.id);
    return row;
  }
  const setSwitch = (value: 'on' | 'off') => switches.set({ id: ceo.id, role: 'ceo' }, 'reach_rule', value, 'reach rule v2 test');

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    reach = app.get(ReachRuleService);
    switches = app.get(RuntimeSwitchService);
    ceo = await makeStaff('ceo', `R2-CEO-${stamp}`);
    manager = await makeStaff('manager', `R2-MG-${stamp}`);
    agent = await makeStaff('call_agent', `R2-CA-${stamp}`);
    await prisma.runtimeSwitch.deleteMany({ where: { key: 'reach_rule' } });
  });

  afterAll(async () => {
    await prisma.runtimeSwitch.deleteMany({ where: { key: 'reach_rule' } });
    await prisma.contactOutcome.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.extraContactNumber.deleteMany({ where: { subjectId: { in: [...seekerIds, ...businessIds] } } });
    await prisma.statusHistory.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.callbackTask.deleteMany({ where: { callId: { startsWith: `rr2-${stamp}` } } });
    await prisma.callRecord.deleteMany({ where: { code: { startsWith: `RR2-C-${stamp}` } } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: convIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('SWITCH OFF = today: a person who wrote and was answered in the chat is still "waiting" and nothing is closed; the new reading closes it', async () => {
    const ten = newTen();
    const t = await ring(ten, '2031-03-12T04:00:00Z');
    const c = await chat(ten);
    await msg(c.id, 'in', '2031-03-12T04:05:00Z');
    await msg(c.id, 'out', '2031-03-12T04:40:00Z', { sentByStaffId: agent.id });
    const off = await viewDefault(ten);
    expect([off.rule, off.state, off.reason]).toEqual(['old', 'waiting', null]);
    expect(await reach.sweep(NOW)).toEqual({ reached: 0, couldNotReach: 0 });
    expect((await task(t.id)).status).toBe('pending');
    const asNew = await viewNew(ten);
    expect([asNew.rule, asNew.state, asNew.reason, asNew.detail]).toEqual(['new', 'done', 'reached_whatsapp', 'answered_in_chat']);
  });

  it('chats on another number: missed from A, the job seeker has WhatsApp number B, the chat is on B = Done by WhatsApp; only with the new rule', async () => {
    const a = newTen();
    const b = newTen();
    await seeker(a, { whatsappPhone: `+91${b}` });
    await ring(a, '2031-03-12T04:00:00Z');
    const c = await chat(b);
    await msg(c.id, 'out', '2031-03-12T04:30:00Z', { sentByStaffId: agent.id });
    await msg(c.id, 'in', '2031-03-12T05:00:00Z');
    const asNew = await viewNew(a);
    expect([asNew.state, asNew.reason, asNew.detail, asNew.inChats]).toEqual(['done', 'reached_whatsapp', null, true]);
    const old = (await reach.viewPeople([{ phone: `+91${a}` }], NOW, { rule: 'old' })).get(a)!;
    expect([old.state, old.inChats]).toEqual(['open', false]); // today's reading never finds the chat on B
  });

  it('chats on an extra number marked for WhatsApp, and a chat linked to the record, are found too; an extra number marked for calls only is not', async () => {
    const a = newTen();
    const extra = newTen();
    const s = await seeker(a);
    await prisma.extraContactNumber.create({ data: { subjectType: 'job_seeker', subjectId: s.id, phone: `+91${extra}`, name: 'Brother', relation: 'family', useFor: 'whatsapp' } });
    await ring(a, '2031-03-12T04:00:00Z');
    const c = await chat(extra);
    await msg(c.id, 'out', '2031-03-12T04:30:00Z', { sentByStaffId: agent.id });
    await msg(c.id, 'in', '2031-03-12T05:00:00Z');
    expect((await viewNew(a)).state).toBe('done');

    const a2 = newTen();
    const calls = newTen();
    const s2 = await seeker(a2);
    await prisma.extraContactNumber.create({ data: { subjectType: 'job_seeker', subjectId: s2.id, phone: `+91${calls}`, name: 'Friend', relation: 'friend', useFor: 'calls' } });
    await ring(a2, '2031-03-12T04:00:00Z');
    const c2 = await chat(calls);
    await msg(c2.id, 'out', '2031-03-12T04:30:00Z', { sentByStaffId: agent.id });
    await msg(c2.id, 'in', '2031-03-12T05:00:00Z');
    expect((await viewNew(a2)).state).toBe('open');

    const a3 = newTen();
    const linked = newTen();
    const s3 = await seeker(a3);
    await ring(a3, '2031-03-12T04:00:00Z');
    const c3 = await chat(linked, { subjectType: 'job_seeker', subjectId: s3.id });
    await msg(c3.id, 'out', '2031-03-12T04:30:00Z', { sentByStaffId: agent.id });
    await msg(c3.id, 'in', '2031-03-12T05:00:00Z');
    expect((await viewNew(a3)).state).toBe('done');
  });

  it('a result saved by an agent (not interested, found through the number) and a registration after the ring close the row; a result saved BEFORE the ring does not', async () => {
    const saved = newTen();
    await ring(saved, '2031-03-12T04:00:00Z');
    await prisma.contactOutcome.create({ data: { phoneHash: phoneProofHash(saved), channel: 'missed_call', staffId: agent.id, outcome: 'not_interested', reasons: ['just_enquiring'], createdAt: z('2031-03-12T04:30:00Z') } });
    const vs = await viewNew(saved);
    expect([vs.state, vs.reason]).toEqual(['done', 'result_saved']);

    const later = newTen();
    await ring(later, '2031-03-12T04:00:00Z');
    await prisma.contactOutcome.create({ data: { phoneHash: phoneProofHash(later), channel: 'missed_call', staffId: agent.id, outcome: 'call_back', followUpAt: z('2031-03-13T04:00:00Z'), createdAt: z('2031-03-12T04:30:00Z') } });
    expect((await viewNew(later)).state).toBe('open'); // call back is not a result that finishes anything

    const before = newTen();
    await prisma.contactOutcome.create({ data: { phoneHash: phoneProofHash(before), channel: 'call', staffId: agent.id, outcome: 'not_interested', reasons: ['other'], note: 'old note', createdAt: z('2031-03-11T04:30:00Z') } });
    await ring(before, '2031-03-12T04:00:00Z');
    expect((await viewNew(before)).state).toBe('open');

    const reg = newTen();
    const s = await seeker(reg, { status: 'consented' });
    await prisma.jobSeeker.update({ where: { id: s.id }, data: { createdAt: z('2031-03-12T03:00:00Z') } });
    await prisma.statusHistory.create({ data: { subjectType: 'job_seeker', subjectId: s.id, fromStatus: 'lead', toStatus: 'consented', reason: 'test', changedAt: z('2031-03-12T05:30:00Z') } });
    await ring(reg, '2031-03-12T04:00:00Z');
    const vr = await viewNew(reg);
    expect([vr.state, vr.reason]).toEqual(['done', 'registered']);
  });

  it('a call the phone system saw as answered but the agent marked "busy" is a try, not Done', async () => {
    const ten = newTen();
    await ring(ten, '2031-03-12T04:00:00Z');
    await callBack(ten, '2031-03-12T04:20:00Z', true, { agentOutcome: 'busy' });
    const v = await viewNew(ten);
    expect([v.state, v.tries]).toEqual(['tried', 1]);
    const ok = newTen();
    await ring(ok, '2031-03-12T04:00:00Z');
    await callBack(ok, '2031-03-12T04:20:00Z', true);
    expect((await viewNew(ok)).state).toBe('done');
  });

  it('rang again and an agent picked up: every older missed call of that number is closed by the sweep (bug 1), with the switch on', async () => {
    const ten = newTen();
    const t1 = await ring(ten, '2031-03-12T04:00:00Z');
    const t2 = await ring(ten, '2031-03-12T04:05:00Z');
    n += 1;
    await prisma.callRecord.create({
      data: { code: `RR2-C-${stamp}-${n}`, provider: 'mock', providerCallId: `rr2-${stamp}-in${n}`, providerStatus: 'completed', answered: true, direction: 'inbound', staffId: agent.id, startedAt: z('2031-03-12T04:20:00Z'), createdAt: z('2031-03-12T04:20:00Z'), dialledPhoneEncrypted: encryptDialledNumber(`+91${ten}`), dialledPhoneLast4: ten.slice(-4) },
    });
    const v = await viewNew(ten);
    expect([v.state, v.reason]).toEqual(['done', 'reached_call']);
    await setSwitch('on');
    await reach.sweep(NOW);
    expect(await task(t1.id)).toMatchObject({ status: 'completed', closedReason: 'reached_call' });
    expect(await task(t2.id)).toMatchObject({ status: 'completed', closedReason: 'reached_call' });
    await setSwitch('off');
  });

  it('a customer who rang: lane customer, always the top lead; a lead with the same rings is not', async () => {
    const paid = newTen();
    await seeker(paid, { status: 'active', paymentReceivedAt: z('2031-03-01T04:00:00Z') });
    await ring(paid, '2031-03-12T04:00:00Z');
    const vp = await viewNew(paid);
    expect([vp.lane, vp.bucket, vp.state]).toEqual(['customer', 'top', 'open']);
    const plain = newTen();
    await ring(plain, '2031-03-12T04:00:00Z');
    expect((await viewNew(plain)).lane).toBe('lead');
    const biz = newTen();
    const b = await prisma.business.create({ data: { code: `RR2-B-${stamp}-${n}`, name: 'Reach2 Biz', phone: `+91${biz}`, businessType: 'restaurant', locality: 'JP Nagar', createdAt: z('2031-03-01T04:00:00Z') } as never });
    businessIds.push(b.id);
    await ring(biz, '2031-03-12T04:00:00Z');
    expect((await viewNew(biz)).lane).toBe('customer');
  });

  it('two spellings of one number are one person with all their rings (+91XXXXXXXXXX and 0XXXXXXXXXX)', async () => {
    const ten = newTen();
    const t1 = await ring(ten, '2031-03-12T04:00:00Z');
    const t2 = await ring(ten, '2031-03-12T04:05:00Z', {}, (t) => `0${t}`);
    const v = await viewNew(ten);
    expect(v.rings).toBe(2);
    expect(v.openTaskIds.sort()).toEqual([t1.id, t2.id].sort());
  });

  it('a ring outside working hours is counted apart and its 30-minute clock starts at the next opening (company shift, Mon-Sat)', async () => {
    const ten = newTen();
    await ring(ten, '2031-03-12T15:10:00Z'); // Wednesday 8:40 PM IST
    const v = await viewNew(ten, z('2031-03-12T16:00:00Z'));
    expect([v.state, v.ringsInWorkingHours, v.ringsOutsideWorkingHours]).toEqual(['open', 0, 1]);
    expect(v.callBackClockStartsAt).toEqual(z('2031-03-13T04:00:00Z')); // Thursday 9:30 AM IST
    const inHours = newTen();
    await ring(inHours, '2031-03-12T05:00:00Z'); // 10:30 AM IST
    const w = await viewNew(inHours);
    expect([w.ringsInWorkingHours, w.callBackClockStartsAt]).toEqual([1, z('2031-03-12T05:00:00Z')]);
  });

  it('the sweep reads every open missed call in pages, not only the first page', async () => {
    const people = [newTen(), newTen(), newTen(), newTen(), newTen()];
    const taskIds: string[] = [];
    for (const [i, ten] of people.entries()) {
      taskIds.push((await ring(ten, `2031-03-12T04:0${i}:00Z`)).id);
      const c = await chat(ten);
      await msg(c.id, 'out', '2031-03-12T05:00:00Z', { sentByStaffId: agent.id });
      await msg(c.id, 'in', '2031-03-12T05:30:00Z');
    }
    const before = reach.openPageSize;
    reach.openPageSize = 2; // 5 of mine plus whatever else is open: at least 3 pages
    try {
      const all = await reach.readAllOpen({ callId: { startsWith: `rr2-${stamp}` } });
      expect(all.length).toBeGreaterThanOrEqual(5);
      expect(new Set(all.map((t) => t.id)).size).toBe(all.length); // no row twice across pages
      await setSwitch('on');
      await reach.sweep(NOW);
    } finally {
      reach.openPageSize = before;
      await setSwitch('off');
    }
    for (const id of taskIds) expect((await task(id)).status).toBe('completed');
  });

  it('DRY RUN: counts per state, changes nothing (no row, no audit line), works with the switch off, CEO only', async () => {
    await setSwitch('off');
    const before = await reach.dryRun(NOW);
    const done = newTen();
    await ring(done, '2031-03-12T04:00:00Z');
    await callBack(done, '2031-03-12T04:20:00Z', true);
    const inChat = newTen();
    await ring(inChat, '2031-03-12T04:00:00Z');
    const c = await chat(inChat);
    await msg(c.id, 'in', '2031-03-12T04:05:00Z');
    await msg(c.id, 'out', '2031-03-12T04:40:00Z', { sentByStaffId: agent.id });
    const waiting = newTen();
    await ring(waiting, '2031-03-12T04:00:00Z');
    const cw = await chat(waiting);
    await msg(cw.id, 'out', '2031-03-12T09:00:00Z', { sentByStaffId: agent.id });
    const cold = newTen();
    await ring(cold, '2031-03-08T04:00:00Z'); // 4 days ago, once, no record, no chat: the parked preview
    const open = newTen();
    await ring(open, '2031-03-12T09:00:00Z');

    const rowsBefore = await prisma.callbackTask.findMany({ where: { callId: { startsWith: `rr2-${stamp}` } }, select: { id: true, status: true, closedReason: true, completedAt: true, updatedAt: true }, orderBy: { id: 'asc' } });
    const auditBefore = await prisma.auditLog.count();
    const after = await reach.dryRun(NOW); // the same call the route makes, with the fixed clock of this spec
    const res = await request(app.getHttpServer()).get('/ceo/missed-calls/dry-run').set('Authorization', bearer(ceo)).expect(200);
    expect(Object.keys(res.body).sort()).toEqual(Object.keys(after).sort());
    expect(await prisma.auditLog.count()).toBe(auditBefore);
    expect(await prisma.callbackTask.findMany({ where: { callId: { startsWith: `rr2-${stamp}` } }, select: { id: true, status: true, closedReason: true, completedAt: true, updatedAt: true }, orderBy: { id: 'asc' } })).toEqual(rowsBefore);

    expect(after.readOnly).toBe(true);
    expect(after.switchOn).toBe(false);
    const d = (pick: (x: typeof before) => number) => pick(after) - pick(before);
    expect(d((x) => x.people)).toBe(5);
    expect(d((x) => x.states.doneByCall)).toBe(1);
    expect(d((x) => x.states.doneAnsweredInChat)).toBe(1);
    expect(d((x) => x.states.waitingForTheirReply)).toBe(1);
    expect(d((x) => x.states.open)).toBe(2);
    expect(d((x) => x.parkedPreview)).toBe(1);
    expect(d((x) => x.stillWaiting)).toBe(3);
    expect(d((x) => x.waitingAfterParking)).toBe(2);
    expect(Object.values(after.states).reduce((a, b) => a + b, 0)).toBe(after.people);
    // no phone number, no name and no rupee figure in the answer
    expect(JSON.stringify(res.body)).not.toMatch(/\+?91\d{10}|paise|amount|rupee/i);
    await request(app.getHttpServer()).get('/ceo/missed-calls/dry-run').set('Authorization', bearer(manager)).expect(403);
    await request(app.getHttpServer()).get('/ceo/missed-calls/dry-run').set('Authorization', bearer(agent)).expect(403);
    await request(app.getHttpServer()).get('/ceo/missed-calls/dry-run').expect(401);
  });
});
