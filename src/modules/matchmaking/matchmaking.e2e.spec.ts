import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'crypto';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { phoneHash } from '../call/contact-block';
import { PrismaService } from '../../common/prisma/prisma.service';
import { WHATSAPP_PROVIDER, WhatsAppProvider } from '../../common/whatsapp/whatsapp.interface';
import { SMS_PROVIDER, SmsProvider } from '../message/sms.provider';

/**
 * The matchmaker desk, server side (owner, 28 Dec 2026). Counts are read as a Team Lead, so only this spec's own records are
 * in them whatever else is in the database.
 */
describe('Matchmaker desk', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const suffix = randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase();
  const trade = 'Electrician';
  const staffIds: string[] = [];
  const businessIds: string[] = [];
  const vacancyIds: string[] = [];
  const seekerIds: string[] = [];
  const phones: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const texts: Array<{ to: string; text: string }> = [];
  const who: Record<string, { id: string; role: string; code: string }> = {};
  const bearer = (key: string) => `Bearer ${jwt.sign({ sub: who[key].id, role: who[key].role, code: who[key].code, email: null })}`;
  const api = () => request(app.getHttpServer());
  const get = (as: string, url: string) => api().get(url).set('Authorization', bearer(as));
  const post = (as: string, url: string, body: Record<string, unknown> = {}) => api().post(url).set('Authorization', bearer(as)).send(body);
  let n = 0;
  const phone = () => `+919${String(100000000 + Number.parseInt(suffix.slice(-6), 16) + (n += 1)).slice(-9)}`;
  const inDays = (days: number) => {
    const at = new Date(Date.now() + days * 86_400_000);
    at.setUTCHours(6, 30, 0, 0); // 12:00 noon IST
    return at.toISOString();
  };

  async function staff(key: string, role: string, extra: { teamLeadId?: string; reportsToId?: string } = {}) {
    const row = await prisma.staff.create({
      data: {
        code: `MD-${key.toUpperCase()}-${suffix}`, name: `Desk ${key}`, email: `md-${key}-${suffix.toLowerCase()}@laboura.local`,
        passwordHash: 'not-used', role, status: 'active', city: 'Bengaluru', ...extra,
      },
    });
    staffIds.push(row.id);
    who[key] = { id: row.id, role, code: row.code };
    return row;
  }

  async function shop(key: string, owner: string, openings: string[]) {
    phones[key] = phone();
    const b = await prisma.business.create({
      data: {
        code: `BZ-MD${suffix}${businessIds.length}`, name: `${key} Shop`, phone: phones[key], ownerName: 'Suresh', city: 'Bengaluru', address: '12 15th Cross',
        locality: 'Desk Area', latitude: 12.9716, longitude: 77.5946, verificationStatus: 'verified', accountAgentId: owner, leadCreatedByStaffId: owner,
        firstHireRequired: true, firstHirePaidAt: new Date(), firstHirePlan: 'starter',
      },
    });
    businessIds.push(b.id);
    ids[key] = b.id;
    for (const name of openings) {
      const v = await prisma.vacancy.create({
        data: {
          code: `VC-MD${suffix}${vacancyIds.length}`, city: 'Bengaluru', businessId: b.id, capturedByStaffId: owner, tradeSkill: trade, roleTitle: trade,
          headcount: 2, status: 'open', salaryMinPaise: 1500000, salaryMaxPaise: 1800000, salaryPeriod: 'monthly', shift: 'day', latitude: 12.9716,
          longitude: 77.5946, locality: 'Desk Area', languagesRequired: [], licencesRequired: [], interviewType: 'walk_in',
        },
      });
      vacancyIds.push(v.id);
      ids[name] = v.id;
    }
  }

  async function seeker(key: string, status: 'active' | 'consented', by: string) {
    phones[key] = phone();
    const s = await prisma.jobSeeker.create({
      data: {
        code: `JS-MD${suffix}${seekerIds.length}`, name: `${key} Person`, phone: phones[key], phoneVerified: true, city: 'Bengaluru',
        minSalary: 1500000, maxSalary: 1800000, salaryPeriod: 'monthly', preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00',
        status, dateOfBirth: new Date('1990-01-01T00:00:00.000Z'), latitude: 12.9716, longitude: 77.5946, travelDistanceKm: 20,
        shiftPreference: 'day', locality: 'Desk Area', jobType: 'full_time', registeredByStaffId: by, assignedStaffId: by,
        ...(status === 'active' ? { paymentReceivedAt: new Date() } : {}),
        trades: { create: { trade, yearsExperience: 4, isPrimary: true } },
        languages: { create: { language: 'Kannada', speaks: true, reads: true, writes: true } },
      },
    });
    seekerIds.push(s.id);
    ids[key] = s.id;
    await prisma.consent.createMany({
      data: ['job_matching', 'profile_sharing', 'call_recording'].map((purpose) => ({
        subjectType: 'job_seeker', subjectId: s.id, purpose, granted: true, noticeVersion: `md-${suffix}`, language: 'en', method: 'in_app', grantedAt: new Date(),
      })),
    });
  }

  async function call(as: string, subjectType: 'job_seeker' | 'business', subjectId: string, answered = true) {
    const row = await prisma.callRecord.create({
      data: {
        code: `CR-MD${suffix}${(n += 1)}`, provider: 'test', providerCallId: randomUUID(), direction: 'outbound', staffId: who[as].id,
        subjectType, subjectId, purpose: 'match_call', providerStatus: answered ? 'completed' : 'no_answer', answered, endedAt: new Date(),
      },
    });
    return row.id;
  }

  const outcomes = (callRecordId: string) => prisma.contactOutcome.findMany({ where: { callRecordId } });
  const interest = (vacancy: string, person: string) =>
    prisma.matchInterest.findUnique({ where: { vacancyId_jobSeekerId: { vacancyId: ids[vacancy], jobSeekerId: ids[person] } } });
  const hits = (person: string) => prisma.jobSeekerHit.count({ where: { jobSeekerId: ids[person] } });

  beforeAll(async () => {
    const sms: SmsProvider = { sendTemplate: async () => ({ messageId: `md_sms_${randomUUID()}`, status: 'sent' }) };
    const wa: WhatsAppProvider = {
      sendTemplateMessage: async (to, templateName) => ({ messageId: `md_wa_${randomUUID()}`, status: 'sent', phone: to, templateName, timestamp: new Date() }),
      sendTextMessage: async (to: string, text: string) => {
        texts.push({ to, text });
        return { messageId: `md_text_${randomUUID()}`, status: 'sent', phone: to, templateName: 'text', timestamp: new Date() };
      },
    } as WhatsAppProvider;
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(SMS_PROVIDER).useValue(sms)
      .overrideProvider(WHATSAPP_PROVIDER).useValue(wa)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);

    const mgr = await staff('mgr', 'manager');
    const tl = await staff('tl', 'team_lead', { reportsToId: mgr.id });
    const tlOther = await staff('tlOther', 'team_lead');
    const agent = await staff('agent', 'call_agent', { teamLeadId: tl.id, reportsToId: tl.id });
    await staff('agent2', 'call_agent', { teamLeadId: tlOther.id, reportsToId: tlOther.id });
    await staff('ceo', 'ceo');
    await staff('finance', 'finance');
    await staff('hr', 'hr');
    await shop('royal', agent.id, ['v1', 'v2']);
    await seeker('ravi', 'active', agent.id);
    await seeker('kumar', 'active', agent.id);
    await seeker('mani', 'consented', agent.id);
    // Ravi and Suresh have an open WhatsApp window, so the booking messages go as chat messages.
    for (const key of ['ravi', 'royal', 'mani']) {
      await prisma.whatsAppConversation.create({ data: { phone: phones[key], lastInboundAt: new Date() } });
    }
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    const subjects = [...businessIds, ...vacancyIds, ...seekerIds];
    const interviews = (await prisma.interview.findMany({ where: { jobSeekerId: { in: seekerIds } }, select: { id: true } })).map((i) => i.id);
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.statusHistory.deleteMany({ where: { subjectId: { in: [...subjects, ...interviews] } } });
    await prisma.whatsAppConversation.deleteMany({ where: { phone: { in: Object.values(phones) } } });
    await prisma.contactOutcome.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.callTask.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.vacancyMatchMark.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.matchInterest.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.candidateIntroduction.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.messageLog.deleteMany({ where: { subjectId: { in: subjects } } });
    await prisma.jobSeekerHit.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.interview.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.callRecord.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.consent.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.jobSeekerTrade.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.jobSeekerLanguage.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.vacancyInterviewSlot.deleteMany({ where: { vacancyId: { in: vacancyIds } } });
    await prisma.vacancy.deleteMany({ where: { id: { in: vacancyIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } }).catch(() => undefined);
    await app.close();
  }, 120000);

  const work = async (as: string) => {
    const rows = (await get(as, '/matches/desk/by-work').expect(200)).body.rows as Array<{ trade: string; tradeKey: string; peopleWhoFit: number; vacancies: number; saidYes: number; withHit: number }>;
    return rows.find((r) => r.trade === trade)!;
  };
  const people = async (as: string) => {
    const row = await work(as);
    return (await get(as, `/matches/desk/by-work/${encodeURIComponent(row.tradeKey)}/people`).expect(200)).body.people as Array<{
      id: string; paid99: boolean; hits: { count: number; of: number } | null; fits: Array<{ vacancyId: string; label: string }>;
    }>;
  };

  it('a person who fits two vacancies is one person, with both fits', async () => {
    expect(await work('tl')).toMatchObject({ vacancies: 2, peopleWhoFit: 3 });
    const rows = await people('tl');
    expect(rows.filter((p) => p.id === ids.ravi)).toHaveLength(1);
    expect(rows.find((p) => p.id === ids.ravi)!.fits.map((f) => f.vacancyId).sort()).toEqual([ids.v1, ids.v2].sort());
    expect(rows.find((p) => p.id === ids.mani)!.paid99).toBe(false);
  });

  it('an unrecorded match call asks the job questions in the outcome box, and saving the answers clears it: one call, one outcome row, corrected on a second save', async () => {
    const callRecordId = await call('agent', 'job_seeker', ids.ravi);
    const before = (await get('agent', '/contact-outcomes/pending').expect(200)).body.pending;
    expect(before).toMatchObject({ callRecordId, matchCall: true });
    expect(before.matchQuestions.fits.map((f: { vacancyId: string }) => f.vacancyId).filter((id: string) => vacancyIds.includes(id)).sort()).toEqual([ids.v1, ids.v2].sort());

    const body = { callRecordId, jobSeekerId: ids.ravi, next: 'ask_owner' };
    await post('agent', '/matchmaking/seeker-answers', { ...body, answers: [{ vacancyId: ids.v1, answer: 'yes' }, { vacancyId: ids.v2, answer: 'yes' }] }).expect(201);
    expect((await get('agent', '/contact-outcomes/pending').expect(200)).body.pending).toBeNull();
    expect(await outcomes(callRecordId)).toEqual([expect.objectContaining({ outcome: 'said_yes_to_job' })]);
    const summary = (await get('tl', '/matches/desk/summary').expect(200)).body;
    expect(summary.seekers).toMatchObject({ called: 1, pickedUp: 1, saidYes: 1, saidYesJobs: 2 });

    // Correction: no to the second job. That vacancy only; still the same outcome row; never a hit.
    await post('agent', '/matchmaking/seeker-answers', { ...body, answers: [{ vacancyId: ids.v1, answer: 'yes' }, { vacancyId: ids.v2, answer: 'no', reason: 'too_far' }] }).expect(201);
    expect(await outcomes(callRecordId)).toHaveLength(1);
    expect(await interest('v2', 'ravi')).toMatchObject({ status: 'closed', closedReason: 'seeker:too_far', seekerSaidAt: null });
    expect(await interest('v1', 'ravi')).toMatchObject({ status: 'open', seekerAnswer: 'yes', seekerSaidBy: who.agent.id });
    expect(await hits('ravi')).toBe(0);
    const ravi = (await people('tl')).find((p) => p.id === ids.ravi)!;
    expect(ravi.fits.map((f) => f.vacancyId).filter((id) => vacancyIds.includes(id))).toEqual([ids.v1]);
  });

  it('answers need that agent’s own answered call', async () => {
    const answers = [{ vacancyId: ids.v1, answer: 'yes' }];
    const unanswered = await call('agent', 'job_seeker', ids.kumar, false);
    await post('agent', '/matchmaking/seeker-answers', { callRecordId: unanswered, jobSeekerId: ids.kumar, answers, next: 'ask_owner' }).expect(400);
    const theirs = await call('ceo', 'job_seeker', ids.kumar);
    await post('agent', '/matchmaking/seeker-answers', { callRecordId: theirs, jobSeekerId: ids.kumar, answers, next: 'ask_owner' }).expect(403);
    expect(await interest('v1', 'kumar')).toBeNull();
  });

  it('finance and HR are refused; another team sees nothing of it; no rupee totals and no phone numbers', async () => {
    for (const as of ['finance', 'hr']) {
      await get(as, '/matches/desk/summary').expect(403);
      await get(as, '/matches/desk/by-work').expect(403);
      await get(as, '/matches/desk/side-by-side').expect(403);
      await post(as, '/matchmaking/book', {}).expect(403);
    }
    await post('tlOther', '/matchmaking/book', { vacancyId: ids.v1, jobSeekerId: ids.ravi, mode: 'in_person', startsAt: inDays(2) }).expect(404);
    await get('tlOther', `/matches/desk/by-business/${ids.royal}`).expect(404);
    for (const as of ['tl', 'mgr', 'agent']) {
      for (const url of ['/matches/desk/summary', '/matches/desk/by-work', '/matches/desk/side-by-side', '/matches/desk/by-business', `/matches/desk/by-business/${ids.royal}`, '/matches/desk/close-to-refund', '/matches/desk/interviews?tab=today']) {
        const text = JSON.stringify((await get(as, url).expect(200)).body);
        for (const number of Object.values(phones)) expect(text).not.toContain(number.slice(-10));
        expect(text).not.toMatch(/"(feePaise|amountPaise|totalPaise|revenue[A-Za-z]*)"/);
      }
    }
    // Owner, 29 Dec 2026: the CEO alone sees the job seeker's mobile number on the card; an owner's number is on no list.
    const keys = (await get('ceo', '/matches/desk/by-work').expect(200)).body.rows.map((r: { tradeKey: string }) => r.tradeKey) as string[];
    const ceoSees = (await Promise.all(keys.map(async (k) => JSON.stringify((await get('ceo', `/matches/desk/by-work/${encodeURIComponent(k)}/people`).expect(200)).body)))).join('');
    expect(ceoSees).toContain(phones.ravi.slice(-10));
    expect(ceoSees).not.toContain(phones.royal.slice(-10));
    for (const as of ['tl', 'mgr', 'agent']) {
      const theirs = (await get(as, '/matches/desk/by-work').expect(200)).body.rows.map((r: { tradeKey: string }) => r.tradeKey) as string[];
      for (const k of theirs) expect(JSON.stringify((await get(as, `/matches/desk/by-work/${encodeURIComponent(k)}/people`).expect(200)).body)).not.toContain(phones.ravi.slice(-10));
    }
  });

  it('side by side (owner, 31 Dec 2026): every open job once, and the same people and fits as the by-work lists', async () => {
    type Side = { jobs: Array<{ id: string; tradeKey: string; fit: number; openings: number }>; people: Array<{ id: string; phone?: string; fits: Array<{ vacancyId: string }> }> };
    const side = (await get('agent', '/matches/desk/side-by-side').expect(200)).body as Side;
    const works = (await get('agent', '/matches/desk/by-work').expect(200)).body.rows as Array<{ tradeKey: string; vacancies: number }>;
    expect(side.jobs.length).toBe(works.reduce((n, r) => n + r.vacancies, 0));
    expect(new Set(side.jobs.map((j) => j.id)).size).toBe(side.jobs.length);
    for (const job of side.jobs) {
      expect(side.people.filter((p) => p.fits.some((f) => f.vacancyId === job.id))).toHaveLength(job.fit);
      const list = (await get('agent', `/matches/desk/by-work/${encodeURIComponent(job.tradeKey)}/people`).expect(200)).body as { vacancies: Array<{ id: string }> };
      expect(job).toEqual({ ...list.vacancies.find((v) => v.id === job.id), tradeKey: job.tradeKey });
    }
    expect(side.people.some((p) => p.phone)).toBe(false);
    const ceo = (await get('ceo', '/matches/desk/side-by-side').expect(200)).body as Side;
    expect(ceo.people.some((p) => p.phone)).toBe(true);
  });

  it('each business row carries the same kind-of-work keys as the by-work rows', async () => {
    const keys = (await get('agent', '/matches/desk/by-work').expect(200)).body.rows.map((r: { tradeKey: string }) => r.tradeKey);
    const rows: Array<{ vacancies: Array<{ tradeKey: string }> }> = (await get('agent', '/matches/desk/by-business').expect(200)).body.rows;
    expect(rows.length).toBeGreaterThan(0);
    for (const v of rows.flatMap((r) => r.vacancies)) expect(keys).toContain(v.tradeKey);
  });

  it('owner says yes, then in person: confirmed at once, and each side gets the other’s number', async () => {
    const callRecordId = await call('agent', 'business', ids.royal);
    await post('agent', '/matchmaking/owner-answers', { callRecordId, businessId: ids.royal, answers: [{ vacancyId: ids.v1, jobSeekerId: ids.ravi, answer: 'yes' }] }).expect(201);
    expect(await interest('v1', 'ravi')).toMatchObject({ status: 'both_yes', businessSaidBy: who.agent.id });
    expect(await outcomes(callRecordId)).toHaveLength(1);

    texts.length = 0;
    const booked = (await post('agent', '/matchmaking/book', { vacancyId: ids.v1, jobSeekerId: ids.ravi, mode: 'in_person', startsAt: inDays(2) }).expect(201)).body;
    expect(booked.status).toBe('confirmed');
    expect(await prisma.interview.findUniqueOrThrow({ where: { id: booked.id } })).toMatchObject({ confirmedVia: 'call', interviewType: 'at_shop', unpaidBookingReason: null });
    expect(await interest('v1', 'ravi')).toMatchObject({ status: 'booked' });
    const sent = texts.map((t) => t.text).join('\n');
    expect(sent).toContain(phones.royal);
    expect(sent).toContain(phones.ravi);
  });

  it('booking without the ₹99 needs a reason; a phone interview sends no number to either side', async () => {
    const seekerCall = await call('agent', 'job_seeker', ids.mani);
    await post('agent', '/matchmaking/seeker-answers', { callRecordId: seekerCall, jobSeekerId: ids.mani, answers: [{ vacancyId: ids.v1, answer: 'yes' }], next: 'ask_owner' }).expect(201);
    const ownerCall = await call('agent', 'business', ids.royal);
    await post('agent', '/matchmaking/owner-answers', { callRecordId: ownerCall, businessId: ids.royal, answers: [{ vacancyId: ids.v1, jobSeekerId: ids.mani, answer: 'yes' }] }).expect(201);

    const body = { vacancyId: ids.v1, jobSeekerId: ids.mani, mode: 'phone', startsAt: inDays(3) };
    const refused = await post('agent', '/matchmaking/book', body).expect(400);
    expect(refused.body.code).toBe('UNPAID_BOOKING_REASON_REQUIRED');

    texts.length = 0;
    const booked = (await post('agent', '/matchmaking/book', { ...body, unpaidBookingReason: 'Will pay after the call' }).expect(201)).body;
    expect(booked.status).toBe('confirmed');
    expect(await prisma.auditLog.count({ where: { action: 'interview.booked_unpaid', actorId: who.agent.id, entityCode: booked.code } })).toBe(1);
    expect(texts.length).toBeGreaterThan(0);
    for (const t of texts) {
      expect(t.text).not.toContain(phones.royal.slice(-10));
      expect(t.text).not.toContain(phones.mani.slice(-10));
    }
  });

  it('a no-show is one hit and a notice, a 3-day call routine, and he stays in matching with the hit mark', async () => {
    const interview = await prisma.interview.findFirstOrThrow({ where: { jobSeekerId: ids.ravi, status: 'confirmed' } });
    await prisma.interview.update({ where: { id: interview.id }, data: { slotStartsAt: new Date(Date.now() - 3 * 3_600_000), slotEndsAt: new Date(Date.now() - 2 * 3_600_000) } });
    const callRecordId = await call('agent', 'business', ids.royal);
    await prisma.callTask.deleteMany({ where: { subjectId: ids.ravi } });
    const body = { note: 'Owner said he did not come', callRecordId };
    const first = (await post('agent', `/matchmaking/interviews/${interview.id}/no-show`, body).expect(201)).body;
    expect(first).toMatchObject({ hitCount: 1, noticeStatus: 'sent' });
    await post('agent', `/matchmaking/interviews/${interview.id}/no-show`, body).expect(201);
    expect(await hits('ravi')).toBe(1);
    expect(await prisma.callTask.count({ where: { subjectId: ids.ravi, kind: 'callback', status: 'open' } })).toBe(3);
    const ravi = (await people('tl')).find((p) => p.id === ids.ravi)!;
    expect(ravi.hits).toMatchObject({ count: 1, of: 3 });
    expect((await work('tl')).withHit).toBe(1);
  });

  it('another team gets 404 on every desk record by id', async () => {
    const interview = await prisma.interview.findFirstOrThrow({ where: { jobSeekerId: ids.ravi } });
    const hit = await prisma.jobSeekerHit.findFirstOrThrow({ where: { jobSeekerId: ids.ravi } });
    const callRecordId = await call('agent', 'job_seeker', ids.ravi, false);
    // A Team Lead of another team has none of these records.
    const tradeKey = 'electrician';
    const people = await get('tlOther', `/matches/desk/by-work/${tradeKey}/people`);
    // desk scope peopleOfWork: another team is 404
    expect(people.status === 404 || !JSON.stringify(people.body).includes(ids.ravi)).toBe(true);
    // desk scope business: another team is 404
    await get('tlOther', `/matches/desk/by-business/${ids.royal}`).expect(404);
    // desk scope callQuestions: another team is 404
    await get('tlOther', `/matchmaking/call-questions/${callRecordId}`).expect(404);
    // desk scope arrived: another team is 404
    await post('tlOther', `/matchmaking/interviews/${interview.id}/arrived`).expect(404);
    // desk scope noShow: another team is 404
    await post('tlOther', `/matchmaking/interviews/${interview.id}/no-show`).expect(404);
    // desk scope opinion: another team is 404
    await post('tlOther', `/matchmaking/interviews/${interview.id}/opinion`, { side: 'seeker', rating: 'ok' }).expect(404);
    // desk scope followUpMessage: another team is 404
    await post('tlOther', `/matchmaking/hits/${hit.id}/follow-up-message`).expect(404);
  });

  it('a banned person is on no desk list and cannot be answered for or booked', async () => {
    await prisma.jobSeeker.update({ where: { id: ids.ravi }, data: { status: 'banned' } });
    expect((await people('tl')).map((p) => p.id)).not.toContain(ids.ravi);
    for (const url of [`/matches/desk/by-business/${ids.royal}`, '/matches/desk/interviews?tab=noshows', '/matches/desk/interviews?tab=waiting']) {
      expect(JSON.stringify((await get('tl', url).expect(200)).body)).not.toContain(ids.ravi);
    }
    await post('agent', '/matchmaking/book', { vacancyId: ids.v1, jobSeekerId: ids.ravi, mode: 'in_person', startsAt: inDays(4) }).expect(404);
    const callRecordId = await call('agent', 'job_seeker', ids.ravi);
    await post('agent', '/matchmaking/seeker-answers', { callRecordId, jobSeekerId: ids.ravi, answers: [{ vacancyId: ids.v1, answer: 'yes' }], next: 'ask_owner' }).expect(404);
  });

  /** A person who is too far (about 3.7 km, goes 3 km) or asks ₹2,000 more than the vacancy's top pay. */
  async function mismatched(key: string, gap: 'far' | 'pay') {
    await seeker(key, 'active', who.agent.id);
    await prisma.jobSeeker.update({
      where: { id: ids[key] },
      data: gap === 'far' ? { latitude: 13.0049, travelDistanceKm: 3 } : { minSalary: 2000000, maxSalary: 2200000 },
    });
  }
  const seekerYes = async (key: string) => post('agent', '/matchmaking/seeker-answers', {
    callRecordId: await call('agent', 'job_seeker', ids[key]), jobSeekerId: ids[key], answers: [{ vacancyId: ids.v2, answer: 'yes' }], next: 'ask_owner',
  }).expect(201);
  const ownerYes = async (key: string) => post('agent', '/matchmaking/owner-answers', {
    callRecordId: await call('agent', 'business', ids.royal), businessId: ids.royal, answers: [{ vacancyId: ids.v2, jobSeekerId: ids[key], answer: 'yes' }],
  }).expect(201);
  const bookV2 = (key: string) => post('agent', '/matchmaking/book', { vacancyId: ids.v2, jobSeekerId: ids[key], mode: 'in_person', startsAt: inDays(5) });

  it.each([['far', 'tooFar'], ['pay', 'lowPay']] as const)('both said yes: a %s gap is shown as a warning and does not block the booking', async (gap, key) => {
    await mismatched(key, gap);
    await seekerYes(key);
    const refused = await bookV2(key).expect(400);
    expect(refused.body.message).toBe('The job seeker does not pass current matching rules for this vacancy');
    await ownerYes(key);
    const desk = (await get('tl', `/matches/desk/by-business/${ids.royal}`).expect(200)).body;
    const waiting = desk.vacancies.find((v: { id: string }) => v.id === ids.v2).bothSaidYes.find((p: { jobSeeker: { id: string } }) => p.jobSeeker.id === ids[key]);
    expect(waiting.gap).toMatchObject(gap === 'far' ? { limitKm: 3, payGapPaise: 0 } : { kmOverLimit: 0, payGapPaise: 200000 });

    const booked = (await bookV2(key).expect(201)).body;
    const row = await prisma.interview.findUniqueOrThrow({ where: { id: booked.id } });
    expect(row.suitabilitySnapshot).toMatchObject({ distance: { passed: gap !== 'far' }, salary: { passed: gap !== 'pay' } });
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'interview.booked_with_gap', entityCode: booked.code } });
    expect(audit.after).toMatchObject(gap === 'far' ? { payGapPaise: 0 } : { kmOverLimit: 0, payGapPaise: 200000 });
    if (gap === 'far') expect((audit.after as { kmOverLimit: number }).kmOverLimit).toBeGreaterThan(0);
  });

  it('only the owner said yes: a person who is too far is still refused', async () => {
    await mismatched('oneSide', 'far');
    await ownerYes('oneSide');
    const refused = await bookV2('oneSide').expect(400);
    expect(refused.body.message).toBe('The job seeker does not pass current matching rules for this vacancy');
    expect(await prisma.interview.count({ where: { jobSeekerId: ids.oneSide } })).toBe(0);
  });

  it.each([
    ['noPin', 'place'],
    ['noPay', null],
  ] as const)('both said yes: %s does not block the booking and is warned about', async (key, distanceUnknown) => {
    await seeker(key, 'active', who.agent.id);
    if (key === 'noPin') await prisma.jobSeeker.update({ where: { id: ids[key] }, data: { latitude: null, longitude: null } });
    const payNotSet = key === 'noPay';
    if (payNotSet) await prisma.vacancy.update({ where: { id: ids.v2 }, data: { salaryMinPaise: null, salaryMaxPaise: null } });
    try {
      await ownerYes(key);
      const refused = await bookV2(key).expect(400);
      expect(refused.body.message).toBe('The job seeker does not pass current matching rules for this vacancy');
      await seekerYes(key);
      const desk = (await get('tl', `/matches/desk/by-business/${ids.royal}`).expect(200)).body;
      const waiting = desk.vacancies.find((v: { id: string }) => v.id === ids.v2).bothSaidYes.find((p: { jobSeeker: { id: string } }) => p.jobSeeker.id === ids[key]);
      expect(waiting.gap).toMatchObject({ distanceUnknown, payNotSet, kmOverLimit: 0, payGapPaise: 0 });

      const booked = (await bookV2(key).expect(201)).body;
      const row = await prisma.interview.findUniqueOrThrow({ where: { id: booked.id } });
      expect(row.suitabilitySnapshot).toMatchObject({ distance: { passed: distanceUnknown === null }, salary: { passed: !payNotSet } });
      const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'interview.booked_with_gap', entityCode: booked.code } });
      expect(audit.after).toMatchObject({ distanceUnknown, payNotSet });
    } finally {
      if (payNotSet) await prisma.vacancy.update({ where: { id: ids.v2 }, data: { salaryMinPaise: 1500000, salaryMaxPaise: 1800000 } });
    }
  });

  it('never asked how far he travels: counts as 20 km, so he matches and books without a warning (owner, 1 Jan 2027)', async () => {
    await seeker('noTravel', 'active', who.agent.id);
    await prisma.jobSeeker.update({ where: { id: ids.noTravel }, data: { travelDistanceKm: null, latitude: 13.0049 } });
    await ownerYes('noTravel');
    await seekerYes('noTravel');
    const desk = (await get('tl', `/matches/desk/by-business/${ids.royal}`).expect(200)).body;
    const waiting = desk.vacancies.find((v: { id: string }) => v.id === ids.v2).bothSaidYes.find((p: { jobSeeker: { id: string } }) => p.jobSeeker.id === ids.noTravel);
    expect(waiting.gap).toBeNull();
    await bookV2('noTravel').expect(201);
  });

  describe('manual link (owner, 28 Dec 2026)', () => {
    const link = (as: string, vacancy: string, person: string) => post(as, '/matchmaking/manual-link', { vacancyId: ids[vacancy], jobSeekerId: ids[person] });
    const person = async (key: string, data: Record<string, unknown> = {}) => {
      await seeker(key, 'active', who.agent.id);
      if (Object.keys(data).length) await prisma.jobSeeker.update({ where: { id: ids[key] }, data });
    };

    beforeAll(async () => {
      await shop('linkshop', who.agent.id, ['l1', 'l2', 'lclosed', 'lfilled']);
      await prisma.vacancy.update({ where: { id: ids.lclosed }, data: { status: 'closed' } });
      await prisma.vacancy.update({ where: { id: ids.lfilled }, data: { headcount: 1 } });
    }, 60000);

    it('only the CEO and call agents: Team Lead, Manager, HR and Finance are refused', async () => {
      await person('roles');
      for (const as of ['tl', 'mgr', 'hr', 'finance']) {
        await link(as, 'l1', 'roles').expect(403);
        await get(as, '/matchmaking/manual-link/vacancies?q=linkshop').expect(403);
        await get(as, '/matchmaking/manual-link/job-seekers?q=roles').expect(403);
        // manual link preview: only the CEO and call agents
        await get(as, `/matchmaking/manual-link/preview?vacancyId=${ids.l1}&jobSeekerId=${ids.roles}`).expect(403);
      }
      expect(await interest('l1', 'roles')).toBeNull();
      await link('ceo', 'l1', 'roles').expect(201);
      await link('agent', 'l2', 'roles').expect(201);
    });

    it('a person who does not fit (other work, far, pay gap) is linked with warnings, shows as both said yes and is booked', async () => {
      await person('misfit', { latitude: 13.1, travelDistanceKm: 2, minSalary: 3000000, maxSalary: 3200000 });
      await prisma.jobSeekerTrade.updateMany({ where: { jobSeekerId: ids.misfit }, data: { trade: 'Cook' } });
      await prisma.vacancyMatchMark.create({
        data: { vacancyId: ids.l1, jobSeekerId: ids.misfit, kind: 'not_for_job', reason: 'too_far', staffId: who.agent.id, liveKey: `${ids.l1}|${ids.misfit}|not_for_job` },
      });
      const preview = (await get('agent', `/matchmaking/manual-link/preview?vacancyId=${ids.l1}&jobSeekerId=${ids.misfit}`).expect(200)).body;
      expect(preview.warnings.map((w: { code: string }) => w.code)).toEqual(['trade', 'distance', 'pay']);
      const found = (await get('agent', '/matchmaking/manual-link/job-seekers?q=misfit').expect(200)).body.rows;
      expect(found.map((r: { id: string }) => r.id)).toContain(ids.misfit);
      expect(JSON.stringify(found)).not.toContain(phones.misfit);

      const linked = (await link('agent', 'l1', 'misfit').expect(201)).body;
      expect(linked).toMatchObject({ vacancyId: ids.l1, jobSeeker: { id: ids.misfit, paid99: expect.any(Boolean) } });
      expect(await interest('l1', 'misfit')).toMatchObject({
        status: 'both_yes', seekerAnswer: 'yes', businessAnswer: 'yes', source: 'manual_link', linkedByStaffId: who.agent.id,
        seekerSaidBy: who.agent.id, businessSaidBy: who.agent.id, linkedAt: expect.any(Date), seekerSaidAt: expect.any(Date), businessSaidAt: expect.any(Date),
      });
      expect(await prisma.vacancyMatchMark.count({ where: { jobSeekerId: ids.misfit, liftedAt: null } })).toBe(0);
      const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'matchmaking.manual_link', actorId: who.agent.id }, orderBy: { createdAt: 'desc' } });
      expect(audit.after).toMatchObject({ source: 'manual_link' });
      expect(JSON.stringify(audit)).not.toContain(phones.misfit);
      const desk = (await get('agent', `/matches/desk/by-business/${ids.linkshop}`).expect(200)).body;
      const v = desk.vacancies.find((x: { id: string }) => x.id === ids.l1);
      expect(v.bothSaidYes.map((p: { jobSeeker: { id: string } }) => p.jobSeeker.id)).toContain(ids.misfit);

      const booked = (await post('agent', '/matchmaking/book', { vacancyId: ids.l1, jobSeekerId: ids.misfit, mode: 'phone', startsAt: inDays(3) }).expect(201)).body;
      const row = await prisma.interview.findUniqueOrThrow({ where: { id: booked.id } });
      expect(row).toMatchObject({ status: 'confirmed', confirmedVia: 'manual_link', matchInterestId: linked.matchInterestId });
      expect(row.suitabilitySnapshot).toMatchObject({ distance: { passed: false }, salary: { passed: false } });
      expect((await interest('l1', 'misfit'))!.status).toBe('booked');
      expect(await hits('misfit')).toBe(0);

      const again = await link('agent', 'l1', 'misfit').expect(409);
      expect(again.body.message).toBe('He is already booked for this vacancy');
    });

    it('banned, do not call, wrong number, a closed vacancy and a filled vacancy are refused', async () => {
      await person('barred', { status: 'banned' });
      expect((await link('ceo', 'l2', 'barred').expect(409)).body.message).toBe('This person is banned and cannot be linked');
      expect((await get('ceo', '/matchmaking/manual-link/job-seekers?q=barred').expect(200)).body.rows).toEqual([]);
      for (const kind of ['do_not_call', 'wrong_number']) {
        const key = `block_${kind}`;
        await person(key);
        await prisma.contactBlock.create({
          data: { subjectType: 'job_seeker', subjectId: ids[key], kind, phoneHash: phoneHash(phones[key]), liveKey: `job_seeker|${ids[key]}|${kind}`, byStaffId: who.agent.id },
        });
        await link('agent', 'l2', key).expect(409);
        expect(await interest('l2', key)).toBeNull();
      }
      await person('shut');
      expect((await link('agent', 'lclosed', 'shut').expect(409)).body.message).toBe('This vacancy is closed or filled');
      await person('taker');
      const filledBy = (await link('agent', 'lfilled', 'taker').expect(201)).body;
      const taken = (await post('agent', '/matchmaking/book', { vacancyId: ids.lfilled, jobSeekerId: ids.taker, mode: 'phone', startsAt: inDays(3) }).expect(201)).body;
      expect(filledBy.matchInterestId).toBeTruthy();
      await prisma.placement.create({
        data: {
          code: `PL-MD${suffix}`, interviewId: taken.id, vacancyId: ids.lfilled, businessId: ids.linkshop, jobSeekerId: ids.taker,
          status: 'confirmed', placementFee: 0, gstAmount: 0,
        },
      });
      expect((await link('agent', 'lfilled', 'shut').expect(409)).body.message).toBe('This vacancy is closed or filled');
      expect((await get('agent', `/matchmaking/manual-link/vacancies?q=VC-MD${suffix}`).expect(200)).body.rows.map((r: { id: string }) => r.id))
        .toEqual(expect.not.arrayContaining([ids.lclosed, ids.lfilled]));
      await prisma.placement.deleteMany({ where: { interviewId: taken.id } });
      await prisma.contactBlock.deleteMany({ where: { byStaffId: who.agent.id } });
    });

    it('a later "no" ends the link: the normal matching rules apply again', async () => {
      await person('undo', { latitude: 13.1, travelDistanceKm: 2 });
      await link('agent', 'l2', 'undo').expect(201);
      const callRecordId = await call('agent', 'job_seeker', ids.undo);
      await post('agent', '/matchmaking/seeker-answers', { callRecordId, jobSeekerId: ids.undo, answers: [{ vacancyId: ids.l2, answer: 'no', reason: 'too_far' }], next: 'ask_owner' }).expect(201);
      expect(await interest('l2', 'undo')).toMatchObject({ status: 'closed', source: null });
      await post('agent', '/matchmaking/book', { vacancyId: ids.l2, jobSeekerId: ids.undo, mode: 'phone', startsAt: inDays(3) }).expect(400);
    });
  });
});
