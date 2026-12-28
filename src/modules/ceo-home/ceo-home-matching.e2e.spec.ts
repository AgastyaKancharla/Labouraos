import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { randomUUID } from 'crypto';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ConsentClock } from '../consent/consent-clock';

// Sections 4 and 5 of the CEO Home. Other test files share the database, so rows are read by this file's own ids.
const NOW = new Date('2031-07-15T12:00:00+05:30');
const at = (day: string) => new Date(`${day}T10:00:00+05:30`);

describe('CEO Home sections 4 and 5 (owner, 28 Dec 2026)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const tag = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const trade = `HM Trade ${tag}`;
  const tokens: Record<string, string> = {};
  const staffIds: string[] = [];
  let businessId = '';
  let vacancyId = '';
  let seekerId = '';

  const get = (path: string, role: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${tokens[role]}`);

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(ConsentClock).useValue({ now: () => NOW }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    const jwt = app.get(JwtService);
    for (const role of ['ceo', 'manager', 'team_lead', 'call_agent', 'field_agent', 'finance', 'hr']) {
      const s = await prisma.staff.create({
        data: { code: `HM-${role}-${tag}`, name: `HM ${role}`, email: `hm_${role}_${tag.toLowerCase()}@laboura.local`, passwordHash: 'x', role, status: 'active' },
      });
      staffIds.push(s.id);
      tokens[role] = jwt.sign({ sub: s.id, role: s.role, code: s.code, email: s.email });
    }
    const phone = (n: number) => `+9191${String(Math.floor(100000 + Math.random() * 899999))}${String(10 + n)}`;
    const business = await prisma.business.create({
      data: { code: `BZ-HM-${tag}`, name: `HM Shop ${tag}`, phone: phone(1), ownerName: 'Owner', firstHirePaidAt: at('2031-07-10') },
    });
    businessId = business.id;
    await prisma.payment.create({
      data: { code: `PY-HM-B-${tag}`, type: 'first_hire_fee', status: 'succeeded', amount: 49900, subjectType: 'business', subjectId: businessId, businessId, method: 'upi_direct', paidAt: at('2031-07-10') },
    });
    const vacancy = await prisma.vacancy.create({ data: { code: `VC-HM-${tag}`, businessId, tradeSkill: trade, headcount: 3, status: 'open', createdAt: at('2031-07-09') } });
    vacancyId = vacancy.id;
    const seeker = await prisma.jobSeeker.create({
      data: {
        code: `JS-HM-${tag}`, name: 'HM Seeker', phone: phone(2), status: 'active', phoneVerified: true, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00',
        paymentReceivedAt: at('2031-07-08'), guaranteeStartsAt: at('2031-07-08'), trades: { create: [{ trade, isPrimary: true }] },
      },
    });
    seekerId = seeker.id;
    await prisma.payment.create({
      data: { code: `PY-HM-S-${tag}`, type: 'activation', status: 'succeeded', amount: 9900, subjectType: 'job_seeker', subjectId: seekerId, jobSeekerId: seekerId, paidAt: at('2031-07-08') },
    });
  });

  afterAll(async () => {
    await prisma.payment.deleteMany({ where: { code: { in: [`PY-HM-B-${tag}`, `PY-HM-S-${tag}`] } } });
    await prisma.vacancy.deleteMany({ where: { id: vacancyId } });
    await prisma.jobSeekerTrade.deleteMany({ where: { jobSeekerId: seekerId } });
    await prisma.jobSeeker.deleteMany({ where: { id: seekerId } });
    await prisma.business.deleteMany({ where: { id: businessId } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('only the CEO is let in', async () => {
    for (const path of ['/ceo/home/vacancies', '/ceo/home/interviews']) {
      for (const role of ['manager', 'team_lead', 'call_agent', 'field_agent', 'finance', 'hr']) await get(path, role).expect(403);
    }
  });

  it('section 4: the business, its stuck vacancy, the one person paid for and the 15-day clock', async () => {
    const { body } = await get('/ceo/home/vacancies', 'ceo').expect(200);
    const b = body.businesses.find((x: { id: string }) => x.id === businessId);
    expect(b).toMatchObject({ group: 'paid', signed: false, canSend: 'stuck', stuckReason: 'agreement_not_signed', people: 3 });
    expect(b.firstHire).toMatchObject({ state: 'paid', amountPaise: 49900, clock: { endsOn: '2031-07-25', daysLeft: 10, goesBack: true } });
    expect(b.vacancies[0]).toMatchObject({ id: vacancyId, paid: 1, notPaid: 2, openDays: 6, pool: { sameWork: 1, paid: 1 }, next: { kind: 'sign' } });
    expect(body.tiles.ready.count + body.tiles.stuck.count).toBe(body.tiles.vacancies.count);
    expect(body.footer.ready + body.footer.stuck + body.footer.noVacancy).toBe(body.businesses.length);
  });

  it('section 5: the paid seeker is waiting, with our vacancy of their work', async () => {
    const { body } = await get('/ceo/home/interviews?from=2031-07-15&to=2031-07-15', 'ceo').expect(200);
    expect(body).toMatchObject({ from: '2031-07-15', to: '2031-07-15' });
    const s = body.seekers.find((x: { id: string }) => x.id === seekerId);
    expect(s).toMatchObject({ day: 7, daysLeft: 23, endsOn: '2031-08-07', interviews: 0, next: 'sign', vacancies: { count: 1 } });
    expect(body.seekers).toHaveLength(body.footer.count);
    expect(body.waiting.count).toBe(body.waiting.seekers.count + body.waiting.businesses.count);
  });

  it('section 5 refuses a range that runs backwards', async () => {
    await get('/ceo/home/interviews?from=2031-07-15&to=2031-07-01', 'ceo').expect(400);
  });
});
