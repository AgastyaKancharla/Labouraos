import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { randomUUID } from 'crypto';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { JOB_SEEKER_REQUIRED_CONSENT_PURPOSES } from '../consent/consent.constants';
import { CeoScoreboardClock } from './ceo-scoreboard.clock';

/**
 * Section 1 of the CEO Home (owner, locked 27 Dec 2026) against a real database, on days no other test uses: the Job seekers
 * and Businesses lines add up to registered, and every number equals the length of the list it opens.
 */
const DAY = '2031-08-12';
const at = (hhmm: string) => new Date(`${DAY}T${hhmm}:00+05:30`);

describe('CEO Home section 1: job seekers, businesses, calls', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const clock = { now: () => new Date('2031-08-13T12:00:00+05:30') };
  const tag = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const stem = String(Math.floor(1000 + Math.random() * 8999));
  let n = 0;
  const phone = () => `+9188${stem}${String(1000 + (n += 1))}`;
  const staffIds: string[] = [];
  const tokens: Record<string, string> = {};
  const seekerIds: string[] = [];
  const businessIds: string[] = [];
  const paymentIds: string[] = [];
  const callIds: string[] = [];
  const taskIds: string[] = [];

  async function staff(key: string, role: string) {
    const row = await prisma.staff.create({ data: { code: `S1-${key}-${tag}`, name: `S1 ${key}`, email: `s1_${key.toLowerCase()}_${tag.toLowerCase()}@laboura.local`, passwordHash: 'x', role, status: 'active' } });
    staffIds.push(row.id);
    tokens[key] = jwt.sign({ sub: row.id, role: row.role, code: row.code, email: row.email });
    return row;
  }
  const get = (path: string, key = 'CEO') => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${tokens[key]}`);

  async function seeker(status: string, opts: { consent?: boolean; paid?: boolean; parts?: Array<['activation' | 'activation_balance', number, string]> } = {}) {
    const s = await prisma.jobSeeker.create({
      data: { code: `JS-S1-${tag}-${seekerIds.length}`, name: 'Seeker', phone: phone(), status, phoneVerified: true, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', createdAt: at('10:00'), paymentReceivedAt: opts.paid ? at('11:00') : null },
    });
    seekerIds.push(s.id);
    for (const [type, amount, state] of opts.parts ?? []) {
      const pay = await prisma.payment.create({ data: { code: `PY-S1J-${tag}-${paymentIds.length}`, amount, status: state, type, subjectType: 'job_seeker', subjectId: s.id, jobSeekerId: s.id, confirmedAt: state === 'succeeded' ? at('11:00') : null } as never });
      paymentIds.push(pay.id);
    }
    if (opts.consent) {
      for (const purpose of JOB_SEEKER_REQUIRED_CONSENT_PURPOSES) {
        await prisma.consent.create({ data: { subjectType: 'job_seeker', subjectId: s.id, purpose, noticeVersion: 'v1', language: 'en', method: 'sms_link', granted: true } });
      }
    }
  }

  async function business(opts: { paid?: boolean; vacancy?: 'confirmed' | 'unconfirmed'; signed?: boolean } = {}) {
    const i = businessIds.length;
    const b = await prisma.business.create({ data: { code: `BZ-S1-${tag}-${i}`, name: `S1 Shop ${i}`, phone: phone(), ownerName: 'Owner', createdAt: at('10:00') } });
    businessIds.push(b.id);
    if (opts.vacancy) {
      await prisma.vacancy.create({ data: { code: `VC-S1-${tag}-${i}`, businessId: b.id, tradeSkill: 'Cook', headcount: 3, status: opts.vacancy === 'confirmed' ? 'open' : 'draft', confirmedAt: opts.vacancy === 'confirmed' ? at('10:30') : null } });
    }
    if (opts.paid) {
      const pay = await prisma.payment.create({ data: { code: `PY-S1-${tag}-${i}`, amount: 49900, status: 'succeeded', type: 'first_hire_fee', subjectType: 'business', subjectId: b.id, businessId: b.id, confirmedAt: at('12:00') } as never });
      paymentIds.push(pay.id);
    }
    if (opts.signed) {
      await prisma.businessAgreement.create({ data: { businessId: b.id, version: 'v1', termsHash: 'x', noBypassMonths: 12, noBypassPenaltyPercent: 100, feePercent: 50, gstPercent: 18, signedName: 'Owner', signedPhone: b.phone, signedAt: at('12:30'), documentStoragePath: 'x' } });
    }
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(CeoScoreboardClock).useValue(clock).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    await staff('CEO', 'ceo');
    await staff('MGR', 'manager');
    const agent = await staff('CA', 'call_agent');

    // Rs 99 and the Rs 400 confirmed; a second person Rs 499 at once, whose open Rs 400 request is not money.
    await seeker('active', { consent: true, paid: true, parts: [['activation', 9900, 'succeeded'], ['activation_balance', 40000, 'succeeded']] });
    await seeker('active', { consent: true, paid: true, parts: [['activation', 49900, 'succeeded'], ['activation_balance', 40000, 'pending']] });
    await seeker('lead');
    await seeker('lead');
    await seeker('consented', { consent: true });
    await seeker('banned');

    await business({ paid: true, signed: true });
    await business({ vacancy: 'confirmed' });
    await business({ vacancy: 'unconfirmed', signed: true });
    await business();

    // Two calls we made (one picked up), one call to us picked up, two missed rings from one number.
    for (const [direction, answered] of [['outbound', true], ['outbound', false], ['inbound', true]] as const) {
      const c = await prisma.callRecord.create({
        data: { code: `CR-S1-${tag}-${callIds.length}`, provider: 'mock_telephony', providerCallId: `s1_${tag}_${callIds.length}`, direction, providerStatus: 'completed', answered, staffId: agent.id, createdAt: at('13:00') },
      });
      callIds.push(c.id);
    }
    const missed = phone();
    for (let i = 0; i < 2; i += 1) {
      const t = await prisma.callbackTask.create({ data: { callId: `s1_${tag}_m${i}`, phone: missed, createdAt: at('14:00') } });
      taskIds.push(t.id);
    }
  }, 120000);

  afterAll(async () => {
    await prisma.payment.deleteMany({ where: { id: { in: paymentIds } } });
    await prisma.businessAgreement.deleteMany({ where: { businessId: { in: businessIds } } });
    await prisma.vacancy.deleteMany({ where: { businessId: { in: businessIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.consent.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.callbackTask.deleteMany({ where: { id: { in: taskIds } } });
    await prisma.callRecord.deleteMany({ where: { id: { in: callIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  const board = async () => (await get(`/ceo/scoreboard?from=${DAY}&to=${DAY}`).expect(200)).body;
  const count = async (query: string) => {
    const body = (await get(`/ceo/scoreboard/contacts?from=${DAY}&to=${DAY}&${query}`).expect(200)).body;
    expect(body.scope).toBe('records');
    expect(body.count).toBe(body.people.length);
    return body.count as number;
  };

  it('job seekers add up to registered and each number equals its list', async () => {
    const js = (await board()).section1.jobSeekers;
    expect(js).toEqual({ registered: 6, paid: 2, paid99: 1, paid400: 1, paid499: 1, consentNotDone: 2, paymentNotPaid: 1, banned: 1 });
    for (const [line, value] of [['paid_99', js.paid99], ['paid_400', js.paid400], ['paid_499', js.paid499]] as const) expect(await count(`box=job_seekers&line=${line}`)).toBe(value);
    expect(await count('box=job_seekers')).toBe(js.registered);
    expect(await count('box=job_seekers&line=paid')).toBe(js.paid);
    expect(await count('box=job_seekers&line=consent')).toBe(js.consentNotDone);
    expect(await count('box=job_seekers&line=payment')).toBe(js.paymentNotPaid);
    expect(await count('box=job_seekers&line=banned')).toBe(js.banned);
  });

  it('businesses add up to registered and each number equals its list', async () => {
    const bz = (await board()).section1.businesses;
    expect(bz).toMatchObject({ registered: 4, paid: 1, notPaid: 3, confirmed: 1, notConfirmed: 1, noVacancy: 2, workerJoined: 0, agreementSigned: 2 });
    expect(bz.paid + bz.notPaid).toBe(bz.registered);
    expect(bz.confirmed + bz.notConfirmed + bz.noVacancy).toBe(bz.registered);
    expect(await count('box=businesses')).toBe(bz.registered);
    for (const [line, value] of [['paid', bz.paid], ['not_paid', bz.notPaid], ['confirmed', bz.confirmed], ['not_confirmed', bz.notConfirmed], ['no_vacancy', bz.noVacancy], ['worker_joined', bz.workerJoined], ['signed', bz.agreementSigned]] as const) {
      expect(await count(`box=businesses&line=${line}`)).toBe(value);
    }
    expect(await count('box=open_vacancies')).toBe(bz.openVacancies);
  });

  it('calls we made and the times people rang equal their lists', async () => {
    expect(await count('box=calls_made')).toBe(2);
    expect(await count('box=calls_made&line=picked_up')).toBe(1);
    expect(await count('box=calls_made&line=not_picked_up')).toBe(1);
    expect(await count('box=rings')).toBe(3);
  });

  it('refuses an unknown list or line, and anyone but the CEO', async () => {
    await get('/ceo/scoreboard/contacts?box=everything').expect(400);
    await get('/ceo/scoreboard/contacts?box=job_seekers&line=worker_joined').expect(400);
    await get('/ceo/scoreboard/contacts?box=job_seekers', 'MGR').expect(403);
  });
});
