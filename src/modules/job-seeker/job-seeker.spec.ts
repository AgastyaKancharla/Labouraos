import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OtpService } from '../../common/otp/otp.service';
import { MockOtpProvider } from '../../common/otp/mock-otp.provider';
import { enrolledLogin } from '../../test-support/enrolled-login-spec';
import { completeJobSeekerRegistration } from '../../test-support/job-seeker-registration';

describe('Job Seeker Registration (Phase 2 Task 2)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let otpService: OtpService;

  let callAgentToken: string;
  let callAgentId: string;
  let fieldAgentToken: string;
  let fieldAgentId: string;
  let financeToken: string;
  let financeId: string;

  const timestamp = Date.now();
  const password = 'Password123!Secure';

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();

    prisma = app.get<PrismaService>(PrismaService);
    otpService = app.get<OtpService>(OtpService);

    const passwordHash = await bcrypt.hash(password, 10);

    // Create Call Agent
    const callAgent = await prisma.staff.create({
      data: {
        code: `CA-JS-${timestamp}`,
        name: 'Call Agent JS',
        email: `call_agent_js_${timestamp}@laboura.local`,
        passwordHash,
        role: 'call_agent',
        city: 'Bengaluru',
      },
    });
    callAgentId = callAgent.id;

    // Create Field Agent
    const fieldAgent = await prisma.staff.create({
      data: {
        code: `FA-JS-${timestamp}`,
        name: 'Field Agent JS',
        email: `field_agent_js_${timestamp}@laboura.local`,
        passwordHash,
        role: 'field_agent',
        city: 'Bengaluru',
      },
    });
    fieldAgentId = fieldAgent.id;

    // Create Finance User
    const finance = await prisma.staff.create({
      data: {
        code: `FI-JS-${timestamp}`,
        name: 'Finance JS',
        email: `finance_js_${timestamp}@laboura.local`,
        passwordHash,
        role: 'finance',
        city: 'Bengaluru',
      },
    });
    financeId = finance.id;

    const server = app.getHttpServer();

    // Login Call Agent
    const caRes = await enrolledLogin(server, { email: callAgent.email, password });
    callAgentToken = caRes.body.accessToken;

    // Login Field Agent
    const faRes = await enrolledLogin(server, { email: fieldAgent.email, password });
    fieldAgentToken = faRes.body.accessToken;

    // Login Finance
    const fiRes = await enrolledLogin(server, { email: finance.email, password });
    financeToken = fiRes.body.accessToken;
  });

  afterAll(async () => {
    try {
      if (prisma) {
        const testSeekers = await prisma.jobSeeker.findMany({
          where: { phone: { contains: `${timestamp.toString().slice(-8)}` } },
          select: { id: true },
        });
        await prisma.tradeSuggestionSubject.deleteMany({
          where: { subjectType: 'job_seeker', subjectId: { in: testSeekers.map(({ id }) => id) } },
        });
        await prisma.tradeSuggestion.deleteMany({ where: { typedName: `Specialist-${timestamp}` } });
        await prisma.auditLog.deleteMany({
          where: { actorId: { in: [callAgentId, fieldAgentId, financeId] } },
        });
        await prisma.jobSeeker.deleteMany({
          where: { phone: { contains: `${timestamp.toString().slice(-8)}` } },
        });
        await prisma.staff.deleteMany({ where: { id: { in: [callAgentId, fieldAgentId, financeId] } } });
      }
    } finally {
      if (app) await app.close();
    }
  });

  async function getVerifiedOtp(phone: string): Promise<string> {
    const { requestId } = await otpService.sendOtp(phone);
    const mockProvider = otpService.getProvider() as MockOtpProvider;
    const code = mockProvider.getCode(requestId)!;
    await otpService.verifyOtp(requestId, code);
    return requestId;
  }

  it('allows a call_agent token to register a job seeker with verified OTP', async () => {
    const phone = `91${timestamp.toString().slice(-8)}`;
    const otpRequestId = await getVerifiedOtp(phone);

    const res = await request(app.getHttpServer())
      .post('/job-seekers')
      .set('Authorization', `Bearer ${callAgentToken}`)
      .send(completeJobSeekerRegistration({
        phone,
        otpRequestId,
        tradeSkill: 'Electrician',
        minSalary: 2000000, // ₹20,000 in paise
        maxSalary: 2500000, // ₹25,000 in paise
        preferredCallWindowStart: '09:30',
        preferredCallWindowEnd: '18:00',
        city: 'Bengaluru',
      }));

    expect(res.status).toBe(201);
    expect(res.body.id).toBeDefined();
    expect(res.body.code).toMatch(/^JS-\d{5}$/);
    expect(res.body.status).toBe('lead');
    expect(res.body.phoneVerified).toBe(true);
    expect(res.body.tradeSkill).toBe('Electrician');
    expect(res.body.minSalary).toBe(2000000);
    expect(res.body.maxSalary).toBe(2500000);
    // "Any time" is the whole day (owner, 5 Dec 2026: no calling window).
    expect(res.body.preferredCallWindowStart).toBe('00:00');
    expect(res.body.preferredCallWindowEnd).toBe('23:59');

    // Verify audit log entry was created
    const auditLogs = await prisma.auditLog.findMany({
      where: {
        entityCode: res.body.code,
        action: 'job_seeker.create',
        // Another test file may have made, and removed, a person with the same code: that log stays.
        actorId: callAgentId,
      },
    });
    expect(auditLogs).toHaveLength(1);
  });

  it('does not let one verified OTP request create two job seekers', async () => {
    const phone = `9${timestamp.toString().slice(-8)}3`;
    const otpRequestId = await getVerifiedOtp(phone);
    const payload = completeJobSeekerRegistration({
      phone,
      otpRequestId,
      tradeSkill: 'Cook',
      minSalary: 1800000,
      maxSalary: 2400000,
      preferredCallWindowStart: '09:30',
      preferredCallWindowEnd: '18:00',
      city: 'Bengaluru',
    });

    await request(app.getHttpServer())
      .post('/job-seekers')
      .set('Authorization', `Bearer ${callAgentToken}`)
      .send(payload)
      .expect(201);
    await request(app.getHttpServer())
      .post('/job-seekers')
      .set('Authorization', `Bearer ${callAgentToken}`)
      .send(payload)
      .expect(400);
    expect(await prisma.jobSeeker.count({ where: { phone: `+91${phone}` } })).toBe(1);
  });

  it('owner, 17 Dec 2026: an Other trade typed by an agent is saved and added to the trade list at once, range from the form', async () => {
    const phone = `9${timestamp.toString().slice(-8)}2`;
    const otpRequestId = await getVerifiedOtp(phone);
    const tradeName = `Specialist-${timestamp}`;
    const response = await request(app.getHttpServer())
      .post('/job-seekers')
      .set('Authorization', `Bearer ${callAgentToken}`)
      .send(completeJobSeekerRegistration({
        phone,
        otpRequestId,
        tradeSkill: tradeName,
        minSalary: 2000000,
        maxSalary: 2500000,
        preferredCallWindowStart: '09:30',
        preferredCallWindowEnd: '18:00',
        city: 'Bengaluru',
      }))
      .expect(201);

    expect(response.body.tradeSkill).toBe(tradeName);
    // The new trade is on the list at once, so the floor is set from it (owner, 17 Dec 2026).
    expect(response.body.guaranteeFloorPaise).toBe(2000000);
    expect(response.body.warnings).toEqual([]);
    expect(await prisma.jobSeekerTrade.count({ where: { jobSeekerId: response.body.id, trade: tradeName } })).toBe(1);
    const suggestion = await prisma.tradeSuggestion.findUnique({ where: { typedNameKey: tradeName.toLocaleLowerCase('en-IN') } });
    expect(suggestion).toMatchObject({ typedName: tradeName, status: 'added', subjectType: 'job_seeker', subjectId: response.body.id });
    const trade = await prisma.trade.findUnique({ where: { nameKey: tradeName.toLocaleLowerCase('en-IN') } });
    expect(trade).toMatchObject({ nameKey: tradeName.toLocaleLowerCase('en-IN'), salaryMinPaise: 2000000, salaryMaxPaise: 2500000, active: true, minimumWageLevel: 'unskilled' });
  });

  it('returns the market warning and stores the lower salary guarantee floor', async () => {
    const phone = `9${timestamp.toString().slice(-8)}4`;
    const otpRequestId = await getVerifiedOtp(phone);
    const response = await request(app.getHttpServer())
      .post('/job-seekers')
      .set('Authorization', `Bearer ${callAgentToken}`)
      .send(completeJobSeekerRegistration({
        name: 'Above Market Candidate',
        phone,
        otpRequestId,
        trades: [
          { trade: 'Housekeeping', yearsExperience: 3 },
          { trade: 'Cook', yearsExperience: 1 },
        ],
        minSalary: 2500000,
        maxSalary: 3000000,
        spokenLanguages: ['Kannada', 'Hindi'],
      }))
      .expect(201);

    expect(response.body.warnings).toEqual(['salary_above_market']);
    expect(response.body.salaryRange).toEqual({ minSalaryPaise: 1600000, maxSalaryPaise: 2300000 });
    expect(response.body.guaranteeFloorPaise).toBe(2300000);
    expect(response.body.status).toBe('lead');
    expect(await prisma.jobSeekerTrade.count({ where: { jobSeekerId: response.body.id } })).toBe(2);
    expect(await prisma.jobSeekerLanguage.findMany({ where: { jobSeekerId: response.body.id } })).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ language: 'Kannada', speaks: true, reads: false, writes: false }),
        expect.objectContaining({ language: 'Hindi', speaks: true, reads: false, writes: false }),
      ]),
    );
  });

  it('owner, 19 Dec 2026: no map pin sent — a Mysuru PIN code places him at its centre and the city is Mysuru', async () => {
    const phone = `9${timestamp.toString().slice(-8)}7`;
    const otpRequestId = await getVerifiedOtp(phone);
    const body = completeJobSeekerRegistration({ name: 'Mysuru Candidate', phone, otpRequestId, locality: `Mandi Mohalla ${timestamp}`, pincode: '570001' });
    delete body.latitude;
    delete body.longitude;
    delete body.city;
    const response = await request(app.getHttpServer()).post('/job-seekers').set('Authorization', `Bearer ${callAgentToken}`).send(body).expect(201);
    const saved = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: response.body.id } });
    expect(saved.latitude).toBeCloseTo(12.314, 2);
    expect(saved.longitude).toBeCloseTo(76.657, 2);
    expect(saved.city).toBe('Mysuru');
  });

  it('owner, 21 Dec 2026: up to 3 preferred work areas are saved by their Area list names; a 4th, a repeat or an unknown area is 400', async () => {
    const names = [1, 2, 3, 4].map((i) => `Prefsave ${i} ${timestamp}`);
    await prisma.area.createMany({ data: names.map((name) => ({ name, nameKey: name.toLowerCase(), pincode: '560001', latitude: 12.9, longitude: 77.6 })) });
    try {
      const phone = `9${timestamp.toString().slice(-8)}8`;
      const otpRequestId = await getVerifiedOtp(phone);
      const send = (list: unknown, otp: string) => request(app.getHttpServer()).post('/job-seekers').set('Authorization', `Bearer ${callAgentToken}`)
        .send(completeJobSeekerRegistration({ name: 'Preferred Areas', phone, otpRequestId: otp, locality: names[0], preferredLocalities: list }));
      await send(names, otpRequestId).expect(400);
      await send([names[0], names[0].toUpperCase()], otpRequestId).expect(400);
      await send(['Atlantis'], otpRequestId).expect(400);
      const res = await send([names[1].toUpperCase(), names[2]], otpRequestId).expect(201);
      const saved = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: res.body.id } });
      expect(saved.preferredLocalities).toEqual([names[1], names[2]]);
      // The staff edit keeps the same rule.
      await request(app.getHttpServer()).patch(`/job-seekers/${res.body.id}`).set('Authorization', `Bearer ${callAgentToken}`)
        .send({ preferredLocalities: names, reason: 'test' }).expect(400);
      await request(app.getHttpServer()).patch(`/job-seekers/${res.body.id}`).set('Authorization', `Bearer ${callAgentToken}`)
        .send({ preferredLocalities: [names[3]], reason: 'test' });
      expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: res.body.id } })).preferredLocalities.length).toBeLessThanOrEqual(2);
    } finally {
      await prisma.jobSeeker.deleteMany({ where: { preferredLocalities: { hasSome: names } } });
      await prisma.area.deleteMany({ where: { name: { in: names } } });
    }
  });

  it('owner, 17 Dec 2026: a typed primary trade is added at once, so the guarantee floor is set from it', async () => {
    const phone = `9${timestamp.toString().slice(-8)}6`;
    const otpRequestId = await getVerifiedOtp(phone);
    const response = await request(app.getHttpServer())
      .post('/job-seekers')
      .set('Authorization', `Bearer ${callAgentToken}`)
      .send(completeJobSeekerRegistration({
        name: 'Other Trade Candidate',
        phone,
        otpRequestId,
        trades: [{ trade: `Special Cook ${timestamp}`, yearsExperience: 2 }],
        minSalary: 2500000,
        maxSalary: 3000000,
      }))
      .expect(201);

    expect(response.body.warnings).toEqual([]);
    expect(await prisma.jobSeekerTrade.count({ where: { jobSeekerId: response.body.id, trade: `Special Cook ${timestamp}` } })).toBe(1);
    expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: response.body.id } })).guaranteeFloorPaise).not.toBeNull();
    expect(await prisma.tradeSuggestionSubject.count({
      where: { subjectType: 'job_seeker', subjectId: response.body.id },
    })).toBe(1);
  });

  it('owner, 28 Dec 2026: a staff registration with no gender and no spoken language is saved, as not given', async () => {
    const phone = `8${timestamp.toString().slice(-8)}4`;
    const otpRequestId = await getVerifiedOtp(phone);
    const response = await request(app.getHttpServer())
      .post('/job-seekers')
      .set('Authorization', `Bearer ${callAgentToken}`)
      .send(completeJobSeekerRegistration({ name: 'No Gender Candidate', phone, otpRequestId, gender: '', spokenLanguages: [] }))
      .expect(201);
    expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: response.body.id } })).gender).toBeNull();
    expect(await prisma.jobSeekerLanguage.count({ where: { jobSeekerId: response.body.id } })).toBe(0);
  });

  it.each([
    ['name', { name: '' }, 'name is required'],
    ['call window', { bestTimeToCall: '08-12' }, 'bestTimeToCall'],
    ['date of birth', { dateOfBirth: '2010-01-01' }, 'at least 18'],
    ['heard-from source', { heardFrom: 'unknown' }, 'heardFrom'],
    ['location pin', { longitude: 181 }, 'longitude'],
    ['travel distance', { travelDistanceKm: 0 }, 'travelDistanceKm'],
    ['trade list', { trades: [] }, 'One to three trades'],
    ['availability date', { availableFrom: 'invalid' }, 'availableFrom'],
    ['salary range', { minSalary: 3000000, maxSalary: 2000000 }, 'minSalary'],
    ['shift preference', { shiftPreference: 'evening' }, 'shiftPreference'],
    ['job type', { jobType: 'contract' }, 'jobType'],
  ])('enforces required registration field group: %s', async (_group, changes, message) => {
    const response = await request(app.getHttpServer())
      .post('/job-seekers')
      .set('Authorization', `Bearer ${callAgentToken}`)
      .send(completeJobSeekerRegistration({
        phone: `9${timestamp.toString().slice(-8)}5`,
        otpRequestId: 'unused-validation-only',
        ...changes,
      }));
    expect(response.status).toBe(400);
    expect(response.body.message).toContain(message);
  });

  it('returns the migration-seeded managed trades with salary ranges and minimum wages', async () => {
    const response = await request(app.getHttpServer())
      .get('/trades')
      .set('Authorization', `Bearer ${callAgentToken}`)
      .expect(200);

    // Owner, 17 Dec 2026: agents add new trades from the forms, so the list can be longer than the 16 seeded ones.
    expect(response.body.length).toBeGreaterThanOrEqual(16);
    expect(response.body.find((t: { name: string }) => t.name === 'Housekeeping')).toMatchObject({
      name: 'Housekeeping',
      salaryMinPaise: 1600000,
      salaryMaxPaise: 2300000,
      // 21 Dec: the hint is the real Bengaluru pay, not the legal minimum.
      hintMinPaise: 1600000,
      hintMaxPaise: 2300000,
      minimumWageLevel: 'unskilled',
      legalMinimumPaise: 2337643,
      legalMinimumPaiseByZone: { '1': 2337643, '2': 2125130, '3': 1931936 },
    });
    expect(response.body.find((t: { name: string }) => t.name === 'Housekeeping').effectiveFrom).toContain('2026-05-22');
  });

  it('allows a field_agent token to create a job seeker (201)', async () => {
    const phone = `92${timestamp.toString().slice(-8)}`;
    const otpRequestId = await getVerifiedOtp(phone);

    const res = await request(app.getHttpServer())
      .post('/job-seekers')
      .set('Authorization', `Bearer ${fieldAgentToken}`)
      .send(completeJobSeekerRegistration({
        phone,
        otpRequestId,
        tradeSkill: 'Driver',
        minSalary: 1800000,
        maxSalary: 2200000,
        preferredCallWindowStart: '10:00',
        preferredCallWindowEnd: '17:00',
      }));

    expect(res.status).toBe(201);
    expect(res.body.id).toBeDefined();
  });

  it('denies a finance token from creating a job seeker (403)', async () => {
    const phone = `93${timestamp.toString().slice(-8)}`;
    const otpRequestId = await getVerifiedOtp(phone);

    const res = await request(app.getHttpServer())
      .post('/job-seekers')
      .set('Authorization', `Bearer ${financeToken}`)
      .send(completeJobSeekerRegistration({
        phone,
        otpRequestId,
        tradeSkill: 'Plumber',
        minSalary: 1500000,
        maxSalary: 2000000,
        preferredCallWindowStart: '10:00',
        preferredCallWindowEnd: '17:00',
      }));

    expect(res.status).toBe(403);
  });

  it('rejects registration without OTP verification (400)', async () => {
    const phone = `94${timestamp.toString().slice(-8)}`;
    // Unverified OTP
    const { requestId } = await otpService.sendOtp(phone);

    const res = await request(app.getHttpServer())
      .post('/job-seekers')
      .set('Authorization', `Bearer ${callAgentToken}`)
      .send(completeJobSeekerRegistration({
        phone,
        otpRequestId: requestId,
        tradeSkill: 'Carpenter',
        minSalary: 1500000,
        maxSalary: 2000000,
        preferredCallWindowStart: '09:00',
        preferredCallWindowEnd: '21:00',
      }));

    expect(res.status).toBe(400);
    expect(res.body.message).toContain('OTP');
  });

  it('rejects registration with an unknown bestTimeToCall (400)', async () => {
    const phone = `95${timestamp.toString().slice(-8)}`;
    const otpRequestId = await getVerifiedOtp(phone);

    const resEarly = await request(app.getHttpServer())
      .post('/job-seekers')
      .set('Authorization', `Bearer ${callAgentToken}`)
      .send(completeJobSeekerRegistration({
        phone,
        otpRequestId,
        tradeSkill: 'Electrician',
        minSalary: 2000000,
        maxSalary: 2500000,
        bestTimeToCall: 'invalid',
      }));

    expect(resEarly.status).toBe(400);
    expect(resEarly.body.message).toContain('bestTimeToCall');

    const resLate = await request(app.getHttpServer())
      .post('/job-seekers')
      .set('Authorization', `Bearer ${callAgentToken}`)
      .send(completeJobSeekerRegistration({
        phone,
        otpRequestId,
        tradeSkill: 'Electrician',
        minSalary: 2000000,
        maxSalary: 2500000,
        bestTimeToCall: '21-24',
      }));

    expect(resLate.status).toBe(400);
    expect(resLate.body.message).toContain('bestTimeToCall');
  });

  it('rejects registration when minSalary > maxSalary or non-integers (400)', async () => {
    const phone = `96${timestamp.toString().slice(-8)}`;
    const otpRequestId = await getVerifiedOtp(phone);

    // minSalary > maxSalary
    const resInverted = await request(app.getHttpServer())
      .post('/job-seekers')
      .set('Authorization', `Bearer ${callAgentToken}`)
      .send(completeJobSeekerRegistration({
        phone,
        otpRequestId,
        tradeSkill: 'Painter',
        minSalary: 3000000,
        maxSalary: 2000000,
        preferredCallWindowStart: '10:00',
        preferredCallWindowEnd: '18:00',
      }));

    expect(resInverted.status).toBe(400);
    expect(resInverted.body.message).toContain('minSalary');

    // Floating point money
    const resFloat = await request(app.getHttpServer())
      .post('/job-seekers')
      .set('Authorization', `Bearer ${callAgentToken}`)
      .send(completeJobSeekerRegistration({
        phone,
        otpRequestId,
        tradeSkill: 'Painter',
        minSalary: 20000.5,
        maxSalary: 25000.5,
        preferredCallWindowStart: '10:00',
        preferredCallWindowEnd: '18:00',
      }));

    expect(resFloat.status).toBe(400);
    expect(resFloat.body.message).toContain('integer');
  });

  it('rejects registration if raw Aadhaar is submitted under any field name (400)', async () => {
    const phone = `97${timestamp.toString().slice(-8)}`;
    const otpRequestId = await getVerifiedOtp(phone);

    const res = await request(app.getHttpServer())
      .post('/job-seekers')
      .set('Authorization', `Bearer ${callAgentToken}`)
      .send(completeJobSeekerRegistration({
        phone,
        otpRequestId,
        tradeSkill: 'Driver',
        minSalary: 2000000,
        maxSalary: 2500000,
        preferredCallWindowStart: '10:00',
        preferredCallWindowEnd: '18:00',
        aadhaarNumber: '123456789012',
      }));

    expect(res.status).toBe(400);
    expect(res.body.message).toContain('Aadhaar');
  });

  it('GET /job-seekers/:id returns refund guarantee deadline and eligibility', async () => {
    // 1. Pending seeker without payment
    const phone1 = `98${timestamp.toString().slice(-8)}`;
    const otpRequestId1 = await getVerifiedOtp(phone1);

    const createRes = await request(app.getHttpServer())
      .post('/job-seekers')
      .set('Authorization', `Bearer ${callAgentToken}`)
      .send(completeJobSeekerRegistration({
        name: 'Pending Seeker',
        phone: phone1,
        otpRequestId: otpRequestId1,
        tradeSkill: 'Electrician',
        minSalary: 2000000,
        maxSalary: 2500000,
        preferredCallWindowStart: '09:00',
        preferredCallWindowEnd: '18:00',
      }));
    const pendingId = createRes.body.id;

    const getPendingRes = await request(app.getHttpServer())
      .get(`/job-seekers/${pendingId}`)
      .set('Authorization', `Bearer ${callAgentToken}`);

    expect(getPendingRes.status).toBe(200);
    expect(getPendingRes.body.refundGuaranteeDeadline).toBeNull();
    expect(getPendingRes.body.isWithinRefundGuarantee).toBe(false);

    // 2. Active seeker with payment received
    const paymentTime = new Date('2026-06-01T10:00:00.000Z');
    await prisma.jobSeeker.update({
      where: { id: pendingId },
      data: {
        status: 'active',
        paymentReceivedAt: paymentTime, guaranteeStartsAt: paymentTime,
      },
    });

    const getActiveRes = await request(app.getHttpServer())
      .get(`/job-seekers/${pendingId}`)
      .set('Authorization', `Bearer ${callAgentToken}`);

    expect(getActiveRes.status).toBe(200);
    expect(getActiveRes.body.refundGuaranteeDeadline).toBe('2026-07-01T10:00:00.000Z');
  });
});
