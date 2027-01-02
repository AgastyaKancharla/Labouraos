import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { phoneProofHash } from '../../common/number-proof/number-proof.service';

jest.setTimeout(120000);

/** Owner, 31 Dec 2026: a number typed wrong is asked about before saving, and a call is not joined to another number by itself. */
describe('Number check before a registration is saved', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const ts = Date.now();
  const six = String(ts).slice(-6);
  const saved = `981${six}5`;
  const typed = `981${six}6`;
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};

  const post = (path: string, who: string, body: object) => request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${tokens[who]}`).send(body);
  const check = async (who: string, body: object) => (await post('/screens/call-registration/number-check', who, body).expect(200)).body;
  const seeker = (code: string, name: string, phone: string) =>
    prisma.jobSeeker.create({
      data: { code: `JS-NC-${code}-${ts}`, name, phone: `+91${phone}`, minSalary: 1000000, maxSalary: 2000000, preferredCallWindowStart: '10:00', preferredCallWindowEnd: '18:00', registeredByStaffId: ids.a },
    });

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    for (const key of ['a', 'b', 'finance']) {
      const role = key === 'finance' ? 'finance' : 'call_agent';
      const row = await prisma.staff.create({ data: { code: `NC-${key}-${ts}`, name: `NC ${key}`, email: `nc_${key}_${ts}@laboura.local`, passwordHash: 'x', role, status: 'active' } });
      ids[key] = row.id;
      tokens[key] = app.get(JwtService).sign({ sub: row.id, role, code: row.code, email: row.email });
    }
    ids.saved = (await seeker('1', 'Meena Kumari', saved)).id;
    const call = await prisma.callRecord.create({
      data: { code: `CR-NC-${ts}`, provider: 'mock_telephony', providerCallId: `nc_${ts}`, providerStatus: 'completed', answered: true, staffId: ids.a, customerPhoneHash: phoneProofHash(`+91${saved}`), dialledPhoneLast4: saved.slice(-4) },
    });
    ids.call = call.id;
  });

  afterAll(async () => {
    await prisma.callRecord.deleteMany({ where: { id: ids.call } });
    await prisma.whatsAppConversation.deleteMany({ where: { phone: `+91982${six}5` } });
    await prisma.jobSeeker.deleteMany({ where: { code: { endsWith: `-${ts}` } } });
    const staff = [ids.a, ids.b, ids.finance];
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staff } } });
    await prisma.staff.deleteMany({ where: { id: { in: staff } } });
    await app.close();
  });

  it('warns about the same name on a number one digit away, not about another name, and never about the number itself', async () => {
    expect((await check('a', { mobile: typed, name: 'MEENA K' })).similar).toEqual([{ type: 'job_seeker', code: `JS-NC-1-${ts}`, name: 'Meena Kumari', last4: saved.slice(-4) }]);
    expect((await check('a', { mobile: typed, name: 'Suresh' })).similar).toEqual([]);
    expect((await check('a', { mobile: saved, name: 'Meena' })).similar).toEqual([]);
    expect(await check('a', { mobile: '123', name: 'Meena' })).toEqual({ callLast4: null, similar: [] });
    await post('/screens/call-registration/number-check', 'finance', { mobile: typed }).expect(403);
  });

  it('warns about a chat of the last day on a number one digit away, whatever its name', async () => {
    await prisma.whatsAppConversation.create({ data: { phone: `+91982${six}5`, profileName: 'star', lastInboundAt: new Date() } });
    expect((await check('a', { mobile: `982${six}4`, name: 'Ravi' })).similar).toEqual([{ type: 'chat', code: null, name: 'star', last4: `${six.slice(-3)}5` }]);
  });

  it("says when the agent's own call was to another number; another agent's call is not compared", async () => {
    expect((await check('a', { mobile: typed, name: '', callId: ids.call })).callLast4).toBe(saved.slice(-4));
    expect((await check('a', { mobile: saved, name: '', callId: ids.call })).callLast4).toBeNull();
    expect((await check('b', { mobile: typed, name: '', callId: ids.call })).callLast4).toBeNull();
  });

  it('joins the call to a record with another number only when the agent says it is the same person', async () => {
    const other = await seeker('2', 'Meena Second', `983${six}7`);
    const body = { subjectType: 'job_seeker', subjectId: other.id };
    const refused = await post(`/calls/${ids.call}/subject`, 'a', body).expect(409);
    expect(refused.body.reason).toBe('other_number');
    expect((await prisma.callRecord.findUniqueOrThrow({ where: { id: ids.call } })).subjectId).toBeNull();
    await post(`/calls/${ids.call}/subject`, 'a', { ...body, otherNumber: true }).expect(201);
    expect((await prisma.callRecord.findUniqueOrThrow({ where: { id: ids.call } })).subjectId).toBe(other.id);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { actorId: ids.a, action: 'call.subject_linked' } });
    expect(audit.after).toMatchObject({ otherNumber: true });
  });
});
