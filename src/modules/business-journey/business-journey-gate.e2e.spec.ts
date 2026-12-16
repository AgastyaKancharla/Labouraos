import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ConsentLinkService } from '../consent/consent-link.service';

/**
 * One link + NO_CODE_PROOF (16 Dec 2026): while the page gate is closed the journey routes tell the browser
 * exactly what GET /consent/:token tells it (the masked number and what to do) and nothing else; vacancy details
 * wait for the owner's "Hi". With codes (NO_CODE_PROOF off) the page shows the business like /consent/:token does
 * before the code, and confirming still needs the proof (see business-journey.e2e.spec.ts).
 */
describe('journey routes follow the page gate (NO_CODE_PROOF=on)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = Date.now().toString().slice(-7);
  const saved = { on: process.env.NO_CODE_PROOF, gates: process.env.NO_CODE_GATES };
  const ownerPhone = `+9194${suffix}1`.slice(0, 13);
  let staffId = '';
  let businessId = '';
  let token = '';
  const server = () => app.getHttpServer();

  beforeAll(async () => {
    process.env.NO_CODE_PROOF = 'on';
    delete process.env.NO_CODE_GATES;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    const staff = await prisma.staff.create({
      data: { code: `JG-${suffix}`, name: 'Gate Agent', email: `jg_${suffix}@laboura.local`, passwordHash: 'x', role: 'call_agent', city: 'Bengaluru' },
    });
    staffId = staff.id;
    const business = await prisma.business.create({
      data: { code: `BZ-JG-${suffix}`, name: `Gate Shop ${suffix}`, phone: ownerPhone, phoneVerified: true, ownerName: 'Gate Owner', contactRole: 'owner', leadCreatedByStaffId: staff.id, leadChannel: 'phone_call', verificationStatus: 'lead', journeyStartedAt: new Date() },
    });
    businessId = business.id;
    await prisma.vacancy.create({ data: {
      code: `VC-JG-${suffix}`, businessId, capturedByStaffId: staff.id, tradeSkill: 'Cook', headcount: 1, salaryMinPaise: 2500000, salaryMaxPaise: 2500000,
      salaryPeriod: 'monthly', shift: 'day', startDate: new Date('2026-12-28T00:00:00.000Z'), status: 'awaiting_confirmation',
    } });
    token = (await app.get(ConsentLinkService).createAgreementLink(businessId, staffId, 'en', { sms: false })).token;
    void app.get(JwtService);
  }, 120000);

  afterAll(async () => {
    if (saved.on === undefined) delete process.env.NO_CODE_PROOF; else process.env.NO_CODE_PROOF = saved.on;
    if (saved.gates === undefined) delete process.env.NO_CODE_GATES; else process.env.NO_CODE_GATES = saved.gates;
    if (prisma) {
      const links = await prisma.publicLink.findMany({ where: { subjectId: businessId }, select: { id: true } });
      await prisma.publicLinkPass.deleteMany({ where: { linkId: { in: links.map((l) => l.id) } } }).catch(() => undefined);
      await prisma.phoneProof.deleteMany({ where: { subjectId: businessId } }).catch(() => undefined);
      const conv = await prisma.whatsAppConversation.findMany({ where: { phone: ownerPhone }, select: { id: true } });
      await prisma.whatsAppMessage.deleteMany({ where: { conversationId: { in: conv.map((c) => c.id) } } }).catch(() => undefined);
      await prisma.whatsAppConversation.deleteMany({ where: { phone: ownerPhone } }).catch(() => undefined);
      await prisma.messageLog.deleteMany({ where: { subjectId: businessId } }).catch(() => undefined);
      await prisma.publicLink.deleteMany({ where: { subjectId: businessId } }).catch(() => undefined);
      await prisma.vacancy.deleteMany({ where: { businessId } }).catch(() => undefined);
      await prisma.auditLog.deleteMany({ where: { actorId: staffId } }).catch(() => undefined);
      await prisma.business.deleteMany({ where: { id: businessId } }).catch(() => undefined);
      await prisma.staff.deleteMany({ where: { id: staffId } }).catch(() => undefined);
    }
    await app?.close();
  });

  it('closed: the journey page and the vacancies say nothing about the business, like /consent/:token', async () => {
    const consent = await request(server()).get(`/consent/${token}`).expect(200);
    expect(consent.body.pageClosed).toBe(true);
    const state = await request(server()).get(`/consent/${token}/journey`).expect(200);
    expect(state.body).toMatchObject({ pageClosed: true, maskedPhone: consent.body.maskedPhone, businessName: '', ownerName: null, total: 0, steps: [], signedAt: null });
    expect(state.body.proof).toMatchObject({ mode: 'number_proof', ready: false });
    expect(state.body.proof.pageGate).toBeTruthy();
    expect(JSON.stringify(state.body)).not.toContain(`Gate Shop`);
    const vacancies = await request(server()).get(`/consent/${token}/journey/vacancies`).expect(403);
    expect(vacancies.body.code).toBe('PAGE_CLOSED');
    expect(JSON.stringify(vacancies.body)).not.toContain('Cook');
  });

  it('open after his "Hi" from the registered number: the state and the vacancies are shown', async () => {
    const conversation = await prisma.whatsAppConversation.upsert({ where: { phone: ownerPhone }, update: {}, create: { phone: ownerPhone, status: 'open' } });
    await prisma.whatsAppMessage.create({
      data: { conversationId: conversation.id, direction: 'in', kind: 'text', body: 'Hi', providerMessageId: `wamid.jg.${suffix}`, status: 'received', createdAt: new Date(Date.now() + 1000) },
    });
    const state = await request(server()).get(`/consent/${token}/journey`).expect(200);
    expect(state.body.pageClosed).toBe(false);
    expect(state.body).toMatchObject({ businessName: `Gate Shop ${suffix}`, current: 'sign' });
    expect(state.body.total).toBeGreaterThan(0);
    // The page hands back a pass; the browser sends it with its next calls.
    const pass = state.body.proof.pageGate?.pass as string | undefined;
    const vacancies = await request(server()).get(`/consent/${token}/journey/vacancies`).set(pass ? { 'x-page-pass': pass } : {}).expect(200);
    expect(vacancies.body.vacancies).toHaveLength(1);
  });
});
