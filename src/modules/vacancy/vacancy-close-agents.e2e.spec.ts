import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';

jest.setTimeout(180000);

/** Owner, 28 Dec 2026: call agents and field agents may close a vacancy, with a reason; the safety rules stay. */
describe('Closing a vacancy: call agents and field agents', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = String(Date.now()).slice(-8);
  const staffIds: string[] = [];
  const businessIds: string[] = [];
  const seekerIds: string[] = [];
  const people: Record<string, { id: string; role: string; code: string }> = {};
  let n = 0;
  let v = 0;
  const phone = () => `+9177${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;

  async function staff(key: string, role: string) {
    const s = await prisma.staff.create({
      data: { code: `VCL-${stamp}-${key}`, name: `Close ${key}`, email: `vcl-${stamp}-${key}@laboura.local`, passwordHash: 'hash', role, status: 'active' },
    });
    staffIds.push(s.id);
    people[key] = { id: s.id, role: s.role, code: s.code };
  }

  const close = (who: string, id: string, reason: unknown = 'Owner filled it himself') =>
    request(app.getHttpServer())
      .post(`/vacancies/${id}/close`)
      .set('Authorization', `Bearer ${jwt.sign({ sub: people[who].id, role: people[who].role, code: people[who].code, email: null })}`)
      .send({ reason });

  /** A business of field agent A with one open vacancy added by someone else. */
  async function vacancy(headcount = 2) {
    v += 1;
    const business = await prisma.business.create({
      data: { code: `BZ-VCL${stamp}${v}`, name: `Close Shop ${stamp} ${v}`, phone: phone(), ownerName: 'Owner', accountAgentId: people.faA.id, verificationStatus: 'verified' },
    });
    businessIds.push(business.id);
    return prisma.vacancy.create({
      data: { code: `VC-VCL${stamp}${v}`, businessId: business.id, tradeSkill: 'Cook', status: 'open', headcount, capturedByStaffId: people.ceo.id, salaryMinPaise: 1500000 },
    });
  }

  async function seeker() {
    const s = await prisma.jobSeeker.create({
      data: {
        code: `JS-VCL${stamp}${seekerIds.length}`, name: 'Close Seeker', phone: phone(), status: 'active', city: 'Bengaluru', phoneVerified: true,
        minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00',
      },
    });
    seekerIds.push(s.id);
    return s;
  }

  async function placement(vacancyId: string, businessId: string, status: string, joinedDate: Date | null) {
    const s = await seeker();
    await prisma.placement.create({
      data: { code: `PL-VCL${stamp}${seekerIds.length}`, vacancyId, businessId, jobSeekerId: s.id, status, joinedDate, agreedSalary: 1500000, placementFee: 225000, gstAmount: 0 },
    });
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    await staff('ceo', 'ceo');
    await staff('caA', 'call_agent');
    await staff('faA', 'field_agent');
    await staff('faB', 'field_agent');
    await staff('fin', 'finance');
  });

  afterAll(async () => {
    const vacancies = await prisma.vacancy.findMany({ where: { businessId: { in: businessIds } }, select: { id: true } });
    const ids = vacancies.map((x) => x.id);
    const interviews = await prisma.interview.findMany({ where: { vacancyId: { in: ids } }, select: { id: true } });
    const interviewIds = interviews.map((i) => i.id);
    await prisma.followUpTask.deleteMany({ where: { relatedType: 'interview', relatedId: { in: interviewIds } } });
    await prisma.messageLog.deleteMany({ where: { relatedType: 'interview', relatedId: { in: interviewIds } } }).catch(() => undefined);
    await prisma.statusHistory.deleteMany({ where: { subjectId: { in: [...interviewIds, ...ids] } } });
    await prisma.interview.deleteMany({ where: { id: { in: interviewIds } } });
    await prisma.vacancyInterviewSlot.deleteMany({ where: { vacancyId: { in: ids } } });
    await prisma.placement.deleteMany({ where: { vacancyId: { in: ids } } });
    await prisma.vacancy.deleteMany({ where: { id: { in: ids } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  const statusOf = async (id: string) => (await prisma.vacancy.findUniqueOrThrow({ where: { id } })).status;

  it('a call agent closes any vacancy; the reason and who closed it are audited', async () => {
    const vac = await vacancy();
    const res = await close('caA', vac.id).expect(201);
    expect(res.body).toMatchObject({ status: 'cancelled', interviewsCancelled: 0 });
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'vacancy.closed', entityCode: vac.code } });
    expect(audit).toMatchObject({ actorId: people.caA.id, reason: 'Owner filled it himself' });
  });

  it('a field agent closes only at a business where he is the account agent', async () => {
    const vac = await vacancy();
    await close('faB', vac.id).expect(403);
    expect(await statusOf(vac.id)).toBe('open');
    // Someone else added the vacancy: being the account agent is what counts.
    await close('faA', vac.id).expect(201);
    expect(await statusOf(vac.id)).toBe('cancelled');
  });

  it('needs a reason of 3 to 200 characters; Finance is refused; a closed one cannot be closed again', async () => {
    const vac = await vacancy();
    for (const reason of [undefined, '  ', 'no', 'x'.repeat(201)]) {
      await request(app.getHttpServer())
        .post(`/vacancies/${vac.id}/close`)
        .set('Authorization', `Bearer ${jwt.sign({ sub: people.caA.id, role: 'call_agent', code: people.caA.code, email: null })}`)
        .send({ reason })
        .expect(400);
    }
    await close('fin', vac.id).expect(403);
    expect(await statusOf(vac.id)).toBe('open');
    await close('caA', vac.id).expect(201);
    await close('caA', vac.id).expect(400);
  });

  it('never while a selected person’s fee is unpaid or a paid person has not joined', async () => {
    const unpaid = await vacancy();
    await placement(unpaid.id, unpaid.businessId, 'awaiting_payment', null);
    for (const who of ['caA', 'faA', 'ceo']) await close(who, unpaid.id).expect(409);
    const notJoined = await vacancy();
    await placement(notJoined.id, notJoined.businessId, 'confirmed', null);
    // Agents are stopped by the money lock first (403); a senior by the hire in progress (409).
    await close('caA', notJoined.id).expect(403);
    await close('faA', notJoined.id).expect(403);
    await close('ceo', notJoined.id).expect(409);
    expect([await statusOf(unpaid.id), await statusOf(notJoined.id)]).toEqual(['open', 'open']);
  });

  it('cancels the upcoming interviews with no hit and frees the job seeker', async () => {
    const vac = await vacancy();
    const s = await seeker();
    const startsAt = new Date(Date.now() + 2 * 86_400_000);
    const endsAt = new Date(startsAt.getTime() + 3_600_000);
    const slot = await prisma.vacancyInterviewSlot.create({ data: { vacancyId: vac.id, startsAt, endsAt, capacity: 1 } });
    const interview = await prisma.interview.create({
      data: {
        code: `INT-VCL-${stamp}`, vacancyId: vac.id, businessId: vac.businessId, jobSeekerId: s.id, vacancyInterviewSlotId: slot.id,
        slotStartsAt: startsAt, slotEndsAt: endsAt, proposedByStaffId: people.faA.id, proposedAt: new Date(), suitabilitySnapshot: {},
        status: 'confirmed', offerSentAt: new Date(), replyDueAt: startsAt, resultDueAt: endsAt, agentAttendanceRequired: true, interviewType: 'at_shop',
      },
    });
    const res = await close('caA', vac.id).expect(201);
    expect(res.body.interviewsCancelled).toBe(1);
    expect(await prisma.interview.findUniqueOrThrow({ where: { id: interview.id } })).toMatchObject({
      status: 'cancelled', cancelReason: 'vacancy_changed', cancelledByStaffId: people.caA.id,
    });
    expect(await prisma.jobSeekerHit.count({ where: { jobSeekerId: s.id } })).toBe(0);
  });
});
