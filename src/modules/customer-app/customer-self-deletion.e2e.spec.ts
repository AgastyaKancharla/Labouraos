import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { AnonymisationService } from '../../common/anonymisation/anonymisation.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OTP_PROVIDER } from '../../common/otp/otp.interface';
import { MockOtpProvider } from '../../common/otp/mock-otp.provider';

jest.setTimeout(240000);

const API = '/customer-api/v1';

/** "Delete now" (POST /me/deletion/now, docs/customer-app-api.md §11) end to end against a real database. */
describe('Customer app: delete my account at once', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let otp: MockOtpProvider;
  const stamp = Date.now();
  let seq = 0;
  const phones: string[] = [];
  const made = { seekers: [] as string[], businesses: [] as string[], partners: [] as string[], accounts: [] as string[], staff: [] as string[], flags: [] as string[] };

  const http = () => request(app.getHttpServer());
  const next = () => (seq += 1);
  const newPhone = (): string => {
    const digits = `9${String((stamp + next() * 104729) % 1_000_000_000).padStart(9, '0')}`;
    phones.push(`+91${digits}`);
    return digits;
  };
  const code = (prefix: string) => `${prefix}-T${String(stamp).slice(-6)}${next()}`;
  const json = (r: request.Test, device: string) => r.set('Accept', 'application/json').set('X-Laboura-Installation', device);

  interface Session { phone: string; device: string; token: string; accountId: string; linked: Array<{ profileId: string; kind: string }> }

  async function signIn(phone: string, device = `dev-${phone}-${next()}`): Promise<Session> {
    const sent = await json(http().post(`${API}/auth/otp/send`), device).send({ phone }).expect(200);
    const res = await json(http().post(`${API}/auth/otp/verify`), device)
      .send({ phone, requestId: sent.body.requestId, code: otp.getCode(sent.body.requestId), device: { installationId: device, platform: 'android', appVersion: '1.0.0' } })
      .expect(200);
    made.accounts.push(res.body.account.id);
    return { phone, device, token: res.body.accessToken, accountId: res.body.account.id, linked: res.body.linked };
  }

  const get = (s: Session, path: string) => json(http().get(`${API}${path}`), s.device).set('Authorization', `Bearer ${s.token}`);
  const post = (s: Session, path: string, body: object = {}) => json(http().post(`${API}${path}`), s.device).set('Authorization', `Bearer ${s.token}`).send(body);
  const deleteNow = (s: Session, body: object = {}) => post(s, '/me/deletion/now', body);

  async function stepUp(s: Session) {
    const sent = await post(s, '/auth/step-up/send', { purpose: 'delete_account' }).expect(200);
    await post(s, '/auth/step-up/verify', { purpose: 'delete_account', requestId: sent.body.requestId, code: otp.getCode(sent.body.requestId) }).expect(200);
  }
  const stepUpUnused = async (s: Session) =>
    (await prisma.customerSession.count({ where: { accountId: s.accountId, revokedAt: null, stepUpPurpose: 'delete_account' } })) === 1;

  async function seeker(phone: string, extra: Record<string, unknown> = {}) {
    const row = await prisma.jobSeeker.create({
      data: {
        code: code('JS'), name: 'Ravi Kumar Test', phone: `+91${phone}`, phoneVerified: true, minSalary: 1500000, maxSalary: 2000000,
        preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', ...extra,
      },
    });
    made.seekers.push(row.id);
    return row;
  }
  async function business(phone: string) {
    const row = await prisma.business.create({ data: { code: code('BZ'), name: 'Test Bakery', ownerName: 'Meena Test', phone: `+91${phone}`, phoneVerified: true } });
    made.businesses.push(row.id);
    return row;
  }
  async function partner(phone: string) {
    const row = await prisma.referral.create({ data: { code: code('RF'), name: 'Asha Test', phone: `+91${phone}`, phoneVerified: true } });
    made.partners.push(row.id);
    return row;
  }
  const pay = (holder: { jobSeekerId?: string; businessId?: string; referralId?: string }, type: string, status: string) => {
    const [subjectType, subjectId] = holder.jobSeekerId ? ['job_seeker', holder.jobSeekerId] : holder.referralId ? ['referral', holder.referralId] : ['business', holder.businessId!];
    return prisma.payment.create({ data: { code: code('PY'), type, amount: 49900, status, subjectType, subjectId, ...holder } });
  };

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    otp = app.get(OTP_PROVIDER);
  });

  beforeEach(async () => {
    await prisma.customerOtpAttempt.deleteMany({ where: { kind: { in: ['send', 'verify_failed'] } } });
  });

  afterAll(async () => {
    const holders = [...made.seekers, ...made.businesses, ...made.partners];
    await prisma.payment.deleteMany({ where: { OR: [{ jobSeekerId: { in: made.seekers } }, { businessId: { in: made.businesses } }, { referralId: { in: made.partners } }] } });
    await prisma.reviewFlag.deleteMany({ where: { id: { in: made.flags } } });
    await prisma.dataRequest.deleteMany({ where: { subjectId: { in: holders } } });
    await prisma.legalAcceptance.deleteMany({ where: { subjectId: { in: holders } } });
    await prisma.permanentBan.deleteMany({ where: { subjectId: { in: holders } } });
    await prisma.notification.deleteMany({ where: { recipientStaffId: { in: made.staff } } });
    await prisma.signupTracker.deleteMany({ where: { accountId: { in: made.accounts } } });
    await prisma.customerAccount.deleteMany({ where: { OR: [{ id: { in: made.accounts } }, { phone: { in: phones } }] } });
    await prisma.vacancy.deleteMany({ where: { businessId: { in: made.businesses } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: made.seekers } } });
    await prisma.referral.deleteMany({ where: { id: { in: made.partners } } });
    await prisma.business.deleteMany({ where: { id: { in: made.businesses } } });
    await prisma.staff.deleteMany({ where: { id: { in: made.staff } } });
    await app.close();
  });

  it('a running guarantee needs the tick and the proof; then he is erased at once and his records of money and permission stay', async () => {
    const phone = newPhone();
    const js = await seeker(phone, { status: 'active', paymentReceivedAt: new Date(), guaranteeStartsAt: new Date() });
    const payment = await pay({ jobSeekerId: js.id }, 'activation', 'completed');
    const hash = `h-${stamp}-${next()}`;
    await prisma.legalDocumentText.create({ data: { hash, documentKey: 'job_seeker_terms', version: 'test', language: 'en', html: '<p>t</p>' } });
    const accepted = await prisma.legalAcceptance.create({
      data: { subjectType: 'job_seeker', subjectId: js.id, documentKey: 'job_seeker_terms', version: 'test', language: 'en', textHash: hash, context: 'registration', method: 'in_app', acceptedAt: new Date() },
    });
    const ban = await prisma.permanentBan.create({
      data: { subjectType: 'job_seeker', subjectId: js.id, category: 'fraud', reason: 'Test', phoneHash: `ban-${hash}`, bannedByStaffId: 'test', bannedAt: new Date() },
    });
    const ceo = await prisma.staff.create({ data: { code: `SDL-${stamp}`, name: 'Self delete CEO', passwordHash: 'hash', role: 'ceo', status: 'active' } });
    made.staff.push(ceo.id);
    const session = await signIn(phone);
    const other = await signIn(phone, session.device + '-b');

    const info = await get(session, '/me/deletion').expect(200);
    expect(info.body).toMatchObject({ canDeleteNow: true, blockers: [], guaranteeRunning: true, warningRequired: true });

    await stepUp(session);
    expect((await deleteNow(session).expect(409)).body.code).toBe('GUARANTEE_WARNING_REQUIRED');
    expect(await stepUpUnused(session)).toBe(true);
    expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: js.id } })).anonymisedAt).toBeNull();

    const done = await deleteNow(session, { refundLossAcknowledged: true }).expect(200);
    expect(done.body).toEqual({ status: 'done', keptByLaw: ['payments', 'invoices', 'refunds', 'payouts'] });

    expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: js.id } })).name).toBe('Anonymised');
    const account = await prisma.customerAccount.findUniqueOrThrow({ where: { id: session.accountId } });
    expect(account).toMatchObject({ status: 'deleted', phone: null, displayName: null });
    expect(await prisma.customerSession.count({ where: { accountId: account.id, revokedAt: null } })).toBe(0);
    await get(session, '/me').expect(401);
    await get(other, '/me').expect(401);
    const row = await prisma.customerDeletionRequest.findFirstOrThrow({ where: { accountId: account.id } });
    expect(row).toMatchObject({ status: 'done', handledByStaffId: null, refundLossAcknowledged: true, guaranteeRunning: true });
    expect(await prisma.dataRequest.findUniqueOrThrow({ where: { id: row.dataRequestId! } }))
      .toMatchObject({ status: 'closed', outcome: 'done', subjectCode: js.code, loggedByStaffId: 'system', closedByStaffId: 'system' });
    expect(await prisma.payment.findUnique({ where: { id: payment.id } })).not.toBeNull();
    expect(await prisma.legalAcceptance.findUnique({ where: { id: accepted.id } })).not.toBeNull();
    expect((await prisma.permanentBan.findUniqueOrThrow({ where: { id: ban.id } })).phoneHash).toBe(`ban-${hash}`);
    const bell = await prisma.notification.findFirstOrThrow({ where: { recipientStaffId: ceo.id, kind: 'app_account_deleted' } });
    expect(JSON.stringify([bell.title, bell.body])).not.toContain('Ravi');
    const audits = await prisma.auditLog.findMany({ where: { actorId: `customer:${account.id}` }, select: { action: true } });
    expect(audits.map((a) => a.action)).toEqual(expect.arrayContaining(['customer.deletion_requested', 'customer.deletion_records_erased', 'customer.deletion_done']));

    const again = await signIn(phone);
    expect(again.accountId).not.toBe(account.id);
    expect(again.linked).toEqual([]);
  });

  it.each([
    ['business owner', async (phone: string) => (await business(phone)).id, (id: string) => prisma.business.findUniqueOrThrow({ where: { id } })],
    ['referral partner', async (phone: string) => (await partner(phone)).id, (id: string) => prisma.referral.findUniqueOrThrow({ where: { id } })],
  ])('a clean %s is erased at once', async (_who, make, load) => {
    const phone = newPhone();
    const id = await make(phone);
    const session = await signIn(phone);
    expect(session.linked).toHaveLength(1);
    expect((await deleteNow(session).expect(403)).body.code).toBe('STEP_UP_REQUIRED');
    await stepUp(session);
    await deleteNow(session).expect(200);
    expect((await load(id)).anonymisedAt).not.toBeNull();
    expect((await prisma.customerAccount.findUniqueOrThrow({ where: { id: session.accountId } })).status).toBe('deleted');
    expect(await prisma.dataRequest.findFirstOrThrow({ where: { subjectId: id } })).toMatchObject({ status: 'closed', outcome: 'done' });
  });

  it.each([
    ['money_pending', 'job_seeker', async (phone: string) => { const js = await seeker(phone); await pay({ jobSeekerId: js.id }, 'activation', 'pending'); }],
    ['refund_owed', 'job_seeker', async (phone: string) => { await seeker(phone, { status: 'active', paymentReceivedAt: new Date(Date.now() - 45 * 86_400_000), guaranteeStartsAt: new Date(Date.now() - 45 * 86_400_000) }); }],
    ['refund_pending', 'referral', async (phone: string) => { const rf = await partner(phone); await pay({ referralId: rf.id }, 'refund', 'processing'); }],
    ['bypass_flag', 'business', async (phone: string) => {
      const bz = await business(phone);
      made.flags.push((await prisma.reviewFlag.create({ data: { code: code('FL'), kind: 'bypass_suspected', subjectType: 'business', subjectId: bz.id } })).id);
    }],
    ['open_vacancy', 'business', async (phone: string) => {
      const bz = await business(phone);
      await prisma.vacancy.create({
        data: { code: code('VC'), businessId: bz.id, tradeSkill: 'helper', status: 'open' },
      });
    }],
    ['shared_business', 'business', async (phone: string) => {
      const bz = await business(phone);
      const colleague = await prisma.customerAccount.create({ data: { createdVia: 'phone' } });
      made.accounts.push(colleague.id);
      await prisma.customerProfile.create({ data: { accountId: colleague.id, kind: 'business', role: 'manager', businessId: bz.id, linkedVia: 'staff_confirmed' } as never });
    }],
  ])('%s: refused, the proof is not used up and nothing is erased', async (blocker, profileKind, make) => {
    const phone = newPhone();
    await make(phone);
    const session = await signIn(phone);
    await stepUp(session);
    const info = await get(session, '/me/deletion').expect(200);
    expect(info.body).toMatchObject({ canDeleteNow: false, blockers: [{ code: blocker, profileKind }] });
    const refused = await deleteNow(session, { refundLossAcknowledged: true }).expect(409);
    expect(refused.body).toMatchObject({ code: 'DELETE_BLOCKED', blockers: [{ code: blocker, profileKind }] });
    expect(await stepUpUnused(session)).toBe(true);
    expect((await prisma.customerAccount.findUniqueOrThrow({ where: { id: session.accountId } })).status).toBe('active');
    expect(await prisma.customerDeletionRequest.count({ where: { accountId: session.accountId } })).toBe(0);
  });

  it('staff of a business stay on the request path, which still works', async () => {
    const bz = await business(newPhone());
    const session = await signIn(newPhone());
    await prisma.customerProfile.create({ data: { accountId: session.accountId, kind: 'business', role: 'manager', businessId: bz.id, linkedVia: 'staff_confirmed' } as never });
    await stepUp(session);
    expect((await deleteNow(session).expect(409)).body).toMatchObject({ code: 'DELETE_BLOCKED', blockers: [{ code: 'staff_member', profileKind: 'business' }] });
    await post(session, '/me/deletion').expect(201);
    expect((await prisma.business.findUniqueOrThrow({ where: { id: bz.id } })).anonymisedAt).toBeNull();
  });

  it('a waiting request is finished by Delete now; one the desk has started is left to the desk', async () => {
    const phone = newPhone();
    await seeker(phone);
    const session = await signIn(phone);
    await stepUp(session);
    const asked = await post(session, '/me/deletion').expect(201);
    expect((await get(session, '/me/deletion').expect(200)).body).toMatchObject({ canDeleteNow: true, openRequest: { status: 'requested' } });
    await stepUp(session);
    await prisma.customerDeletionRequest.update({ where: { id: asked.body.id }, data: { status: 'in_progress' } });
    expect((await get(session, '/me/deletion').expect(200)).body.canDeleteNow).toBe(false);
    expect((await deleteNow(session).expect(202)).body).toEqual({ status: 'in_progress' });
    expect(await stepUpUnused(session)).toBe(true);
    await prisma.customerDeletionRequest.update({ where: { id: asked.body.id }, data: { status: 'requested' } });
    await deleteNow(session).expect(200);
    const rows = await prisma.customerDeletionRequest.findMany({ where: { accountId: session.accountId } });
    expect(rows).toEqual([expect.objectContaining({ id: asked.body.id, status: 'done' })]);
  });

  it('a failure after the first erase leaves it in progress, and the desk finishes it', async () => {
    const phone = newPhone();
    const js = await seeker(phone);
    const rf = await partner(phone);
    const session = await signIn(phone);
    expect(session.linked).toHaveLength(2);
    const service = app.get(AnonymisationService);
    const real = service.anonymise.bind(service);
    let calls = 0;
    const spy = jest.spyOn(service, 'anonymise').mockImplementation((...args) => {
      calls += 1;
      return calls === 2 ? Promise.reject(new Error('database down')) : real(...args);
    });
    await stepUp(session);
    try {
      expect((await deleteNow(session).expect(202)).body).toEqual({ status: 'in_progress' });
    } finally {
      spy.mockRestore();
    }
    const row = await prisma.customerDeletionRequest.findFirstOrThrow({ where: { accountId: session.accountId } });
    expect(row.status).toBe('in_progress');

    const ceo = await prisma.staff.create({ data: { code: `SDD-${stamp}`, name: 'Desk CEO', passwordHash: 'hash', role: 'ceo', status: 'active' } });
    made.staff.push(ceo.id);
    const as = { Authorization: `Bearer ${app.get(JwtService).sign({ sub: ceo.id, role: 'ceo', email: null, code: ceo.code })}` };
    const desk = `/data-requests/app-deletions/${row.id}`;
    await http().post(`${desk}/erase`).set(as).expect(200);
    await http().post(`${desk}/close`).set(as).send({ outcome: 'done', outcomeNote: 'Finished' }).expect(200);
    expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: js.id } })).anonymisedAt).not.toBeNull();
    expect((await prisma.referral.findUniqueOrThrow({ where: { id: rf.id } })).anonymisedAt).not.toBeNull();
    expect(await prisma.dataRequest.count({ where: { subjectId: { in: [js.id, rf.id] }, status: { not: 'closed' } } })).toBe(0);
  });

  it('two taps at the same moment delete once', async () => {
    const phone = newPhone();
    const js = await seeker(phone);
    const session = await signIn(phone);
    await stepUp(session);
    const answers = await Promise.all([deleteNow(session), deleteNow(session)]);
    expect(answers.filter((a) => a.status === 200)).toHaveLength(1);
    expect(await prisma.customerDeletionRequest.count({ where: { accountId: session.accountId } })).toBe(1);
    expect(await prisma.dataRequest.count({ where: { subjectId: js.id } })).toBe(1);
  });
});
