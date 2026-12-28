import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';

/** Shared setup of the profile specs: the app, a small staff tree, and helpers to make a person and clean up. */
export interface Person { id: string; role: string; code: string }

export async function profileWorld(tag: string) {
  const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app: INestApplication = moduleRef.createNestApplication();
  await app.init();
  const prisma = app.get(PrismaService);
  const jwt = app.get(JwtService);
  const stamp = `${tag}${Date.now()}`;
  const tail = `${Date.now()}`.slice(-7);
  const staffIds: string[] = [];
  const seekerIds: string[] = [];
  const businessIds: string[] = [];
  const phone = (n: number) => `+919${n}${`0${tail}`.slice(-8)}`;

  async function make(role: string, prefix: string, reportsToId?: string, extra: { callLane?: string } = {}): Promise<Person> {
    const agent = role === 'call_agent' || role === 'field_agent';
    const row = await prisma.staff.create({
      data: { code: `${prefix}-${stamp}`, name: `${prefix} Person`, email: `${prefix.toLowerCase()}.${stamp}@laboura.local`, passwordHash: 'hash', role, status: 'active', teamLeadId: agent ? (reportsToId ?? null) : null, reportsToId: reportsToId ?? null, callLane: extra.callLane },
    });
    staffIds.push(row.id);
    return row;
  }
  const ceo = await make('ceo', 'CEOPR');
  const manager = await make('manager', 'MGRPR', ceo.id);
  const otherManager = await make('manager', 'MGOPR', ceo.id);
  const lead = await make('team_lead', 'TLPR', manager.id);
  const otherLead = await make('team_lead', 'TLOPR', otherManager.id);
  const agent = await make('call_agent', 'CAPR', lead.id);
  const agent2 = await make('call_agent', 'CBPR', lead.id);
  const matchmaker = await make('call_agent', 'MMPR', lead.id, { callLane: 'matchmaker' });

  const as = (p: Person) => {
    const token = jwt.sign({ sub: p.id, email: `${p.id}@laboura.local`, role: p.role, code: p.code });
    const server = () => request(app.getHttpServer());
    return {
      get: (path: string) => server().get(path).set('Authorization', `Bearer ${token}`),
      post: (path: string, body: object) => server().post(path).set('Authorization', `Bearer ${token}`).send(body),
      patch: (path: string, body: object) => server().patch(path).set('Authorization', `Bearer ${token}`).send(body),
    };
  };

  async function seeker(n: number, by: string, extra: { status?: string; paymentReceivedAt?: Date; guaranteeStartsAt?: Date; guaranteeFloorPaise?: number } = {}) {
    const row = await prisma.jobSeeker.create({
      data: { code: `JS-${n}-${stamp}`, name: `Seeker ${n}`, phone: phone(n), minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: extra.status ?? 'lead', registeredByStaffId: by, trades: { create: { trade: 'Cook', isPrimary: true } }, paymentReceivedAt: extra.paymentReceivedAt, guaranteeStartsAt: extra.guaranteeStartsAt, guaranteeFloorPaise: extra.guaranteeFloorPaise },
    });
    seekerIds.push(row.id);
    return row;
  }

  /** A business with one open vacancy and one offer to the seeker. */
  async function offer(seekerId: string, n: number, data: { status?: string; candidateRespondedAt?: Date; offerSentAt?: Date } = {}) {
    const business = await prisma.business.create({ data: { code: `BZ-${n}-${stamp}`, name: `Shop ${n}`, phone: phone(n), ownerName: 'Owner', verificationStatus: 'lead', locality: 'JP Nagar' } });
    businessIds.push(business.id);
    const vacancy = await prisma.vacancy.create({ data: { code: `VC-${n}-${stamp}`, businessId: business.id, tradeSkill: 'Cook', status: 'open' } });
    const starts = new Date(Date.now() + 24 * 3600 * 1000);
    const slot = await prisma.vacancyInterviewSlot.create({ data: { vacancyId: vacancy.id, startsAt: starts, endsAt: new Date(starts.getTime() + 3600000) } });
    const interview = await prisma.interview.create({
      data: {
        code: `INT-${n}-${stamp}`, vacancyId: vacancy.id, businessId: business.id, jobSeekerId: seekerId, vacancyInterviewSlotId: slot.id,
        slotStartsAt: slot.startsAt, slotEndsAt: slot.endsAt, proposedByStaffId: agent.id, suitabilitySnapshot: {}, status: data.status ?? 'offered', candidateRespondedAt: data.candidateRespondedAt,
        offerSentAt: data.offerSentAt ?? new Date(), replyDueAt: starts, resultDueAt: starts,
      },
    });
    return { business, vacancy, interview };
  }

  async function cleanUp() {
    const people = { in: [...seekerIds, ...businessIds] };
    await prisma.jobSeekerHit.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.interview.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.vacancy.deleteMany({ where: { businessId: { in: businessIds } } });
    await prisma.statusHistory.deleteMany({ where: { subjectId: people } });
    await prisma.consent.deleteMany({ where: { subjectId: people } });
    await prisma.payment.deleteMany({ where: { subjectId: people } });
    await prisma.publicLink.deleteMany({ where: { subjectId: people } });
    await prisma.contactAttempt.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: people } });
    await prisma.business.deleteMany({ where: { id: people } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  }

  return { app, prisma, stamp, tail, phone, make, as, seeker, offer, cleanUp, ceo, manager, otherManager, lead, otherLead, agent, agent2, matchmaker };
}
