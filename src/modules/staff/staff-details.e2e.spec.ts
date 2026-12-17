import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';

jest.setTimeout(120000);

/**
 * Owner, 18 Dec 2026: "from CEO, HR portal and from their own consoles they can update their basic details" — name,
 * email, mobile and photo. The CEO and HR change anyone's (HR never a CEO-level account); each person their own.
 */
describe('Changing a staff member\'s basic details', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = Date.now();
  const staffIds: string[] = [];
  const make = async (role: string, name = `Details ${role}`) => {
    const s = await prisma.staff.create({
      data: { code: `SD-${role.slice(0, 2)}-${stamp}-${staffIds.length}`, name, email: `sd-${role}-${stamp}-${staffIds.length}@laboura.local`, passwordHash: 'x', role, status: 'active' },
    });
    staffIds.push(s.id);
    return s;
  };
  const as = (who: { id: string; role: string; code: string }) => `Bearer ${jwt.sign({ sub: who.id, role: who.role, code: who.code, email: null })}`;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
  });

  afterAll(async () => {
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } }).catch(() => undefined);
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('the CEO and HR change a name and email; HR never a CEO-level account; an agent only their own', async () => {
    const ceo = await make('ceo');
    const hr = await make('hr');
    const agent = await make('call_agent', 'Suhana');
    const other = await make('call_agent');
    const byCeo = await http().put(`/staff/${agent.id}/details`).set('Authorization', as(ceo)).send({ name: '  Sahana   A ' }).expect(200);
    expect(byCeo.body).toMatchObject({ name: 'Sahana A' });
    await http().put(`/staff/${agent.id}/details`).set('Authorization', as(hr)).send({ email: `sahana-${stamp}@laboura.in` }).expect(200);
    expect(await prisma.staff.findUniqueOrThrow({ where: { id: agent.id } })).toMatchObject({ name: 'Sahana A', email: `sahana-${stamp}@laboura.in` });
    await http().put(`/staff/${ceo.id}/details`).set('Authorization', as(hr)).send({ name: 'Someone' }).expect(403);
    await http().put(`/staff/${other.id}/details`).set('Authorization', as(agent)).send({ name: 'Hacked' }).expect(403);
    const mine = await http().put('/staff/me/details').set('Authorization', as(agent)).send({ name: 'Sahana' }).expect(200);
    expect(mine.body.name).toBe('Sahana');
    await http().put('/staff/me/details').set('Authorization', as(agent)).send({ name: 'x' }).expect(400);
    await http().put('/staff/me/details').set('Authorization', as(agent)).send({ email: 'not-an-email' }).expect(400);
    await http().put('/staff/me/details').set('Authorization', as(other)).send({ email: `sahana-${stamp}@laboura.in` }).expect(409);
    const audits = await prisma.auditLog.findMany({ where: { action: 'staff.details_changed', actorId: { in: [ceo.id, hr.id, agent.id] } } });
    expect(audits.length).toBe(3);
  });

  it('HR sets a calling mobile; each person can ask to retake their own photo', async () => {
    const hr = await make('hr');
    const agent = await make('call_agent');
    const set = await http().put(`/staff/${agent.id}/call-routing-phone`).set('Authorization', as(hr)).send({ phone: `9${String(stamp).slice(-9)}` });
    expect([set.status, set.body.message]).toEqual([200, undefined]);
    expect((await prisma.staff.findUniqueOrThrow({ where: { id: agent.id } })).callRoutingPhone).not.toBeNull();
    await http().post('/staff/me/photo/retake').set('Authorization', as(agent)).expect(201);
    expect((await prisma.staff.findUniqueOrThrow({ where: { id: agent.id } })).photoRetakeRequestedAt).not.toBeNull();
    await http().post(`/staff/${agent.id}/photo/retake`).set('Authorization', as(hr)).send({}).expect(200);
  });
});
