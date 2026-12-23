import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { PayGateService } from '../pay-gates/pay-gate.service';
import { SEEKER_UNPAID_REASON } from '../../common/money/pay-gates';

/**
 * Pay gates in Matches (owner, 22 Dec 2026, switch pay_before_interview): an unpaid job seeker is still SHOWN, marked Unpaid with
 * the reason, and is not bookable; the Rs 99 makes him bookable. Staff see paid / unpaid words, never an amount. Switch off: as before.
 */
describe('Matches with the pay gates', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let switches: RuntimeSwitchService;
  let gates: PayGateService;
  const stamp = String(Date.now()).slice(-8);
  const trade = `Paygate trade ${stamp}`;
  const staffIds: string[] = [];
  const seekerIds: string[] = [];
  const businessIds: string[] = [];
  const ids: Record<string, string> = {};
  let n = 0;
  const phone = () => `+9178${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;
  let agent: { id: string; role: string; code: string };
  let ceo: { id: string; role: string; code: string };
  const bearer = (s: { id: string; role: string; code: string }) => `Bearer ${jwt.sign({ sub: s.id, role: s.role, code: s.code, email: null })}`;
  const api = () => request(app.getHttpServer());

  async function staff(role: string) {
    const s = await prisma.staff.create({
      data: { code: `PG-${role.slice(0, 3).toUpperCase()}-${stamp}`, name: `PG ${role}`, email: `pg-${role}-${stamp}@laboura.local`, passwordHash: await bcrypt.hash('Pg-Password-1', 4), role, status: 'active' },
    });
    staffIds.push(s.id);
    return { id: s.id, role: s.role, code: s.code };
  }

  async function seeker(key: string, extra: { payment?: { type: string; amount: number }[]; paymentReceivedAt?: boolean } = {}) {
    const s = await prisma.jobSeeker.create({
      data: {
        code: `JS-PG${stamp}${seekerIds.length}`, name: `${key} Seeker`, phone: phone(), status: 'active', city: 'Bengaluru', phoneVerified: true,
        minSalary: 1500000, maxSalary: 2000000, salaryPeriod: 'monthly', preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00',
        registeredByStaffId: agent.id, pincode: '560078', locality: 'JP Nagar', shiftPreference: 'any', dateOfBirth: new Date('1995-03-01'),
        ...(extra.paymentReceivedAt ? { paymentReceivedAt: new Date(), guaranteeStartsAt: new Date() } : {}),
        trades: { create: [{ trade, yearsExperience: 3, isPrimary: true }] },
      },
    });
    seekerIds.push(s.id);
    ids[key] = s.id;
    await prisma.identityVerification.create({ data: { jobSeekerId: s.id, method: 'aadhaar_qr', vendor: 'uidai_secure_qr', status: 'verified', nameMatches: true, isAdult: true, verifiedAt: new Date() } });
    let at = Date.now() - 3_600_000;
    for (const p of extra.payment ?? []) {
      at += 60_000;
      await prisma.payment.create({
        data: { code: `PAY-PG${stamp}-${seekerIds.length}-${at}`, type: p.type, status: 'succeeded', amount: p.amount, jobSeekerId: s.id, subjectType: 'job_seeker', subjectId: s.id, city: 'Bengaluru', createdAt: new Date(at) },
      });
    }
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    switches = app.get(RuntimeSwitchService);
    gates = app.get(PayGateService);
    agent = await staff('call_agent');
    ceo = await staff('ceo');
    await seeker('unpaid');
    await seeker('first', { payment: [{ type: 'activation', amount: 9900 }] });
    await seeker('full', { payment: [{ type: 'activation', amount: 9900 }, { type: 'activation_balance', amount: 40000 }] });
    await seeker('whole', { payment: [{ type: 'activation', amount: 49900 }] });
    await seeker('legacy', { paymentReceivedAt: true });
    const b = await prisma.business.create({
      data: { code: `BZ-PG${stamp}`, name: 'PG Shop', phone: phone(), ownerName: 'Owner', accountAgentId: agent.id, verificationStatus: 'verified', pincode: '560078', locality: 'JP Nagar' },
    });
    businessIds.push(b.id);
    const v = await prisma.vacancy.create({
      data: { code: `VC-PG${stamp}`, businessId: b.id, tradeSkill: trade, status: 'open', capturedByStaffId: agent.id, salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly' },
    });
    ids.vac = v.id;
  }, 120000);

  afterAll(async () => {
    await prisma.runtimeSwitch.deleteMany({ where: { key: 'pay_before_interview' } });
    await prisma.vacancy.deleteMany({ where: { businessId: { in: businessIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.payment.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.identityVerification.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.jobSeekerTrade.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  const setSwitch = (value: 'on' | 'off') => switches.set({ id: ceo.id, role: 'ceo' }, 'pay_before_interview', value, 'testing the pay gates');
  const peopleFor = async () =>
    Object.fromEntries(((await api().get(`/matches/vacancies/${ids.vac}/job-seekers`).set('Authorization', bearer(agent)).expect(200)).body.people as Array<{ id: string }>).map((p) => [p.id, p])) as unknown as Record<string, { bookable: boolean; paid: boolean; payGate: { on: boolean; state: string; reason: string | null } | null }>;

  it('switch OFF: nothing changes: every ready person is bookable and there is no pay gate on the cards', async () => {
    const people = await peopleFor();
    for (const key of ['unpaid', 'first', 'full', 'whole', 'legacy']) expect(people[ids[key]!]).toMatchObject({ bookable: true, payGate: null });
    const options = await api().get(`/matches/book-options/${ids.vac}/${ids.unpaid}`).set('Authorization', bearer(agent)).expect(200);
    expect(options.body.payGate).toMatchObject({ on: false, reason: null });
    await expect(gates.assertBookable([ids.unpaid!])).resolves.toBeUndefined();
  });

  it('switch ON: the unpaid person is still listed, marked unpaid with the reason, and is not bookable; everyone who paid the Rs 99 or more is', async () => {
    await setSwitch('on');
    const people = await peopleFor();
    expect(people[ids.unpaid!]).toMatchObject({ bookable: false, payGate: { on: true, state: 'unpaid', reason: SEEKER_UNPAID_REASON } });
    expect(people[ids.first!]).toMatchObject({ bookable: true, payGate: { on: true, state: 'first', reason: null } });
    expect(people[ids.full!]).toMatchObject({ bookable: true, payGate: { state: 'full', reason: null } });
    expect(people[ids.whole!]).toMatchObject({ bookable: true, payGate: { state: 'full' } });
    expect(people[ids.legacy!]).toMatchObject({ bookable: true, payGate: { state: 'full' } });
    // Words only: no amount, no phone in the answer.
    expect(JSON.stringify(people)).not.toMatch(/"[A-Za-z]*(phone|fee|amount)[A-Za-z]*"\s*:|\+91/i);
  });

  it('switch ON: the other Matches lists agree, and the Book box says why it is refused', async () => {
    const today = (await api().get('/matches/today').query({ trade, perJob: '20' }).set('Authorization', bearer(agent)).expect(200)).body;
    const unpaid = today.rows[0].people.find((p: { id: string }) => p.id === ids.unpaid);
    expect(unpaid).toMatchObject({ bookable: false, payGate: { state: 'unpaid', reason: SEEKER_UNPAID_REASON } });
    const rows = (await api().get('/matches/vacancies').query({ trade }).set('Authorization', bearer(agent)).expect(200)).body.rows;
    expect(rows[0]).toMatchObject({ fitCount: 5, bookableCount: 4 });
    const seekerJobs = (await api().get(`/matches/job-seekers/${ids.unpaid}/vacancies`).set('Authorization', bearer(agent)).expect(200)).body;
    expect(seekerJobs.jobSeeker.payGate).toMatchObject({ state: 'unpaid', reason: SEEKER_UNPAID_REASON });
    expect(seekerJobs.jobs[0]).toMatchObject({ bookable: false });
    const refused = await api().get(`/matches/book-options/${ids.vac}/${ids.unpaid}`).set('Authorization', bearer(agent)).expect(200);
    expect(refused.body.payGate).toMatchObject({ on: true, state: 'unpaid', reason: SEEKER_UNPAID_REASON });
    const allowed = await api().get(`/matches/book-options/${ids.vac}/${ids.first}`).set('Authorization', bearer(agent)).expect(200);
    expect(allowed.body.payGate).toMatchObject({ on: true, state: 'first', reason: null });
  });

  it('switch ON: the server refuses an unpaid person for booking or sending to a business, plainly; repeated calls are harmless', async () => {
    for (let i = 0; i < 3; i += 1) {
      await expect(gates.assertBookable([ids.unpaid!])).rejects.toMatchObject({ response: { code: 'SEEKER_NOT_PAID', message: SEEKER_UNPAID_REASON } });
    }
    await expect(gates.assertBookable([ids.first!, ids.unpaid!])).rejects.toMatchObject({ response: { code: 'SEEKER_NOT_PAID' } });
    await expect(gates.assertBookable([ids.first!, ids.full!, ids.whole!])).resolves.toBeUndefined();
    // Sending him to a business (shown in person, or shared by link) uses the same refusal.
    for (const route of ['introductions/in-person', 'introductions']) {
      const res = await api().post(`/vacancies/${ids.vac}/${route}`).send({ jobSeekerIds: [ids.unpaid] }).set('Authorization', bearer(agent));
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'SEEKER_NOT_PAID', message: SEEKER_UNPAID_REASON });
    }
    expect(await gates.state(ids.unpaid!)).toBe('unpaid');
  });

  it('paying the Rs 99 makes him bookable at once; reading it twice gives the same answer', async () => {
    await prisma.payment.create({
      data: { code: `PAY-PG${stamp}-late`, type: 'activation', status: 'succeeded', amount: 9900, jobSeekerId: ids.unpaid!, subjectType: 'job_seeker', subjectId: ids.unpaid!, city: 'Bengaluru' },
    });
    expect(await gates.state(ids.unpaid!)).toBe('first');
    expect(await gates.state(ids.unpaid!)).toBe('first');
    await expect(gates.assertBookable([ids.unpaid!])).resolves.toBeUndefined();
    expect((await peopleFor())[ids.unpaid!]).toMatchObject({ bookable: true });
  });

  it('switch OFF again: back to exactly the old behaviour', async () => {
    await setSwitch('off');
    await prisma.payment.deleteMany({ where: { jobSeekerId: ids.unpaid! } });
    await expect(gates.assertBookable([ids.unpaid!])).resolves.toBeUndefined();
    expect((await peopleFor())[ids.unpaid!]).toMatchObject({ bookable: true, payGate: null });
  });
});
