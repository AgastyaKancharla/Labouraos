import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { MatchingService, tradeKey } from '../vacancy/matching.service';

/**
 * Preferred work areas (owner, 21 Dec 2026): a job counts as within his travel distance when it is within
 * `travelDistanceKm` of his home pin OR of any preferred work area's centre. Matching and the Matches tab agree.
 */
describe('Preferred work areas: matching and the Matches tab', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let matching: MatchingService;
  const stamp = String(Date.now()).slice(-8);
  const tradeName = `Prefarea ${stamp}`;
  const areaName = `Prefarea Banashankari ${stamp}`;
  const noCentreName = `Prefarea Nocentre ${stamp}`;
  // Home is in Whitefield (east); the preferred area is Banashankari (south-west), about 25 km away.
  const home = { latitude: 12.9698, longitude: 77.75 };
  const banashankari = { latitude: 12.9255, longitude: 77.5468 };
  const staffIds: string[] = [];
  const seekerIds: string[] = [];
  const businessIds: string[] = [];
  const areaIds: string[] = [];
  let tradeId = '';
  let staff: { id: string; role: string; code: string };
  const ids: Record<string, string> = {};
  const bearer = () => `Bearer ${jwt.sign({ sub: staff.id, role: staff.role, code: staff.code, email: null })}`;
  let n = 0;
  const phone = () => `+9176${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;

  async function seeker(key: string, extra: { preferredLocalities?: string[] }) {
    const s = await prisma.jobSeeker.create({
      data: {
        code: `JS-PA${stamp}${seekerIds.length}`, name: `${key} Seeker`, phone: phone(), status: 'active', city: 'Bengaluru', phoneVerified: true,
        minSalary: 1500000, maxSalary: 2000000, salaryPeriod: 'monthly', preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00',
        registeredByStaffId: staff.id, pincode: '560066', locality: 'Whitefield', shiftPreference: 'any', dateOfBirth: new Date('1995-03-01'),
        latitude: home.latitude, longitude: home.longitude, travelDistanceKm: 5,
        paymentReceivedAt: new Date(), guaranteeStartsAt: new Date(),
        preferredLocalities: extra.preferredLocalities ?? [],
        trades: { create: [{ trade: tradeName, yearsExperience: 3, isPrimary: true }] },
        languages: { create: [{ language: 'Kannada', speaks: true }] },
      },
    });
    seekerIds.push(s.id);
    ids[key] = s.id;
    for (const purpose of ['job_matching', 'profile_sharing']) {
      await prisma.consent.create({
        data: { subjectType: 'job_seeker', subjectId: s.id, purpose, granted: true, grantedAt: new Date(), noticeVersion: 'test', language: 'en', method: 'sms_link' },
      });
    }
  }

  async function vacancy(key: string, at: { latitude: number; longitude: number }) {
    const b = await prisma.business.create({
      data: {
        code: `BZ-PA${stamp}${businessIds.length}`, name: `${key} Shop`, phone: phone(), ownerName: 'Owner', accountAgentId: staff.id,
        verificationStatus: 'verified', pincode: '560078', locality: 'JP Nagar',
      },
    });
    businessIds.push(b.id);
    const v = await prisma.vacancy.create({
      data: {
        code: `VC-PA${stamp}${businessIds.length}`, businessId: b.id, tradeSkill: tradeName, status: 'open', capturedByStaffId: staff.id,
        salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly', latitude: at.latitude, longitude: at.longitude,
      },
    });
    ids[key] = v.id;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    matching = app.get(MatchingService);
    const s = await prisma.staff.create({
      data: {
        code: `PA-CA-${stamp}`, name: 'Pref Area Agent', email: `pa-${stamp}@laboura.local`, passwordHash: await bcrypt.hash('Pref-Password-1', 4),
        role: 'call_agent', status: 'active',
      },
    });
    staffIds.push(s.id);
    staff = { id: s.id, role: s.role, code: s.code };
    tradeId = (await prisma.trade.create({
      data: { name: tradeName, nameKey: tradeKey(tradeName), salaryMinPaise: 1000000, salaryMaxPaise: 2500000, category: 'test', fresherMinPaise: 1000000, fresherMaxPaise: 1500000 },
    })).id;
    for (const [name, c] of [[areaName, banashankari], [noCentreName, null]] as const) {
      const area = await prisma.area.create({
        data: { name, nameKey: tradeKey(name), pincode: '560070', latitude: c?.latitude ?? null, longitude: c?.longitude ?? null },
      });
      areaIds.push(area.id);
    }
    await seeker('withArea', { preferredLocalities: [areaName] });
    await seeker('homeOnly', {});
    await seeker('noCentreArea', { preferredLocalities: [noCentreName] });
    await vacancy('nearPreferred', { latitude: 12.93, longitude: 77.55 });
    await vacancy('farFromBoth', { latitude: 13.25, longitude: 77.2 });
    await vacancy('nearHome', { latitude: 12.972, longitude: 77.752 });
  }, 120000);

  afterAll(async () => {
    await prisma.vacancy.deleteMany({ where: { businessId: { in: businessIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.consent.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.jobSeekerLanguage.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.jobSeekerTrade.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.area.deleteMany({ where: { id: { in: areaIds } } });
    await prisma.trade.deleteMany({ where: { id: tradeId } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } }).catch(() => undefined);
    await app.close();
  });

  const jobsOf = async (key: string) => (await matching.jobsForSeeker(ids[key], { page: 1 })).jobs;

  it('matching: a job near a preferred area now matches; one far from home and from every area does not; the distance is the smallest', async () => {
    const jobs = await jobsOf('withArea');
    const byId = Object.fromEntries(jobs.map((j) => [j.vacancyId, j]));
    expect(byId[ids.nearPreferred]).toBeDefined();
    expect(byId[ids.nearPreferred].distanceKm).toBeLessThan(1);
    expect(byId[ids.nearPreferred].distanceFrom).toEqual({ kind: 'preferred', area: areaName });
    expect(byId[ids.nearHome].distanceFrom).toEqual({ kind: 'home', area: null });
    expect(byId[ids.farFromBoth]).toBeUndefined();
    // Nearest first.
    expect(jobs[0].distanceKm).toBeLessThanOrEqual(jobs[jobs.length - 1].distanceKm);
  });

  it('matching: with no preferred areas (and with an area that has no centre) it is exactly the home-only result', async () => {
    for (const key of ['homeOnly', 'noCentreArea']) {
      const ids_ = (await jobsOf(key)).map((j) => j.vacancyId);
      expect(ids_).toEqual([ids.nearHome]);
    }
  });

  it('the vacancy side agrees: the candidate list for the job near a preferred area holds him, and not the home-only seeker', async () => {
    const result = await matching.match(ids.nearPreferred, { page: 1 });
    const found = result.matches.map((m) => m.jobSeekerId);
    expect(found).toContain(ids.withArea);
    expect(found).not.toContain(ids.homeOnly);
    expect(found).not.toContain(ids.noCentreArea);
  });

  it('Matches tab preview: the same rule, and it names the place', async () => {
    const res = await request(app.getHttpServer()).get(`/matches/job-seekers/${ids.withArea}/vacancies`).set('Authorization', bearer()).expect(200);
    const byId = Object.fromEntries(res.body.jobs.map((j: { id: string }) => [j.id, j]));
    expect(byId[ids.nearPreferred]).toBeDefined();
    expect(byId[ids.nearPreferred].fit.why.join(' | ')).toContain(`km from ${areaName} (work place)`);
    expect(byId[ids.farFromBoth]).toBeUndefined();
    const home = await request(app.getHttpServer()).get(`/matches/job-seekers/${ids.homeOnly}/vacancies`).set('Authorization', bearer()).expect(200);
    expect(home.body.jobs.map((j: { id: string }) => j.id)).toEqual([ids.nearHome]);
  });
});
