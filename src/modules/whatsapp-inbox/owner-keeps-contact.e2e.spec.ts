import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { createHmac } from 'crypto';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { WHATSAPP_PROVIDER } from '../../common/whatsapp/whatsapp.interface';
import { MockWhatsAppProvider } from '../../common/whatsapp/mock-whatsapp.provider';
import { WhatsAppInboxClock } from './whatsapp-inbox.clock';
import { WhatsAppInboxService } from './whatsapp-inbox.service';
import { loadAgentWaiting } from './agent-waiting';

const APP_SECRET = 'whatsapp_app_secret_for_owner_tests_32c';
/** Wednesday 14 April 2027, 11:00 IST: a date no other suite opens attendance days on. */
const DAY_11 = new Date('2027-04-14T05:30:00.000Z');
const DAY = new Date('2027-04-14T00:00:00.000Z');
const MIN = 60_000;

class FrozenClock {
  at = DAY_11;
  now(): Date {
    return this.at;
  }
}

/**
 * Owner decision 9 Dec 2026: the person's own agent keeps a WhatsApp conversation or partner lead even off shift;
 * only a left or deactivated owner, or one on a leave day, hands it to fair share; untouched for 2 working hours
 * of the owner's shift it moves to the next free agent on shift and the Team Lead is told; the Team Lead sees
 * what waits for each agent, an absent one's too; the agent's Home lists what was given to him while off shift.
 */
describe('Owner keeps the contact (9 Dec 2026): assignment, leave, 2-hour escalation, Team Lead view, dashboard list', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let inbox: WhatsAppInboxService;
  const clock = new FrozenClock();
  const provider = new MockWhatsAppProvider();
  const stamp = String(Date.now());
  const staffIds: string[] = [];
  const seekerIds: string[] = [];
  const referralIds: string[] = [];
  const phones: string[] = [];
  let n = 0;
  const newPhone = () => {
    const p = `+9176${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;
    phones.push(p);
    return p;
  };
  let wamid = 0;

  type S = { id: string; role: string; code: string };
  let ceo: S;
  let manager: S;
  let tl: S;
  let owner: S;
  let other: S;
  let third: S;

  const bearer = (s: S) => `Bearer ${jwt.sign({ sub: s.id, role: s.role, code: s.code, email: null })}`;
  const api = () => request(app.getHttpServer());

  async function makeStaff(role: string, boss?: S): Promise<S> {
    const i = staffIds.length;
    const s = await prisma.staff.create({
      data: {
        code: `OK-${role.slice(0, 3).toUpperCase()}-${stamp}-${i}`,
        name: `Owner keeps ${role} ${i}`,
        email: `ok-${role}-${stamp}-${i}@laboura.local`,
        passwordHash: await bcrypt.hash('Owner-Keeps-Password-1', 4),
        role,
        status: 'active',
        teamLeadId: boss && role === 'call_agent' ? boss.id : null,
        reportsToId: boss?.id ?? null,
      },
    });
    staffIds.push(s.id);
    return { id: s.id, role: s.role, code: s.code };
  }

  async function makeSeeker(registeredBy: S | null) {
    const s = await prisma.jobSeeker.create({
      data: {
        code: `JS-K${stamp.slice(-5)}${seekerIds.length}`,
        name: `Keeps Person ${seekerIds.length}`,
        phone: newPhone(),
        minSalary: 1500000,
        maxSalary: 1800000,
        preferredCallWindowStart: '09:00',
        preferredCallWindowEnd: '21:00',
        status: 'lead',
        registeredByStaffId: registeredBy?.id ?? null,
        trades: { create: { trade: 'Cook', isPrimary: true } },
      },
    });
    seekerIds.push(s.id);
    return s;
  }

  async function makePartner(registeredBy: S | null) {
    const r = await prisma.referral.create({ data: { code: `RF-K${stamp.slice(-5)}${referralIds.length}`, name: 'Keeps Partner', phone: newPhone(), registeredByStaffId: registeredBy?.id ?? null } });
    referralIds.push(r.id);
    return r;
  }

  async function makeLead(partnerId: string, extra: { assignedStaffId?: string | null } = {}) {
    return prisma.referralLead.create({
      data: { referralId: partnerId, name: 'Keeps Lead', phone: newPhone(), lookingFor: 'job', source: 'link', status: 'open', assignedStaffId: extra.assignedStaffId ?? null, createdAt: clock.now() },
    });
  }

  async function signIn(staff: S) {
    await prisma.attendanceDay.upsert({
      where: { staffId_date: { staffId: staff.id, date: DAY } },
      create: { staffId: staff.id, date: DAY, loginAt: clock.now(), dayType: 'open' },
      update: { loginAt: clock.now(), logoutAt: null, dayType: 'open' },
    });
  }

  function webhookBody(phone: string, text: string) {
    const from = phone.replace('+', '');
    return JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [{ id: 'WABA', changes: [{ field: 'messages', value: {
        messaging_product: 'whatsapp',
        metadata: { display_phone_number: '918000000000', phone_number_id: '1' },
        contacts: [{ profile: { name: 'Sender' }, wa_id: from }],
        messages: [{ from, id: `wamid.K.${stamp}.${(wamid += 1)}`, timestamp: String(Math.floor(clock.now().getTime() / 1000)), type: 'text', text: { body: text } }],
      } }] }],
    });
  }

  function deliver(phone: string, text: string) {
    const raw = webhookBody(phone, text);
    const sig = `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`;
    return api().post('/whatsapp/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sig).send(raw).expect(200);
  }

  const conversation = (phone: string) => prisma.whatsAppConversation.findUniqueOrThrow({ where: { phone } });

  /** One sweep every 10 working minutes, `count` times. */
  async function sweeps(count: number) {
    for (let i = 0; i < count; i += 1) {
      clock.at = new Date(clock.at.getTime() + 10 * MIN);
      await inbox.sweep(clock.now());
    }
  }

  beforeAll(async () => {
    process.env.WHATSAPP_APP_SECRET = APP_SECRET;
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(WHATSAPP_PROVIDER)
      .useValue(provider)
      .overrideProvider(WhatsAppInboxClock)
      .useValue(clock)
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    inbox = app.get(WhatsAppInboxService);
    ceo = await makeStaff('ceo');
    manager = await makeStaff('manager', ceo);
    tl = await makeStaff('team_lead', manager);
    owner = await makeStaff('call_agent', tl);
    other = await makeStaff('call_agent', tl);
    third = await makeStaff('call_agent', tl);
  }, 120000);

  beforeEach(async () => {
    clock.at = DAY_11;
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: [owner.id, other.id, third.id] } }, data: { status: 'active', shiftStart: null, shiftEnd: null } });
  });

  afterAll(async () => {
    const convs = await prisma.whatsAppConversation.findMany({ where: { phone: { in: phones } }, select: { id: true } });
    const convIds = convs.map((c) => c.id);
    const leadIds = (await prisma.referralLead.findMany({ where: { referralId: { in: referralIds } }, select: { id: true } })).map((l) => l.id);
    await prisma.notification.deleteMany({ where: { OR: [{ recipientStaffId: { in: staffIds } }, { subjectId: { in: [...convIds, ...leadIds] } }] } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: convIds } } });
    await prisma.referralLead.deleteMany({ where: { referralId: { in: referralIds } } });
    await prisma.messageLog.deleteMany({ where: { OR: [{ subjectId: { in: [...seekerIds, ...convIds] } }, { relatedId: { in: convIds } }] } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.referral.deleteMany({ where: { id: { in: referralIds } } });
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('the owner keeps a message even when he is off shift and not signed in, while another agent is on shift', async () => {
    await signIn(other);
    const person = await makeSeeker(owner);
    await deliver(person.phone, 'Any news about my job?');
    const conv = await conversation(person.phone);
    expect(conv).toMatchObject({ subjectType: 'job_seeker', subjectId: person.id, assignedStaffId: owner.id, assignmentReason: 'own_agent' });
    // A sweep does not shuffle it, nor rewrite when it was assigned.
    const assignedAt = conv.assignedAt;
    await sweeps(2);
    const after = await conversation(person.phone);
    expect(after.assignedStaffId).toBe(owner.id);
    expect(after.assignedAt?.getTime()).toBe(assignedAt?.getTime());
  });

  it('a partner lead goes to its partner\'s own agent off shift, by the sweep, and stays', async () => {
    await signIn(other);
    const partner = await makePartner(owner);
    const lead = await makeLead(partner.id);
    await inbox.sweep(clock.now());
    expect(await prisma.referralLead.findUniqueOrThrow({ where: { id: lead.id } })).toMatchObject({ assignedStaffId: owner.id, assignmentReason: 'own_agent' });
    await sweeps(1);
    expect((await prisma.referralLead.findUniqueOrThrow({ where: { id: lead.id } })).assignedStaffId).toBe(owner.id);
  });

  it('an owner on a leave day: that item goes to another agent on shift; the person stays the owner\'s', async () => {
    await signIn(other);
    await prisma.attendanceDay.create({ data: { staffId: owner.id, date: DAY, dayType: 'leave' } });
    const person = await makeSeeker(owner);
    await deliver(person.phone, 'Hello');
    const conv = await conversation(person.phone);
    expect(conv.assignedStaffId).toBe(other.id);
    expect(conv.assignmentReason).toBe('fair_share');
    expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: person.id } })).registeredByStaffId).toBe(owner.id);
  });

  it('an owner who has left (deactivated): the new agent on shift takes over by itself', async () => {
    await signIn(other);
    await prisma.staff.update({ where: { id: owner.id }, data: { status: 'inactive' } });
    const person = await makeSeeker(owner);
    await deliver(person.phone, 'Hello again');
    expect((await conversation(person.phone)).assignedStaffId).toBe(other.id);
  });

  it('nobody on shift and no owner: it still goes to an active call agent and the person gets the off-shift reply', async () => {
    const phone = newPhone();
    await deliver(phone, 'I need a job');
    const conv = await conversation(phone);
    expect(conv.assignedStaffId).not.toBeNull();
    expect(conv.assignmentReason).toBe('fair_share_off_shift');
    expect(conv.autoReplyAt).not.toBeNull();
  });

  it('2 hours untouched in the owner\'s shift: it moves to the next free agent on shift, the Team Lead is told, the person stays the owner\'s, and it does not bounce back', async () => {
    await signIn(other);
    const person = await makeSeeker(owner);
    await deliver(person.phone, 'Please call me');
    expect((await conversation(person.phone)).assignedStaffId).toBe(owner.id);
    await sweeps(11);
    expect((await conversation(person.phone)).assignedStaffId).toBe(owner.id); // 110 minutes
    await sweeps(1);
    const moved = await conversation(person.phone);
    expect(moved).toMatchObject({ assignedStaffId: other.id, assignmentReason: 'escalated', escalatedFromStaffId: owner.id });
    expect(moved.escalatedAt).not.toBeNull();
    const bell = await prisma.notification.findFirst({ where: { recipientStaffId: tl.id, kind: 'whatsapp_escalated', subjectId: moved.id } });
    expect(bell?.title).toContain('untouched 2 hours');
    expect(bell?.body).toContain(owner.code);
    expect(bell?.body).toContain(other.code);
    expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: person.id } })).registeredByStaffId).toBe(owner.id);
    // No second bell and no move back to the owner, even if the owner signs in now.
    await signIn(owner);
    await sweeps(3);
    expect((await conversation(person.phone)).assignedStaffId).toBe(other.id);
    expect(await prisma.notification.count({ where: { kind: 'whatsapp_escalated', subjectId: moved.id } })).toBe(1);
  });

  it('the 2-hour clock counts only inside the owner\'s own shift hours', async () => {
    await signIn(other);
    // His shift starts at 15:00; it is 11:00.
    await prisma.staff.update({ where: { id: owner.id }, data: { shiftStart: '15:00', shiftEnd: '21:00' } });
    const person = await makeSeeker(owner);
    await deliver(person.phone, 'Call me later');
    await sweeps(15);
    const conv = await conversation(person.phone);
    expect(conv.assignedStaffId).toBe(owner.id);
    expect(conv.ownerWaitSeconds).toBe(0);
  });

  it('an owner who answers in time keeps it: no escalation', async () => {
    await signIn(other);
    await signIn(owner);
    const person = await makeSeeker(owner);
    await deliver(person.phone, 'Hi');
    await sweeps(5);
    await api().post(`/whatsapp/conversations/${(await conversation(person.phone)).id}/reply`).set('Authorization', bearer(owner)).send({ text: 'Hello, how can I help?' }).expect(200);
    await sweeps(15);
    expect(await conversation(person.phone)).toMatchObject({ assignedStaffId: owner.id, escalatedAt: null });
  });

  it('with nobody else on shift the item waits with its owner (no move, no bell)', async () => {
    await signIn(owner);
    const person = await makeSeeker(owner);
    await deliver(person.phone, 'Anyone there?');
    await sweeps(14);
    const conv = await conversation(person.phone);
    expect(conv.assignedStaffId).toBe(owner.id);
    expect(conv.escalatedAt).toBeNull();
    expect(await prisma.notification.count({ where: { kind: 'whatsapp_escalated', subjectId: conv.id } })).toBe(0);
  });

  it('a partner lead untouched for 2 working hours moves too, with its own bell', async () => {
    await signIn(other);
    const partner = await makePartner(owner);
    const lead = await makeLead(partner.id);
    await inbox.sweep(clock.now());
    await sweeps(12);
    const moved = await prisma.referralLead.findUniqueOrThrow({ where: { id: lead.id } });
    expect(moved).toMatchObject({ assignedStaffId: other.id, assignmentReason: 'escalated', escalatedFromStaffId: owner.id });
    expect(await prisma.notification.count({ where: { recipientStaffId: tl.id, kind: 'referral_lead_escalated', subjectId: lead.id } })).toBe(1);
  });

  it('the Team Lead sees what waits for each agent, an absent agent\'s too, and reassigns it; a reassigned item stays where he put it', async () => {
    await signIn(other);
    const person = await makeSeeker(owner);
    await deliver(person.phone, 'Waiting for my owner');
    const partner = await makePartner(owner);
    const lead = await makeLead(partner.id);
    await inbox.sweep(clock.now());
    const conv = await conversation(person.phone);

    const view = await api().get('/whatsapp/overview').set('Authorization', bearer(tl)).expect(200);
    const mine = view.body.agents.find((a: { code: string }) => a.code === owner.code);
    expect(mine).toMatchObject({ onShift: false, onLeave: false, waiting: 1, leadsWaiting: 1 });
    expect(mine.waitingItems.map((i: { kind: string; id: string }) => [i.kind, i.id]).sort()).toEqual([['conversation', conv.id], ['referral_lead', lead.id]].sort());
    // The Manager and the CEO see them too.
    const mgView = await api().get('/whatsapp/overview').set('Authorization', bearer(manager)).expect(200);
    expect(mgView.body.agents.find((a: { code: string }) => a.code === owner.code)?.waitingItems).toHaveLength(2);
    const ceoView = await api().get('/whatsapp/overview').set('Authorization', bearer(ceo)).expect(200);
    expect(ceoView.body.agents.find((a: { code: string }) => a.code === owner.code)?.waitingItems).toHaveLength(2);
    const list = await api().get('/whatsapp/conversations').set('Authorization', bearer(tl)).expect(200);
    expect(list.body.rows.find((r: { id: string }) => r.id === conv.id)).toMatchObject({ assignmentReason: 'own_agent', assignedTo: { code: owner.code } });

    // Reassign (existing endpoints).
    await api().post(`/whatsapp/conversations/${conv.id}/assign`).set('Authorization', bearer(tl)).send({ staffId: third.id }).expect(200);
    await api().post(`/referral-leads/${lead.id}/assign`).set('Authorization', bearer(tl)).send({ staffId: third.id }).expect(200);
    await sweeps(2);
    expect(await conversation(person.phone)).toMatchObject({ assignedStaffId: third.id, assignmentReason: 'manual' });
    expect(await prisma.referralLead.findUniqueOrThrow({ where: { id: lead.id } })).toMatchObject({ assignedStaffId: third.id, assignmentReason: 'manual' });
    // A call agent cannot open the Team Lead view.
    await api().get('/whatsapp/overview').set('Authorization', bearer(owner)).expect(403);
  });

  it('the call agent\'s Home list: what was given to him before he signed in is "waiting for you", the rest "waiting"', async () => {
    const person = await makeSeeker(owner);
    const earlier = newPhone();
    await prisma.whatsAppConversation.create({
      data: {
        phone: earlier, status: 'open', subjectType: 'job_seeker', subjectId: person.id, assignedStaffId: owner.id, assignmentReason: 'own_agent',
        assignedAt: new Date(DAY_11.getTime() - 3 * 60 * MIN), waitingSince: new Date(DAY_11.getTime() - 3 * 60 * MIN), openedAt: new Date(DAY_11.getTime() - 3 * 60 * MIN),
      },
    });
    const partner = await makePartner(owner);
    const lead = await makeLead(partner.id, { assignedStaffId: owner.id });
    await prisma.referralLead.update({ where: { id: lead.id }, data: { assignedAt: new Date(DAY_11.getTime() + 10 * MIN) } });
    await signIn(owner); // signs in at 11:00
    const waiting = await loadAgentWaiting(prisma, owner.id, new Date(DAY_11.getTime() + 20 * MIN));
    expect(waiting.waitingForYou.map((r) => r.kind)).toEqual(['conversation']);
    expect(waiting.waitingForYou[0]).toMatchObject({ name: person.name, assignmentReason: 'own_agent' });
    expect(waiting.waiting.map((r) => [r.kind, r.id])).toEqual([['referral_lead', lead.id]]);
    // Numbers never reach the screen.
    expect(JSON.stringify(waiting)).not.toContain(earlier.slice(3));
    // The agent's Home carries the same additive field.
    const home = await api().get('/call-work/home').set('Authorization', bearer(owner));
    expect(home.status).toBe(200);
    expect(home.body.whatsapp).toEqual({ waiting: expect.any(Array), waitingForYou: expect.any(Array) });
  });
});
