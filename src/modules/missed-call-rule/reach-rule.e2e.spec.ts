import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { encryptDialledNumber } from '../whatsapp-inbox/dialled-number';
import { ReachRuleService } from './reach-rule.service';

/** The reach rule on a real database, with a fixed clock in 2031 so other specs' data stays out. */
const NOW = new Date('2031-03-12T10:00:00.000Z'); // Wednesday 15:30 IST
const z = (iso: string) => new Date(iso);

describe('Reach rule engine (switch reach_rule)', () => {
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
  const newTen = () => `79${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;
  type S = { id: string; role: string; code: string };
  let ceo: S;
  let agent: S;
  let holding: S;
  const bearer = (s: S) => `Bearer ${jwt.sign({ sub: s.id, role: s.role, code: s.code, email: null })}`;

  async function makeStaff(role: string, code: string, extra: Record<string, unknown> = {}): Promise<S> {
    const i = staffIds.length;
    const s = await prisma.staff.create({ data: { code, name: `Reach ${role} ${i}`, email: `reach-${role}-${stamp}-${i}@laboura.local`, passwordHash: await bcrypt.hash('Reach-Password-1', 4), role, status: 'active', ...extra } });
    staffIds.push(s.id);
    return { id: s.id, role: s.role, code: s.code };
  }
  async function ring(ten: string, at: string, extra: Record<string, unknown> = {}) {
    n += 1;
    return prisma.callbackTask.create({ data: { callId: `rr-${stamp}-${n}`, phone: `+91${ten}`, status: 'pending', createdAt: z(at), ...extra } });
  }
  async function ourCall(ten: string, at: string, answered: boolean, staffId: string) {
    n += 1;
    return prisma.callRecord.create({
      data: { code: `RR-C-${stamp}-${n}`, provider: 'mock', providerCallId: `rr-${stamp}-c${n}`, providerStatus: answered ? 'completed' : 'no_answer', answered, direction: 'outbound', staffId, startedAt: z(at), createdAt: z(at), dialledPhoneEncrypted: encryptDialledNumber(`+91${ten}`), dialledPhoneLast4: ten.slice(-4) },
    });
  }
  async function chat(ten: string, assignedStaffId: string | null = null) {
    const c = await prisma.whatsAppConversation.create({ data: { phone: `+91${ten}`, assignedStaffId, lastMessageAt: z('2031-03-12T05:00:00Z') } });
    convIds.push(c.id);
    return c;
  }
  const msg = (conversationId: string, direction: 'in' | 'out', at: string, extra: Record<string, unknown> = {}) =>
    prisma.whatsAppMessage.create({ data: { conversationId, direction, kind: 'text', body: direction === 'in' ? 'hello there' : 'hi from us', status: direction === 'in' ? 'received' : 'sent', createdAt: z(at), ...extra } });
  const viewOf = async (ten: string, now = NOW) => (await reach.viewPeople([{ phone: `+91${ten}` }], now)).get(ten)!;
  const statusOf = async (id: string) => prisma.callbackTask.findUniqueOrThrow({ where: { id } });

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    reach = app.get(ReachRuleService);
    switches = app.get(RuntimeSwitchService);
    ceo = await makeStaff('ceo', `RR-CEO-${stamp}`);
    agent = await makeStaff('call_agent', `RR-CA-${stamp}`);
    holding = await makeStaff('call_agent', 'CA-00005').catch(async () => {
      const existing = await prisma.staff.findUniqueOrThrow({ where: { code: 'CA-00005' } });
      return { id: existing.id, role: existing.role, code: existing.code };
    });
  });

  afterAll(async () => {
    await prisma.runtimeSwitch.deleteMany({ where: { key: 'reach_rule' } });
    await prisma.callbackTask.deleteMany({ where: { callId: { startsWith: `rr-${stamp}` } } });
    await prisma.callRecord.deleteMany({ where: { code: { startsWith: `RR-C-${stamp}` } } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: convIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.callRequest.deleteMany({ where: { note: `rr-${stamp}` } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds }, code: { not: 'CA-00005' } } });
    await app.close();
  });

  it('one person is one row however many times they rang', async () => {
    const ten = newTen();
    await ring(ten, '2031-03-12T04:00:00Z');
    await ring(ten, '2031-03-12T04:05:00Z');
    await ring(ten, '2031-03-12T04:09:00Z');
    const v = await viewOf(ten);
    expect(v.rings).toBe(3);
    expect(v.state).toBe('open');
    expect(v.openTaskIds).toHaveLength(3);
  });

  it('a bot or automatic message is not a staff touch and their reply to it is not Done; a staff message is Waiting; their reply after it is Done', async () => {
    const botOnly = newTen();
    await ring(botOnly, '2031-03-12T04:00:00Z');
    const cb = await chat(botOnly);
    await msg(cb.id, 'out', '2031-03-12T04:01:00Z', { kind: 'bot', sentByStaffId: null });
    await msg(cb.id, 'out', '2031-03-12T04:02:00Z', { kind: 'auto', sentByStaffId: null });
    await msg(cb.id, 'in', '2031-03-12T04:10:00Z');
    const vb = await viewOf(botOnly);
    expect(vb.state).toBe('open');
    expect(vb.wroteOnWhatsApp).toBe(true);

    const staffOnly = newTen();
    await ring(staffOnly, '2031-03-12T04:00:00Z');
    const cs = await chat(staffOnly);
    await msg(cs.id, 'out', '2031-03-12T05:00:00Z', { sentByStaffId: agent.id });
    const vs = await viewOf(staffOnly);
    expect(vs.state).toBe('waiting');
    expect(vs.waitingSince).toEqual(z('2031-03-12T05:00:00Z'));
    expect(vs.reopenAt).toEqual(z('2031-03-13T05:00:00Z')); // 24 h later, 10:30 IST Thursday: office hours

    await msg(cs.id, 'in', '2031-03-12T05:30:00Z');
    const vd = await viewOf(staffOnly);
    expect([vd.state, vd.reason]).toEqual(['done', 'reached_whatsapp']);
  });

  it('waiting comes back after 24 hours on the clock', async () => {
    const ten = newTen();
    await ring(ten, '2031-03-11T04:00:00Z');
    const c = await chat(ten);
    await msg(c.id, 'out', '2031-03-11T05:00:00Z', { sentByStaffId: agent.id }); // Tue 10:30 IST
    expect((await viewOf(ten, z('2031-03-12T04:59:00Z'))).state).toBe('waiting');
    const back = await viewOf(ten, z('2031-03-12T05:00:00Z'));
    expect([back.state, back.reopened]).toEqual(['open', true]);
  });

  it('the sweep closes people reached and people we could not reach, only with the switch on, and a new ring reopens with tries at zero', async () => {
    const reached = newTen();
    const t1 = await ring(reached, '2031-03-12T04:00:00Z');
    const t1b = await ring(reached, '2031-03-12T04:10:00Z');
    const c = await chat(reached);
    await msg(c.id, 'out', '2031-03-12T05:00:00Z', { sentByStaffId: agent.id });
    await msg(c.id, 'in', '2031-03-12T05:30:00Z');

    const lost = newTen();
    const t2 = await ring(lost, '2031-03-12T03:00:00Z'); // 08:30 IST: low score
    await ourCall(lost, '2031-03-12T04:00:00Z', false, agent.id);

    const stillTrying = newTen();
    const t3 = await ring(stillTrying, '2031-03-12T05:00:00Z');
    await ring(stillTrying, '2031-03-12T05:01:00Z');
    await ring(stillTrying, '2031-03-12T05:02:00Z'); // 3 rings: normal or top, one try is not enough
    await ourCall(stillTrying, '2031-03-12T06:00:00Z', false, agent.id);

    expect(await reach.sweep(NOW)).toEqual({ reached: 0, couldNotReach: 0 }); // switch off: nothing changes
    expect((await statusOf(t1.id)).status).toBe('pending');

    await switches.set({ id: ceo.id, role: 'ceo' }, 'reach_rule', 'on', 'reach rule test');
    const res = await reach.sweep(NOW);
    expect(res.reached).toBeGreaterThanOrEqual(1);
    expect(res.couldNotReach).toBeGreaterThanOrEqual(1);
    expect(await statusOf(t1.id)).toMatchObject({ status: 'completed', closedReason: 'reached_whatsapp' });
    expect((await statusOf(t1b.id)).closedReason).toBe('reached_whatsapp');
    expect(await statusOf(t2.id)).toMatchObject({ status: 'completed', closedReason: 'could_not_reach' });
    expect((await statusOf(t3.id)).status).toBe('pending');
    expect((await viewOf(stillTrying)).state).toBe('tried');

    // a new ring after "could not reach" opens it again, tries back to zero
    const t4 = await ring(lost, '2031-03-12T07:00:00Z');
    const again = await viewOf(lost);
    expect([again.state, again.tries, again.rings]).toEqual(['open', 0, 1]);
    await reach.sweep(NOW);
    expect((await statusOf(t4.id)).status).toBe('pending');
  });

  it('the pile goes out by priority then score; people held by a live chat are left out until they ring twice after our message or ask for a call', async () => {
    const plain = newTen();
    const plainTask = await ring(plain, '2031-03-12T04:00:00Z');
    const biz = newTen();
    const business = await prisma.business.create({ data: { code: `RR-B-${stamp}`, name: 'Reach Biz', phone: `+91${biz}`, businessType: 'restaurant', locality: 'JP Nagar' } as never });
    businessIds.push(business.id);
    const bizTask = await ring(biz, '2031-03-12T05:00:00Z');
    const held = newTen();
    const heldTask = await ring(held, '2031-03-12T03:30:00Z');
    const hc = await chat(held, agent.id);
    await msg(hc.id, 'out', '2031-03-12T09:00:00Z', { sentByStaffId: agent.id });
    await msg(hc.id, 'in', '2031-03-12T09:30:00Z');
    const asked = newTen();
    const askedTask = await ring(asked, '2031-03-12T03:40:00Z');
    const ac = await chat(asked, agent.id);
    await msg(ac.id, 'in', '2031-03-12T09:30:00Z');
    await prisma.callRequest.create({ data: { conversationId: ac.id, phone: `+91${asked}`, note: `rr-${stamp}`, requestedByStaffId: agent.id } });

    const { ordered } = await reach.rankPile([plainTask, bizTask, heldTask, askedTask], NOW);
    const ids = ordered.map((t) => t.id);
    expect(ids).not.toContain(heldTask.id);
    expect(ids.indexOf(bizTask.id)).toBeLessThan(ids.indexOf(plainTask.id));
    expect(ids).toContain(askedTask.id);
    expect((await viewOf(biz)).priority).toBe(1);
    expect((await viewOf(plain)).priority).toBe(3);
  });

  it('the backlog list shows score, bucket and priority, scoped like the missed-calls list', async () => {
    const res = await request(app.getHttpServer()).get('/telephony/missed-calls/backlog').set('Authorization', bearer(ceo)).expect(200);
    expect(Array.isArray(res.body.rows)).toBe(true);
    const row = res.body.rows[0];
    expect(row).toEqual(expect.objectContaining({ score: expect.any(Number), bucket: expect.stringMatching(/top|normal|low/), priority: expect.any(Number), state: expect.any(String) }));
    for (let i = 1; i < res.body.rows.length; i += 1) {
      const a = res.body.rows[i - 1];
      const b = res.body.rows[i];
      expect(a.priority < b.priority || (a.priority === b.priority && a.score >= b.score)).toBe(true);
    }
    // no rupee figures, no whole job seeker record
    expect(JSON.stringify(res.body)).not.toMatch(/paise|amount|rupee/i);
    await request(app.getHttpServer()).get('/telephony/missed-calls/backlog').set('Authorization', bearer(agent)).expect(403);
  });

  it('"Reached x of y people" counts people, once each, and leaves CA-00005 out', async () => {
    const a = newTen();
    const b = newTen();
    const range = { start: z('2031-03-12T00:00:00Z'), end: z('2031-03-13T00:00:00Z') };
    await ring(a, '2031-03-12T04:00:00Z', { assignedToStaffId: agent.id, status: 'assigned', assignedAt: z('2031-03-12T04:01:00Z') });
    await ring(a, '2031-03-12T04:05:00Z', { assignedToStaffId: agent.id, status: 'assigned', assignedAt: z('2031-03-12T04:06:00Z') });
    await ring(b, '2031-03-12T04:10:00Z', { assignedToStaffId: agent.id, status: 'assigned', assignedAt: z('2031-03-12T04:11:00Z') });
    await ring(b, '2031-03-12T04:12:00Z', { assignedToStaffId: holding.id, status: 'assigned', assignedAt: z('2031-03-12T04:13:00Z') });
    await ourCall(a, '2031-03-12T06:00:00Z', true, agent.id);
    const out = await reach.reachedOfPeople([agent, holding], range, NOW);
    expect(out.get(agent.id)).toEqual({ reached: 1, total: 2 });
    expect(out.has(holding.id)).toBe(false);
  });
});
