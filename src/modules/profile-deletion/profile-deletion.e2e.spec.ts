import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { enrolledLogin } from '../../test-support/enrolled-login-spec';

/**
 * "Delete profile" / "Ask to delete" (owner, 26 Dec 2026), end to end against the real database: who may delete, the
 * request queue, the one blocker check, and that nothing readable is left in the chat and call rows afterwards.
 */
describe('Delete profile and Ask to delete', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let ceoToken: string;
  let mgrToken: string;
  let caToken: string;
  let faToken: string;
  let callAgentId: string;

  const stamp = Date.now();
  const digits = String(stamp).slice(-8);
  const password = 'Password123!Secure';
  const staffIds: string[] = [];
  const seekerIds: string[] = [];
  const businessIds: string[] = [];
  const vacancyIds: string[] = [];
  const placementIds: string[] = [];
  const conversationIds: string[] = [];
  const callIds: string[] = [];
  let n = 0;

  const server = () => app.getHttpServer();
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function seeker(extra: Record<string, unknown> = {}) {
    n += 1;
    const js = await prisma.jobSeeker.create({
      data: {
        code: `JS-DEL-${stamp}-${n}`, name: `Delete Test ${n}`, phone: `9${String(n).padStart(2, '0')}${digits}`.slice(0, 10), phoneVerified: true,
        minSalary: 1800000, maxSalary: 2400000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '18:00',
        city: 'Bengaluru', status: 'active', ...extra,
      },
    });
    seekerIds.push(js.id);
    return js;
  }

  async function business(extra: Record<string, unknown> = {}) {
    n += 1;
    const bz = await prisma.business.create({
      data: { code: `BZ-DEL-${stamp}-${n}`, name: `Delete Biz ${n}`, phone: `8${String(n).padStart(2, '0')}${digits}`.slice(0, 10), phoneVerified: true, city: 'Bengaluru', ...extra },
    });
    businessIds.push(bz.id);
    return bz;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    const passwordHash = await bcrypt.hash(password, 10);
    const make = async (role: string, tag: string) => {
      const s = await prisma.staff.create({
        data: { code: `${tag}-DEL-${stamp}`, name: `${tag} Delete Test`, email: `${tag.toLowerCase()}_del_${stamp}@laboura.local`, passwordHash, role, city: 'Bengaluru' },
      });
      staffIds.push(s.id);
      return s;
    };
    const ceo = await make('ceo', 'CEO');
    const mgr = await make('manager', 'MGR');
    const ca = await make('call_agent', 'CA');
    const fa = await make('field_agent', 'FA');
    callAgentId = ca.id;
    const login = async (email: string | null) => (await enrolledLogin(server(), { email, password })).body.accessToken as string;
    ceoToken = await login(ceo.email);
    mgrToken = await login(mgr.email);
    caToken = await login(ca.email);
    faToken = await login(fa.email);
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.profileDeletionRequest.deleteMany({ where: { requestedByStaffId: { in: staffIds } } }).catch(() => {});
      await prisma.whatsAppConversation.deleteMany({ where: { id: { in: conversationIds } } }).catch(() => {});
      await prisma.callRecord.deleteMany({ where: { id: { in: callIds } } }).catch(() => {});
      await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } }).catch(() => {});
      await prisma.placement.deleteMany({ where: { id: { in: placementIds } } }).catch(() => {});
      await prisma.vacancy.deleteMany({ where: { id: { in: vacancyIds } } }).catch(() => {});
      await prisma.payment.deleteMany({ where: { OR: [{ jobSeekerId: { in: seekerIds } }, { businessId: { in: businessIds } }] } }).catch(() => {});
      await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } }).catch(() => {});
      await prisma.business.deleteMany({ where: { id: { in: businessIds } } }).catch(() => {});
      await prisma.staff.deleteMany({ where: { id: { in: staffIds } } }).catch(() => {});
    }
    if (app) await app.close();
  });

  describe('who may delete', () => {
    it('a call agent and a field agent cannot erase directly (403); the CEO can (201)', async () => {
      const js = await seeker();
      const bz = await business();
      for (const token of [caToken, faToken]) {
        expect((await request(server()).post(`/job-seekers/${js.id}/erase`).set(as(token))).status).toBe(403);
        expect((await request(server()).post(`/businesses/${bz.id}/erase`).set(as(token))).status).toBe(403);
      }
      expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: js.id } })).anonymisedAt).toBeNull();
      expect((await request(server()).post(`/job-seekers/${js.id}/erase`).set(as(ceoToken))).status).toBe(201);
      expect((await request(server()).post(`/businesses/${bz.id}/erase`).set(as(mgrToken))).status).toBe(201);
      expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: js.id } })).anonymisedAt).not.toBeNull();
    });

    it('the CEO and a Manager cannot ASK (they delete directly); only the CEO sees the queue', async () => {
      const js = await seeker();
      const body = { reason: 'does_not_want_job' };
      expect((await request(server()).post(`/job-seekers/${js.id}/delete-request`).set(as(ceoToken)).send(body)).status).toBe(403);
      expect((await request(server()).post(`/job-seekers/${js.id}/delete-request`).set(as(mgrToken)).send(body)).status).toBe(403);
      expect((await request(server()).get('/profile-deletions').set(as(caToken))).status).toBe(403);
      expect((await request(server()).post('/profile-deletions/x/approve').set(as(caToken))).status).toBe(403);
      expect((await request(server()).post('/profile-deletions/x/decline').set(as(faToken)).send({ note: 'no' })).status).toBe(403);
      expect((await request(server()).get('/profile-deletions').set(as(ceoToken))).status).toBe(200);
    });
  });

  describe('the one blocker check', () => {
    it('lists every reason in plain words and blocks the direct erase with 409 ERASE_BLOCKED; nothing is wiped', async () => {
      const js = await seeker({ status: 'active' });
      const bz = await business();
      const vac = await prisma.vacancy.create({ data: { code: `VC-DEL-${stamp}`, businessId: bz.id, tradeSkill: 'Electrician', salaryMinPaise: 2200000, status: 'open', city: 'Bengaluru' } });
      vacancyIds.push(vac.id);
      const pl = await prisma.placement.create({
        data: { code: `PL-DEL-${stamp}`, vacancyId: vac.id, jobSeekerId: js.id, businessId: bz.id, agreedSalary: 2200000, placementFee: 1100000, gstAmount: 198000, status: 'active', joinedDate: new Date(), city: 'Bengaluru' },
      });
      placementIds.push(pl.id);
      await prisma.payment.create({
        data: { code: `PAY-DEL-${stamp}`, amount: 49900, type: 'activation', status: 'pending', subjectType: 'job_seeker', subjectId: js.id, jobSeekerId: js.id, city: 'Bengaluru' },
      });

      const check = await request(server()).get(`/job-seekers/${js.id}/erase-check`).set(as(caToken));
      expect(check.status).toBe(200);
      expect(check.body.blocked).toBe(true);
      expect(check.body.code).toBe(js.code);
      expect(check.body.mode).toBe('ask');
      expect(check.body.reasons.map((r: { code: string }) => r.code)).toEqual(expect.arrayContaining(['live_placement', 'money_pending']));
      for (const r of check.body.reasons as Array<{ text: string }>) expect(r.text).toMatch(/[a-z]/);

      const blocked = await request(server()).post(`/job-seekers/${js.id}/erase`).set(as(ceoToken));
      expect(blocked.status).toBe(409);
      // (The deployed app wraps the body in `details` through GlobalExceptionFilter; this test app has no filter.)
      const detail = blocked.body.details ?? blocked.body;
      expect(detail.code).toBe('ERASE_BLOCKED');
      expect(detail.reasons.length).toBeGreaterThanOrEqual(2);
      expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: js.id } })).name).toBe(js.name);

      const bizCheck = await request(server()).get(`/businesses/${bz.id}/erase-check`).set(as(ceoToken));
      expect(bizCheck.body.reasons.map((r: { code: string }) => r.code)).toEqual(expect.arrayContaining(['open_vacancy', 'live_placement']));
      expect((await request(server()).post(`/businesses/${bz.id}/erase`).set(as(ceoToken))).status).toBe(409);
    });

    it('a paid job seeker whose refund guarantee is running is blocked (default until the lawyer and CA decide)', async () => {
      const now = new Date();
      const js = await seeker({ paymentReceivedAt: now, guaranteeStartsAt: now });
      const check = await request(server()).get(`/job-seekers/${js.id}/erase-check`).set(as(ceoToken));
      expect(check.body.reasons.map((r: { code: string }) => r.code)).toContain('guarantee_running');
      expect((await request(server()).post(`/job-seekers/${js.id}/erase`).set(as(ceoToken))).status).toBe(409);
    });
  });

  describe('Ask to delete: the CEO queue', () => {
    it('needs a reason from the list; "other" needs a note; a phone number in the note is refused', async () => {
      const js = await seeker();
      const ask = (body: Record<string, unknown>) => request(server()).post(`/job-seekers/${js.id}/delete-request`).set(as(caToken)).send(body);
      expect((await ask({})).status).toBe(400);
      expect((await ask({ reason: 'because' })).status).toBe(400);
      expect((await ask({ reason: 'other' })).status).toBe(400);
      expect((await ask({ reason: 'other', note: 'call me on 98765 43210' })).status).toBe(400);
      expect(await prisma.profileDeletionRequest.count({ where: { subjectId: js.id } })).toBe(0);
    });

    it('asks once per profile, shows it to the CEO with the code, approves it (erase runs) and audits with codes only', async () => {
      const js = await seeker();
      const ask = await request(server()).post(`/job-seekers/${js.id}/delete-request`).set(as(caToken)).send({ reason: 'does_not_want_job', note: 'Said no job needed' });
      expect(ask.status).toBe(200);
      expect(ask.body.alreadyAsked).toBe(false);
      const again = await request(server()).post(`/job-seekers/${js.id}/delete-request`).set(as(faToken)).send({ reason: 'other', note: 'second ask' });
      expect(again.body.alreadyAsked).toBe(true);
      expect(again.body.id).toBe(ask.body.id);

      const queue = await request(server()).get('/profile-deletions').set(as(ceoToken));
      const row = (queue.body.rows as Array<Record<string, unknown>>).find((r) => r.id === ask.body.id)!;
      expect(row).toMatchObject({ code: js.code, kind: 'job_seeker', reason: 'does_not_want_job', status: 'open', erased: false });
      expect(JSON.stringify(row)).not.toContain(js.name);
      expect(JSON.stringify(row)).not.toContain(js.phone);

      const approved = await request(server()).post(`/profile-deletions/${ask.body.id}/approve`).set(as(ceoToken));
      expect(approved.status).toBe(200);
      expect(approved.body.status).toBe('approved');
      const after = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: js.id } });
      expect(after.anonymisedAt).not.toBeNull();
      expect(after.name).toBe('Anonymised');
      expect((await request(server()).post(`/profile-deletions/${ask.body.id}/approve`).set(as(ceoToken))).status).toBe(409);

      const audits = await prisma.auditLog.findMany({ where: { entityCode: js.code, action: { startsWith: 'profile_deletion.' } } });
      expect(audits.map((a) => a.action).sort()).toEqual(['profile_deletion.approved', 'profile_deletion.requested']);
      for (const a of audits) {
        const text = JSON.stringify(a);
        expect(text).not.toContain(js.name);
        expect(text).not.toContain(js.phone);
        expect(text).not.toContain('Said no job needed');
      }
      expect(await prisma.auditLog.count({ where: { entityCode: js.code, action: 'dpdp.erasure_requested' } })).toBe(1);
    });

    it('approving a blocked profile is refused with every reason and the request stays open; declining needs a reason', async () => {
      const js = await seeker();
      await prisma.payment.create({
        data: { code: `PAY-DELQ-${stamp}`, amount: 49900, type: 'activation', status: 'approved', subjectType: 'job_seeker', subjectId: js.id, jobSeekerId: js.id, city: 'Bengaluru' },
      });
      const ask = await request(server()).post(`/job-seekers/${js.id}/delete-request`).set(as(caToken)).send({ reason: 'wrong_or_duplicate' });
      const queue = await request(server()).get('/profile-deletions').set(as(ceoToken));
      const row = (queue.body.rows as Array<{ id: string; blockers: Array<{ code: string }> }>).find((r) => r.id === ask.body.id)!;
      expect(row.blockers.map((b) => b.code)).toContain('money_pending');

      const refused = await request(server()).post(`/profile-deletions/${ask.body.id}/approve`).set(as(ceoToken));
      expect(refused.status).toBe(409);
      expect((refused.body.details ?? refused.body).code).toBe('ERASE_BLOCKED');
      expect((await prisma.profileDeletionRequest.findUniqueOrThrow({ where: { id: ask.body.id } })).status).toBe('open');
      expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: js.id } })).anonymisedAt).toBeNull();

      expect((await request(server()).post(`/profile-deletions/${ask.body.id}/decline`).set(as(ceoToken)).send({})).status).toBe(400);
      const declined = await request(server()).post(`/profile-deletions/${ask.body.id}/decline`).set(as(ceoToken)).send({ note: 'Payment still open' });
      expect(declined.status).toBe(200);
      expect((await prisma.profileDeletionRequest.findUniqueOrThrow({ where: { id: ask.body.id } })).status).toBe('declined');
      expect(await prisma.auditLog.count({ where: { entityCode: js.code, action: 'profile_deletion.declined' } })).toBe(1);
      // A declined profile can be asked about again.
      const second = await request(server()).post(`/job-seekers/${js.id}/delete-request`).set(as(caToken)).send({ reason: 'asked_us_to_delete' });
      expect(second.body.alreadyAsked).toBe(false);
    });

    it('a business can be asked about too', async () => {
      const bz = await business();
      const ask = await request(server()).post(`/businesses/${bz.id}/delete-request`).set(as(caToken)).send({ reason: 'asked_us_to_delete' });
      expect(ask.status).toBe(200);
      expect((await request(server()).post(`/profile-deletions/${ask.body.id}/approve`).set(as(ceoToken))).status).toBe(200);
      expect((await prisma.business.findUniqueOrThrow({ where: { id: bz.id } })).anonymisedAt).not.toBeNull();
    });
  });

  describe('after the delete', () => {
    it('no number or name stays readable in the chat thread or the call rows; payments and the code stay', async () => {
      const js = await seeker();
      const chatPhone = `+91${js.phone.slice(-10)}`;
      const chat = await prisma.whatsAppConversation.create({
        data: { phone: chatPhone, profileName: 'Delete Test Person', subjectType: 'job_seeker', subjectId: js.id, lastMessagePreview: 'hello there', labels: ['paid'], botAnswers: { name: 'Delete Test Person' } },
      });
      conversationIds.push(chat.id);
      await prisma.whatsAppMessage.create({ data: { conversationId: chat.id, direction: 'in', kind: 'text', body: 'my number is on this thread', status: 'received' } });
      // A not-yet-matched chat on the same number is the same person's chat.
      const call = await prisma.callRecord.create({
        data: { code: `CL-DEL-${stamp}`, provider: 'test', providerCallId: `del-${stamp}`, providerStatus: 'completed', subjectType: 'job_seeker', subjectId: js.id, dialledPhoneEncrypted: 'v1:abc', dialledPhoneLast4: js.phone.slice(-4), staffId: callAgentId },
      });
      callIds.push(call.id);
      await prisma.payment.create({
        data: { code: `PAY-DELP-${stamp}`, amount: 49900, type: 'activation', status: 'completed', subjectType: 'job_seeker', subjectId: js.id, jobSeekerId: js.id, city: 'Bengaluru' },
      });

      expect((await request(server()).post(`/job-seekers/${js.id}/erase`).set(as(ceoToken))).status).toBe(201);

      const thread = await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: chat.id }, include: { messages: true } });
      expect(thread.phone).toBe(`anon:${chat.id}`);
      expect(thread.profileName).toBeNull();
      expect(thread.lastMessagePreview).toBeNull();
      expect(thread.botAnswers).toBeNull();
      expect(thread.labels).toEqual([]);
      expect(thread.status).toBe('closed');
      expect(thread.messages.every((m) => m.body === null)).toBe(true);
      const callRow = await prisma.callRecord.findUniqueOrThrow({ where: { id: call.id } });
      expect(callRow.dialledPhoneEncrypted).toBeNull();
      expect(callRow.dialledPhoneLast4).toBeNull();

      const kept = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: js.id } });
      expect(kept.code).toBe(js.code);
      expect(await prisma.payment.count({ where: { jobSeekerId: js.id, status: 'completed' } })).toBe(1);
      // The number is free again: a new chat on it opens as a new lead.
      expect(await prisma.whatsAppConversation.count({ where: { phone: chatPhone } })).toBe(0);
    });

    it('the erased person is out of search and the lists (anonymisedAt filters)', async () => {
      const js = await seeker({ name: `Gone Person ${stamp}` });
      const inMatches = async () => {
        const res = await request(server()).get('/matches/job-seekers').query({ hasMatches: 'false', pageSize: '200' }).set(as(ceoToken));
        expect(res.status).toBe(200);
        return JSON.stringify(res.body).includes(js.code);
      };
      await request(server()).post(`/job-seekers/${js.id}/erase`).set(as(ceoToken)).expect(201);
      // Matches only lists people who are not erased (matches.service: anonymisedAt null), so an erased profile is never there.
      expect(await inMatches()).toBe(false);
      const search = await request(server()).get(`/search?q=${encodeURIComponent(js.code)}`).set(as(caToken));
      expect(search.status).toBe(200);
      expect(search.body.results).toEqual([]);
      expect(search.body.counts.all).toBe(0);
      const list = await request(server()).get('/ceo/job-seekers').query({ search: js.code }).set(as(ceoToken));
      expect(list.status).toBe(200);
      expect((list.body.rows as Array<{ code: string }>).map((r) => r.code)).not.toContain(js.code);
    });
  });
});
