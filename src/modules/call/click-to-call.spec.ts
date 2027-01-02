import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { TELEPHONY_PROVIDER } from '../telephony/telephony.interface';
import { MockTelephonyProvider } from '../telephony/mock-telephony.provider';
import { CALL_ANNOUNCEMENT } from './call-announcement';
import { CallClock } from './call-clock';
import { openAvailableDay } from '../../test-support/available-day';

const KEY = 'click_to_call_routing_key_32_characters';
const ROUTING = '+919812345678';
const SEEKER_PHONE = '+919800066611';
const OTHER_SEEKER_PHONE = '+919800066622';
const BUSINESS_PHONE = '+919800066633';
const OUTSIDE_BUSINESS_PHONE = '+919800066644';

class FrozenCallClock extends CallClock {
  at = new Date('2026-11-04T08:00:00.000Z');

  now(): Date {
    return this.at;
  }
}

describe('Phase 11 Task 4: click to call', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let provider: MockTelephonyProvider;
  const clock = new FrozenCallClock();
  const staffIds: string[] = [];
  const seekerIds: string[] = [];
  const businessIds: string[] = [];
  const callIds: string[] = [];

  function tokenFor(staff: { id: string; role: string; code: string; email: string | null }) {
    return jwt.sign({
      sub: staff.id,
      email: staff.email,
      role: staff.role,
      code: staff.code,
    });
  }

  beforeAll(async () => {
    process.env.CALL_ROUTING_KEY = KEY;
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(CallClock)
      .useValue(clock)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    provider = app.get(TELEPHONY_PROVIDER);
  }, 120000);

  afterAll(async () => {
    if (!prisma) {
      return;
    }
    await prisma.callRecord.deleteMany({ where: { id: { in: callIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  async function makeStaff(role: string, extra?: { teamLeadId?: string }) {
    const stamp = `${Date.now()}-${staffIds.length}`;
    const staff = await prisma.staff.create({
      data: {
        code: `CTC-${role.slice(0, 3).toUpperCase()}-${stamp}`,
        name: `Caller ${role}`,
        email: `ctc-${role}-${stamp}@laboura.local`,
        passwordHash: await bcrypt.hash('Caller-Password-1', 4),
        role,
        teamLeadId: extra?.teamLeadId ?? null,
        status: 'active',
      },
    });
    staffIds.push(staff.id);
    return staff;
  }

  it('places a recorded call with no numbers, and refuses the cases the spec names', async () => {
    expect(CALL_ANNOUNCEMENT).toBe('This call is recorded for quality and service.');

    const callAgent = await makeStaff('call_agent');
    const otherAgent = await makeStaff('call_agent');
    const fieldAgent = await makeStaff('field_agent');
    await openAvailableDay(app, callAgent.id);
    await openAvailableDay(app, fieldAgent.id);
    const stamp = Date.now();
    const seeker = await prisma.jobSeeker.create({
      data: {
        code: `JS-CTC-${stamp}`,
        name: 'Click Candidate',
        phone: SEEKER_PHONE,
        trades: { create: { trade: 'Electrician', isPrimary: true } },
        minSalary: 1000000,
        maxSalary: 2000000,
        preferredCallWindowStart: '10:00',
        preferredCallWindowEnd: '18:00',
        status: 'active',
      },
    });
    seekerIds.push(seeker.id);
    await prisma.consent.create({
      data: {
        subjectType: 'job_seeker',
        subjectId: seeker.id,
        purpose: 'call_recording',
        noticeVersion: 'click-to-call-test',
        granted: true,
        language: 'en',
        method: 'sms_link',
        grantedAt: new Date(),
      },
    });
    const earlySeeker = await prisma.jobSeeker.create({
      data: {
        code: `JS-CT2-${stamp}`,
        name: 'Window Candidate',
        phone: OTHER_SEEKER_PHONE,
        trades: { create: { trade: 'Plumber', isPrimary: true } },
        minSalary: 1000000,
        maxSalary: 2000000,
        preferredCallWindowStart: '10:00',
        preferredCallWindowEnd: '18:00',
        status: 'active',
      },
    });
    seekerIds.push(earlySeeker.id);
    const business = await prisma.business.create({
      data: {
        code: `BZ-CTC-${stamp}`,
        name: 'Click Cafe',
        phone: BUSINESS_PHONE,
        accountAgentId: fieldAgent.id,
      },
    });
    businessIds.push(business.id);
    const outside = await prisma.business.create({
      data: {
        code: `BZ-CT2-${stamp}`,
        name: 'Other Cafe',
        phone: OUTSIDE_BUSINESS_PHONE,
      },
    });
    businessIds.push(outside.id);

    clock.at = new Date('2026-11-04T08:00:00.000Z');
    const missingPhone = await request(app.getHttpServer())
      .post('/calls')
      .set('Authorization', `Bearer ${tokenFor(callAgent)}`)
      .send({ subjectType: 'job_seeker', subjectId: seeker.id, purpose: 'general' });
    expect(missingPhone.status).toBe(400);
    expect(missingPhone.body.message).toContain('Set the phone the calling system rings');

    await request(app.getHttpServer())
      .put(`/staff/${callAgent.id}/call-routing-phone`)
      .set('Authorization', `Bearer ${tokenFor(callAgent)}`)
      .send({ phone: ROUTING })
      .expect(200);
    await request(app.getHttpServer())
      .put(`/staff/${fieldAgent.id}/call-routing-phone`)
      .set('Authorization', `Bearer ${tokenFor(fieldAgent)}`)
      .send({ phone: '+919800077700' })
      .expect(200);

    const matchingCallWithoutConsent = await request(app.getHttpServer())
      .post('/calls')
      .set('Authorization', `Bearer ${tokenFor(callAgent)}`)
      .send({ subjectType: 'job_seeker', subjectId: seeker.id, purpose: 'offer' });
    // Owner, 29 Dec 2026 ("call was not going"): no job-matching consent = the call goes as an ordinary call, not a job call.
    expect(matchingCallWithoutConsent.status).toBe(201);
    const ordinaryCall = await prisma.callRecord.findUniqueOrThrow({ where: { id: matchingCallWithoutConsent.body.callRecordId } });
    expect(ordinaryCall).toMatchObject({ purpose: 'general', relatedType: null, relatedId: null });
    await prisma.callRecord.update({ where: { id: ordinaryCall.id }, data: { providerStatus: 'no_answer', endedAt: new Date() } });

    // Owner, 18 Dec 2026: "Call again" to someone who has not given consent yet is the call that explains it — placed and
    // recorded as consent_explain. 29 Dec 2026: so is a call about a job, and the job is not recorded with it.
    const jobCallBeforeConsent = await request(app.getHttpServer())
      .post('/calls')
      .set('Authorization', `Bearer ${tokenFor(callAgent)}`)
      .send({ subjectType: 'job_seeker', subjectId: earlySeeker.id, purpose: 'offer', relatedType: 'interview', relatedId: 'some-interview' });
    expect(jobCallBeforeConsent.status).toBe(201);
    const jobConsentCall = await prisma.callRecord.findUniqueOrThrow({ where: { id: jobCallBeforeConsent.body.callRecordId } });
    expect(jobConsentCall).toMatchObject({ purpose: 'consent_explain', relatedType: null, relatedId: null });
    await prisma.callRecord.update({ where: { id: jobConsentCall.id }, data: { providerStatus: 'no_answer', endedAt: new Date() } });
    const callBackBeforeConsent = await request(app.getHttpServer())
      .post('/calls')
      .set('Authorization', `Bearer ${tokenFor(callAgent)}`)
      .send({ subjectType: 'job_seeker', subjectId: earlySeeker.id, purpose: 'general' })
      .expect(201);
    const consentCall = await prisma.callRecord.findUniqueOrThrow({ where: { id: callBackBeforeConsent.body.callRecordId } });
    expect(consentCall.purpose).toBe('consent_explain');
    // Someone who gave it and withdrew it is never called this way (review on #469).
    const withdrawn = await prisma.jobSeeker.create({
      data: { code: `JS-CT3-${stamp}`, name: 'Withdrawn Candidate', phone: '+919811100099', minSalary: 1000000, maxSalary: 2000000, preferredCallWindowStart: '10:00', preferredCallWindowEnd: '18:00', status: 'active' },
    });
    seekerIds.push(withdrawn.id);
    await prisma.consent.create({
      data: {
        subjectType: 'job_seeker', subjectId: withdrawn.id, purpose: 'call_recording', noticeVersion: 'click-to-call-test',
        granted: false, language: 'en', method: 'sms_link', grantedAt: new Date(Date.now() - 60_000), withdrawnAt: new Date(),
      },
    });
    const callWithdrawn = await request(app.getHttpServer())
      .post('/calls')
      .set('Authorization', `Bearer ${tokenFor(callAgent)}`)
      .send({ subjectType: 'job_seeker', subjectId: withdrawn.id, purpose: 'general' });
    expect(callWithdrawn.status).toBe(403);
    expect(callWithdrawn.body.message).toContain('call_recording');
    const jobCallWithdrawn = await request(app.getHttpServer())
      .post('/calls')
      .set('Authorization', `Bearer ${tokenFor(callAgent)}`)
      .send({ subjectType: 'job_seeker', subjectId: withdrawn.id, purpose: 'offer' });
    expect(jobCallWithdrawn.status).toBe(403);

    await prisma.consent.create({
      data: {
        subjectType: 'job_seeker',
        subjectId: seeker.id,
        purpose: 'job_matching',
        noticeVersion: 'click-to-call-test',
        granted: true,
        language: 'en',
        method: 'sms_link',
        grantedAt: new Date(),
      },
    });
    await prisma.consent.createMany({
      data: ['call_recording', 'job_matching'].map((purpose) => ({
        subjectType: 'job_seeker',
        subjectId: earlySeeker.id,
        purpose,
        noticeVersion: 'click-to-call-test',
        granted: true,
        language: 'en',
        method: 'sms_link',
        grantedAt: new Date(),
      })),
    });

    const requestBody = { subjectType: 'job_seeker', subjectId: seeker.id, purpose: 'general' };
    expect(JSON.stringify(requestBody)).not.toContain(SEEKER_PHONE);
    expect(JSON.stringify(requestBody)).not.toContain(ROUTING);
    const placed = await request(app.getHttpServer())
      .post('/calls')
      .set('Authorization', `Bearer ${tokenFor(callAgent)}`)
      .send(requestBody);
    expect(placed.status).toBe(201);
    expect(Object.keys(placed.body)).toEqual(['callRecordId']);
    expect(JSON.stringify(placed.body)).not.toContain(SEEKER_PHONE);
    expect(JSON.stringify(placed.body)).not.toContain(ROUTING);
    callIds.push(placed.body.callRecordId);

    const stored = await prisma.callRecord.findUniqueOrThrow({ where: { id: placed.body.callRecordId } });
    expect(stored.providerStatus).toBe('initiated');
    expect(stored.announcementPlayed).toBe(true);
    expect(stored.staffId).toBe(callAgent.id);
    expect(provider.lastOutbound?.ringAgentFirst).toBe(true);
    expect(provider.lastOutbound?.recordCall).toBe(true);
    expect(provider.lastOutbound?.announcement).toBe(CALL_ANNOUNCEMENT);

    // 7 Dec: when the calling system refuses the call, the agent is told at once and the record is marked failed
    // (it used to stay on "Calling..." for ever).
    const spy = jest.spyOn(provider, 'initiateOutboundCall').mockResolvedValueOnce({
      callId: '', status: 'failed', recordingEnabled: false, consentAnnounced: false, error: 'TeleCMI refused the call (200: authentication failed)',
    });
    const refused = await request(app.getHttpServer())
      .post('/calls')
      .set('Authorization', `Bearer ${tokenFor(callAgent)}`)
      .send(requestBody);
    spy.mockRestore();
    expect(refused.status).toBe(503);
    expect(refused.body.message).toContain('Nothing was dialled');
    const failedRows = await prisma.callRecord.findMany({ where: { staffId: callAgent.id, providerStatus: 'failed' } });
    expect(failedRows).toHaveLength(1);
    callIds.push(failedRows[0]!.id);
    expect(provider.lastOutbound?.agentPhone).toBe(ROUTING);
    expect(provider.lastOutbound?.customerPhone).toBe(SEEKER_PHONE);

    // Owner decision (5 Dec 2026): calls are placed at any time of day — late at night,
    // early in the morning, and outside the person's own best time to call.
    for (const at of ['2026-11-04T18:00:00.000Z' /* 23:30 IST */, '2026-11-04T00:30:00.000Z' /* 06:00 IST */]) {
      clock.at = new Date(at);
      const anyTime = await request(app.getHttpServer())
        .post('/calls')
        .set('Authorization', `Bearer ${tokenFor(callAgent)}`)
        .send(requestBody);
      expect(anyTime.status).toBe(201);
      callIds.push(anyTime.body.callRecordId);
    }

    clock.at = new Date('2026-11-04T13:30:00.000Z'); // 19:00 IST, after his 10:00–18:00 best time
    const outsideWindow = await request(app.getHttpServer())
      .post('/calls')
      .set('Authorization', `Bearer ${tokenFor(callAgent)}`)
      .send({ subjectType: 'job_seeker', subjectId: earlySeeker.id, purpose: 'follow_up' });
    expect(outsideWindow.status).toBe(201);
    callIds.push(outsideWindow.body.callRecordId);

    clock.at = new Date('2026-11-04T08:00:00.000Z');
    const fieldCall = await request(app.getHttpServer())
      .post('/calls')
      .set('Authorization', `Bearer ${tokenFor(fieldAgent)}`)
      .send({ subjectType: 'business', subjectId: business.id, purpose: 'verification' });
    expect(fieldCall.status).toBe(201);
    callIds.push(fieldCall.body.callRecordId);
    expect(provider.lastOutbound?.customerPhone).toBe(BUSINESS_PHONE);

    const fieldDenied = await request(app.getHttpServer())
      .post('/calls')
      .set('Authorization', `Bearer ${tokenFor(fieldAgent)}`)
      .send({ subjectType: 'business', subjectId: outside.id, purpose: 'verification' });
    expect(fieldDenied.status).toBe(403);

    const gone = await request(app.getHttpServer())
      .post('/telephony/outbound/click-to-call')
      .set('Authorization', `Bearer ${tokenFor(callAgent)}`)
      .send({ agentPhone: ROUTING, customerPhone: SEEKER_PHONE });
    expect(gone.status).toBe(404);

    const unanswered = await request(app.getHttpServer())
      .post(`/calls/${placed.body.callRecordId}/outcome`)
      .set('Authorization', `Bearer ${tokenFor(callAgent)}`)
      .send({ agentOutcome: 'interested' });
    expect(unanswered.status).toBe(400);

    await prisma.callRecord.update({
      where: { id: placed.body.callRecordId },
      data: { answered: true },
    });
    const other = await request(app.getHttpServer())
      .post(`/calls/${placed.body.callRecordId}/outcome`)
      .set('Authorization', `Bearer ${tokenFor(otherAgent)}`)
      .send({ agentOutcome: 'interested' });
    expect(other.status).toBe(403);

    const recorded = await request(app.getHttpServer())
      .post(`/calls/${placed.body.callRecordId}/outcome`)
      .set('Authorization', `Bearer ${tokenFor(callAgent)}`)
      .send({ agentOutcome: 'interested', reason: 'Wants a day shift' });
    expect(recorded.status).toBe(201);
    expect(recorded.body).toEqual({ callRecordId: placed.body.callRecordId, agentOutcome: 'interested' });
  }, 120000);

  it('lets the CEO place a call without an Available attendance day (he has none)', async () => {
    const ceo = await makeStaff('ceo');
    await request(app.getHttpServer())
      .put(`/staff/${ceo.id}/call-routing-phone`)
      .set('Authorization', `Bearer ${tokenFor(ceo)}`)
      .send({ phone: '+919800077711' })
      .expect(200);
    const seeker = await prisma.jobSeeker.create({
      data: {
        code: `JS-CEO-${Date.now()}`,
        name: 'CEO Call Candidate',
        phone: '+919800066655',
        trades: { create: { trade: 'Electrician', isPrimary: true } },
        minSalary: 1000000,
        maxSalary: 2000000,
        preferredCallWindowStart: '10:00',
        preferredCallWindowEnd: '18:00',
        status: 'active',
      },
    });
    seekerIds.push(seeker.id);
    await prisma.consent.create({
      data: {
        subjectType: 'job_seeker',
        subjectId: seeker.id,
        purpose: 'call_recording',
        noticeVersion: 'click-to-call-test',
        granted: true,
        language: 'en',
        method: 'sms_link',
        grantedAt: new Date(),
      },
    });
    const placed = await request(app.getHttpServer())
      .post('/calls')
      .set('Authorization', `Bearer ${tokenFor(ceo)}`)
      .send({ subjectType: 'job_seeker', subjectId: seeker.id, purpose: 'general' });
    expect(placed.status).toBe(201);
    callIds.push(placed.body.callRecordId);
  }, 120000);
});
