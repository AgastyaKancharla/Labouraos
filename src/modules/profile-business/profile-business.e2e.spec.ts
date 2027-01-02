import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';

jest.setTimeout(180000);

/** Owner, 28 Dec 2026: the one-page business profile: links and buttons, vacancy steps, money visibility and scope. */
describe('PBP business', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const ts = Date.now();
  const tail = String(ts).slice(-6);
  const people: Record<string, { id: string; token: string }> = {};
  const ids: Record<string, string> = {};

  async function mk(key: string, role: string, boss: { reportsToId?: string; teamLeadId?: string } = {}) {
    const staff = await prisma.staff.create({
      data: {
        code: `PBP-${key}-${ts}`, name: `PBP ${key}`, email: `PBP_${key}_${ts}@laboura.local`, role, passwordHash: 'hash', status: 'active',
        reportsToId: boss.reportsToId ?? null, teamLeadId: boss.teamLeadId ?? null, city: 'Bengaluru',
      },
    });
    const session = await prisma.staffSession.create({
      data: { staffId: staff.id, expiresAt: new Date(Date.now() + 15 * 60 * 1000), absoluteExpiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000), lastActivityAt: new Date() },
    });
    const payload: JwtPayload = { sub: staff.id, role, email: staff.email, code: staff.code, teamLeadId: staff.teamLeadId, sid: session.id };
    people[key] = { id: staff.id, token: jwt.sign(payload, { expiresIn: '15m' }) };
    return staff;
  }
  const get = (who: string, path: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${people[who].token}`);
  const phone = (n: number) => `+916${tail}${String(n).padStart(3, '0')}`.slice(0, 13);

  async function business(key: string, n: number, owner: string, o: { name?: string; signed?: boolean; plan?: string; paid?: boolean; asked?: boolean } = {}) {
    const paidAt = o.paid ? new Date(Date.now() - 2 * 86_400_000) : null;
    const row = await prisma.business.create({
      data: {
        code: `BZ-PBP-${tail}-${key}`, name: o.name ?? `PBP Shop ${key} ${tail}`, phone: phone(n), ownerName: 'Owner', accountAgentId: owner,
        verificationStatus: 'verified', businessType: 'restaurant', firstHireRequired: true, firstHirePlan: o.plan ?? 'starter', firstHirePaidAt: paidAt,
      },
    });
    if (o.signed) {
      await prisma.businessAgreement.create({
        data: {
          businessId: row.id, version: '1.3', termsHash: 'h', noBypassMonths: 12, noBypassPenaltyPercent: 50, feePercent: 15, gstPercent: 0,
          signedName: 'Owner', signedPhone: phone(n), signedAt: new Date(Date.now() - 3 * 86_400_000), documentStoragePath: 'x',
        },
      });
    }
    if (o.paid || o.asked) {
      await pay(`${key}F`, { type: 'first_hire_fee', businessId: row.id, amount: o.paid ? 49900 : 0, expectedAmountPaise: 49900, status: o.paid ? 'succeeded' : 'pending', confirmedAt: paidAt });
    }
    return row.id;
  }
  async function pay(key: string, data: { type: string; amount: number; status: string; businessId: string; placementId?: string; expectedAmountPaise?: number; confirmedAt?: Date | null }) {
    const row = await prisma.payment.create({
      data: {
        code: `PY-PBP-${tail}-${key}`, type: data.type, amount: data.amount, status: data.status, subjectType: 'business', subjectId: data.businessId,
        businessId: data.businessId, placementId: data.placementId ?? null, expectedAmountPaise: data.expectedAmountPaise ?? null, confirmedAt: data.confirmedAt ?? null,
      },
    });
    return row.id;
  }
  async function vacancy(key: string, businessId: string, trade: string, status: string, headcount: number) {
    const row = await prisma.vacancy.create({
      data: { code: `VC-PBP-${tail}-${key}`, businessId, tradeSkill: trade, status, headcount, salaryMinPaise: 1500000, salaryMaxPaise: 1800000 },
    });
    return row.id;
  }
  /** Every key ending "Paise" but the job salary ones a Manager is shown. */
  const paiseKeys = (value: unknown, out: string[] = []): string[] => {
    if (Array.isArray(value)) value.forEach((v) => paiseKeys(v, out));
    else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) {
        if (k.endsWith('Paise') && !k.startsWith('salary')) out.push(k);
        paiseKeys(v, out);
      }
    }
    return out;
  };

  async function boot() {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    await mk('ceo', 'ceo');
    const mgr = await mk('mgr', 'manager');
    const leadA = await mk('leadA', 'team_lead', { reportsToId: mgr.id });
    const leadB = await mk('leadB', 'team_lead');
    await mk('agentA', 'call_agent', { teamLeadId: leadA.id, reportsToId: leadA.id });
    await mk('agentB', 'call_agent', { teamLeadId: leadB.id, reportsToId: leadB.id });
    await mk('hr', 'hr');
    await mk('finance', 'finance');
    await mk('field', 'field_agent');
  }

  const WORK = `Zpbp${tail}`;
  const path = (id: string) => `/profiles/businesses/${id}`;
  type Link = { kind: string; state: string; button: string; canSend: boolean; amountPaise?: number; late: boolean; placementId: string | null };
  const linkOf = (body: { links: Link[] }, kind: string) => body.links.find((l) => l.kind === kind)!;

  beforeAll(async () => {
    await boot();
    ids.ours = await business('1', 1, people.agentA.id, { signed: true, paid: true });
    ids.vacancy = await vacancy('1', ids.ours, WORK, 'open', 2);
    ids.fresh = await business('2', 2, people.agentA.id);
    await vacancy('2', ids.fresh, WORK, 'awaiting_confirmation', 1);
    ids.asked = await business('3', 3, people.agentA.id, { signed: true, asked: true });
    ids.theirs = await business('4', 4, people.agentB.id);
    const seeker = await prisma.jobSeeker.create({
      data: {
        code: `JS-PBP-${tail}`, name: `PBP Seeker ${tail}`, phone: phone(50), status: 'active', city: 'Bengaluru', phoneVerified: true, paymentReceivedAt: new Date(),
        minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', trades: { create: [{ trade: WORK }] },
      },
    });
    ids.seeker = seeker.id;
    const placement = await prisma.placement.create({
      data: {
        code: `PL-PBP-${tail}`, vacancyId: ids.vacancy, jobSeekerId: seeker.id, businessId: ids.ours, placementFee: 270000, gstAmount: 0,
        status: 'awaiting_payment', paymentDueAt: new Date(Date.now() - 3600_000),
      },
    });
    ids.placement = placement.id;
    await pay('S', { type: 'placement_fee', businessId: ids.ours, placementId: placement.id, amount: 0, expectedAmountPaise: 270000, status: 'pending' });
  });

  it('shows the header, the seven steps of each vacancy and what to do next', async () => {
    const res = await get('ceo', path(ids.ours));
    expect(res.status).toBe(200);
    expect(res.body.header).toMatchObject({ id: ids.ours, verified: true, ready: true, suspended: false });
    expect(res.body.vacancies).toHaveLength(1);
    const [v] = res.body.vacancies;
    expect(v.steps.map((s: { key: string }) => s.key)).toEqual(['confirmed', 'fits', 'offered', 'interview', 'selected', 'fee_paid', 'joined']);
    expect(v.steps.map((s: { state: string }) => s.state)).toEqual(['done', 'done', 'none', 'none', 'done', 'waiting', 'none']);
    expect(v.jobSeekers).toEqual({ total: 1, paid: 1 });
    expect(v.placements[0]).toMatchObject({ id: ids.placement, paid: false });
    expect(res.body.promise15).toMatchObject({ state: 'selected', blocker: 'nothing' });
    expect(res.body.payments.find((p: { type: string }) => p.type === 'first_hire_fee').amountPaise).toBe(49900);
    // The code works as well as the id.
    expect((await get('ceo', path(res.body.header.code))).body.header.id).toBe(ids.ours);
  });

  it('no vacancy saved: what the business told Inyora on WhatsApp is shown to add it', async () => {
    const chat = await prisma.whatsAppConversation.create({
      data: { phone: `+91700${ts % 10_000_000}`, subjectType: 'business', subjectId: ids.asked, salesBotChat: { create: { side: 'business', details: { work: 'Machine operator', headcount: 15, salaryRupees: 18000 } } } },
    });
    try {
      expect((await get('ceo', path(ids.asked))).body.plan).toMatchObject({ vacancies: 0, askedOnChat: { work: 'Machine operator', people: 15, salaryPaise: 1800000, salaryPeriod: null } });
      expect((await get('ceo', path(ids.ours))).body.plan.askedOnChat).toBeNull();
    } finally {
      await prisma.whatsAppConversation.delete({ where: { id: chat.id } });
    }
  });

  it('gives each link its state and at most one button', async () => {
    const fresh = (await get('agentA', path(ids.fresh))).body;
    expect(linkOf(fresh, 'agreement')).toMatchObject({ state: 'not_sent' });
    expect(['send', 'none']).toContain(linkOf(fresh, 'agreement').button);
    expect(linkOf(fresh, 'first_fee')).toMatchObject({ state: 'not_sent', button: 'none' });
    expect(fresh.doNow.map((d: { code: string }) => d.code)).toContain('resend_agreement');
    const asked = (await get('agentA', path(ids.asked))).body;
    expect(linkOf(asked, 'agreement')).toMatchObject({ state: 'done', button: 'none' });
    expect(linkOf(asked, 'first_fee')).toMatchObject({ state: 'waiting', button: 'resend', amountPaise: 49900 });
    const ours = (await get('agentA', path(ids.ours))).body;
    expect(linkOf(ours, 'first_fee')).toMatchObject({ state: 'done', button: 'none' });
    expect(linkOf(ours, 'selection')).toMatchObject({ state: 'not_sent', button: 'send', canSend: true, late: true, placementId: ids.placement, amountPaise: 270000 });
  });

  it('money: totals and payment amounts for the CEO only; a Manager gets no amount and no percentage', async () => {
    const agent = (await get('agentA', path(ids.ours))).body;
    expect(agent.showsMoney).toBe(false);
    expect(agent.payments.every((p: { amountPaise?: number }) => p.amountPaise === undefined)).toBe(true);
    const mgr = await get('mgr', path(ids.ours));
    expect(mgr.status).toBe(200);
    expect(paiseKeys(mgr.body)).toEqual([]);
    expect(JSON.stringify(mgr.body)).not.toContain('₹');
    expect(JSON.stringify(mgr.body)).not.toMatch(/feePercent|gstPercent|noBypassPercent/);
    expect(agent.plan.feePercent).toBeGreaterThan(0);
  });

  it('scope', async () => {
    // scope: a Team Lead cannot open another team business profile
    expect((await get('leadA', path(ids.theirs))).status).toBe(404);
    expect((await get('mgr', path(ids.theirs))).status).toBe(404);
    expect((await get('leadA', path(ids.ours))).status).toBe(200);
    expect((await get('agentB', path(ids.ours))).status).toBe(200);
    expect((await get('ceo', path('BZ-NOPE'))).status).toBe(404);
    for (const who of ['hr', 'finance', 'field']) expect((await get(who, path(ids.ours))).status).toBe(403);
  });

  afterAll(async () => {
    await app.close();
  });
});
