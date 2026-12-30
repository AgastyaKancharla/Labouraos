import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AppInstallService, NEW_INSTALLS_PER_ADDRESS_PER_HOUR } from '../customer-account/app-install.service';
import { SEEKER_REQUIRED_CONSENTS } from './signup-facts.service';
import type { AppPerson } from './app-numbers.service';

/** The CEO's page about the Laboura app (owner, 26 Dec 2026): first openings, where each person stopped, who is not in it yet. */
describe('App numbers: openings, where people stop, who is not in the app yet', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let installs: AppInstallService;
  const stamp = String(Date.now()).slice(-8);
  const installIds: string[] = [];
  const accountIds: string[] = [];
  const seekerIds: string[] = [];
  const staffIds: string[] = [];
  let n = 0;
  const mobile = () => `6${stamp.slice(-7)}${String((n += 1)).padStart(2, '0')}`;
  const ctx = (installationId: string, ip = `10.1.${n % 250}.7`) => ({ ip, userAgent: null, installationId });
  const newInstall = () => {
    const id = randomUUID();
    installIds.push(id);
    return id;
  };

  async function staff(role: string) {
    const s = await prisma.staff.create({ data: { code: `AN-${role.slice(0, 3)}-${stamp}`, name: `Numbers ${role}`, email: `an-${role}-${stamp}@laboura.local`, passwordHash: 'x', role, status: 'active' } });
    staffIds.push(s.id);
    return jwt.sign({ sub: s.id, role: s.role, code: s.code, email: null });
  }

  async function seeker(extra: { photo?: boolean; consents?: boolean; id?: { status: string; nameMatches: boolean | null }; banned?: boolean; phone?: string } = {}) {
    const s = await prisma.jobSeeker.create({
      data: {
        code: `JS-AN${stamp}${seekerIds.length}`, name: `Numbers Person ${seekerIds.length}`, phone: `+91${extra.phone ?? mobile()}`, minSalary: 1, maxSalary: 2,
        preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: extra.banned ? 'banned' : 'lead', locality: 'BTM Layout',
        photoStoragePath: extra.photo ? 'x.jpg' : null, trades: { create: { trade: 'Cook', isPrimary: true } },
      },
    });
    seekerIds.push(s.id);
    if (extra.consents) {
      await prisma.consent.createMany({
        data: SEEKER_REQUIRED_CONSENTS.map((purpose) => ({ subjectType: 'job_seeker', subjectId: s.id, purpose, granted: true, noticeVersion: 't', language: 'en', method: 'app', grantedAt: new Date() })),
      });
    }
    if (extra.id) await prisma.identityVerification.create({ data: { jobSeekerId: s.id, method: 'aadhaar_qr', vendor: 'uidai_qr', isAdult: true, ...extra.id } as never });
    return s;
  }

  async function account(seekerId: string | null, linkedVia = 'self_registered') {
    const a = await prisma.customerAccount.create({
      data: { phone: `+91${mobile()}`, createdVia: 'pin', ...(seekerId ? { profiles: { create: { kind: 'job_seeker', jobSeekerId: seekerId, linkedVia } } } : {}) },
    });
    accountIds.push(a.id);
    return a;
  }

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    await app.init();
    prisma = module.get(PrismaService);
    jwt = module.get(JwtService);
    installs = module.get(AppInstallService);
  }, 120_000);

  afterAll(async () => {
    await prisma.appInstall.deleteMany({ where: { installationId: { in: installIds } } });
    await prisma.customerAccount.deleteMany({ where: { id: { in: accountIds } } });
    await prisma.identityVerification.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.consent.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  const row = (installationId: string) => prisma.appInstall.findUnique({ where: { installationId } });

  it('counts a phone once, only ever goes further, and keeps a typed number encrypted until there is an account', async () => {
    const id = newInstall();
    const phone = mobile();
    await installs.record(ctx(id), 'opened');
    expect(await row(id)).toMatchObject({ step: 'opened', phoneEncrypted: null });
    await installs.record(ctx(id), 'code_sent', { phone: `+91${phone}` });
    await installs.record(ctx(id), 'number', { phone });
    const typed = await row(id);
    expect(typed!.step).toBe('code_sent');
    expect(typed!.phoneEncrypted).toBeTruthy();
    expect(typed!.phoneEncrypted).not.toContain(phone);
    const a = await account(null);
    await installs.record(ctx(id), 'signed_in', { accountId: a.id });
    expect(await row(id)).toMatchObject({ step: 'signed_in', phoneEncrypted: null, accountId: a.id });
    await installs.record(ctx(id), 'opened');
    expect(await prisma.appInstall.count({ where: { installationId: id } })).toBe(1);
  });

  it('does not count what is not the app, or a script that makes phones up', async () => {
    await installs.record(ctx('not-a-phone'), 'opened');
    await installs.record({ ip: '1.1.1.1', userAgent: null, installationId: null }, 'opened');
    expect(await row('not-a-phone')).toBeNull();
    const many = Array.from({ length: NEW_INSTALLS_PER_ADDRESS_PER_HOUR + 5 }, newInstall);
    for (const id of many) await installs.record(ctx(id, '203.0.113.77'), 'opened');
    expect(await prisma.appInstall.count({ where: { installationId: { in: many } } })).toBe(NEW_INSTALLS_PER_ADDRESS_PER_HOUR);
  });

  it('GET /config, the first thing the app asks, counts the phone', async () => {
    const id = newInstall();
    await request(app.getHttpServer()).get('/customer-api/v1/config').set('X-Laboura-Installation', id).expect(200);
    for (let i = 0; i < 20 && !(await row(id)); i += 1) await new Promise((r) => setTimeout(r, 50));
    expect(await row(id)).toMatchObject({ step: 'opened' });
  });

  it('shows the CEO where each person stopped, with the whole number', async () => {
    const ceo = await staff('ceo');
    const id = newInstall();
    const phone = mobile();
    await installs.record(ctx(id), 'number', { phone });
    const noDetails = await account(null);
    const places = {
      permission: await seeker(), selfie: await seeker({ consents: true }), id: await seeker({ consents: true, photo: true }),
      id_ours: await seeker({ consents: true, photo: true, id: { status: 'pending', nameMatches: false } }),
      done: await seeker({ consents: true, photo: true, id: { status: 'verified', nameMatches: true } }),
    };
    for (const s of Object.values(places)) await account(s.id, s === places.done ? 'phone_match' : 'self_registered');
    const banned = await seeker({ banned: true });
    await account(banned.id);

    const res = await request(app.getHttpServer()).get('/signup-tracker/app-numbers?days=7').set('Authorization', `Bearer ${ceo}`).expect(200);
    const people = res.body.people as AppPerson[];
    const typed = people.find((p) => p.phone?.replace(' ', '') === phone);
    expect(typed).toMatchObject({ place: 'number', kind: null });
    expect(people.find((p) => p.key === `a-${noDetails.id}`)?.place).toBe('details');
    for (const [place, s] of Object.entries(places)) expect([place, people.find((p) => p.code === s.code)?.place]).toEqual([place, place]);
    expect(people.find((p) => p.code === places.done.code)).toMatchObject({ fromTeam: true, work: 'Cook', area: 'BTM Layout', kind: 'job_seeker' });
    expect(people.find((p) => p.code === banned.code)).toBeUndefined();
    expect(res.body.byDay).toHaveLength(7);
    const today = res.body.byDay[6];
    expect(today.opened).toBeGreaterThanOrEqual(1);
    expect(today.jobSeekers).toBeGreaterThanOrEqual(5);
    expect(res.body.funnel.id_ours).toBeGreaterThanOrEqual(1);
    expect(res.body.activity).toMatchObject({ businessPaidPaise: expect.any(Number) });
  });

  it('lists the people the team registered who are not in the app, and only the CEO reads any of it', async () => {
    const lead = await staff('team_lead');
    const inApp = await seeker();
    await account(inApp.id);
    const out = await seeker();
    const ceo = jwt.sign({ sub: staffIds[0], role: 'ceo', code: 'x', email: null });
    const res = await request(app.getHttpServer()).get('/signup-tracker/not-in-app').set('Authorization', `Bearer ${ceo}`).expect(200);
    const codes = (res.body.rows as { code: string }[]).map((r) => r.code);
    expect(codes).toContain(out.code);
    expect(codes).not.toContain(inApp.code);
    for (const path of ['app-numbers', 'not-in-app']) await request(app.getHttpServer()).get(`/signup-tracker/${path}`).set('Authorization', `Bearer ${lead}`).expect(403);
  });
});
