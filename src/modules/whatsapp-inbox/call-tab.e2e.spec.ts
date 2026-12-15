import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceService } from '../attendance/attendance.service';
import { encryptCallRoutingPhone } from '../staff/call-routing-key';
import { liveKeyOf, phoneHash } from '../call/contact-block';
import { extensionOfAgent } from './call-tab.service';
import { resolveRegistrationPrefill } from './lead-call.service';

/** 7 Dec: the Call tab's dial pad, recent calls and the team to hand a call to. */
describe('Call tab (dial pad, recent calls, team)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = String(Date.now());
  const staffIds: string[] = [];
  const seekerIds: string[] = [];
  let n = 0;
  const newPhone = () => `+9178${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;
  type S = { id: string; role: string; code: string; phone: string };
  let agent: S;
  let lead: S;
  let field: S;
  const bearer = (s: S) => `Bearer ${jwt.sign({ sub: s.id, role: s.role, code: s.code, email: null })}`;
  const api = () => request(app.getHttpServer());

  async function makeStaff(role: string): Promise<S> {
    const phone = newPhone();
    const i = staffIds.length;
    const s = await prisma.staff.create({
      data: {
        code: `CT-${role.slice(0, 3).toUpperCase()}-${stamp}-${i}`,
        name: `Tab ${role} ${i}`,
        email: `ct-${role}-${stamp}-${i}@laboura.local`,
        passwordHash: await bcrypt.hash('Tab-Password-1', 4),
        role,
        status: 'active',
        callRoutingPhone: encryptCallRoutingPhone(phone),
      },
    });
    staffIds.push(s.id);
    return { id: s.id, role: s.role, code: s.code, phone };
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    agent = await makeStaff('call_agent');
    lead = await makeStaff('team_lead');
    field = await makeStaff('field_agent');
    process.env.TELECMI_AGENTS = JSON.stringify({ [agent.phone.slice(-10)]: '101_1111112', [lead.phone.slice(-10)]: '102_1111112' });
    await app.get(AttendanceService).login(agent.id, {});
    await app.get(AttendanceService).setStatus(agent.id, 'available');
  }, 120000);

  afterAll(async () => {
    delete process.env.TELECMI_AGENTS;
    await prisma.contactBlock.deleteMany({ where: { subjectId: { in: seekerIds } } });
    await prisma.callRecord.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.jobSeekerTrade.deleteMany({ where: { jobSeekerId: { in: seekerIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.attendanceDay?.deleteMany?.({ where: { staffId: { in: staffIds } } }).catch(() => undefined);
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } }).catch(() => undefined);
    await app.close();
  });

  it('extension of a TeleCMI agent id is the part before the underscore', () => {
    expect(extensionOfAgent('101_1111112')).toBe('101');
    expect(extensionOfAgent('bad id_1')).toBeNull();
  });

  it('a number on a record is not dialled: the answer says whose it is, so the screen calls through the record', async () => {
    const phone = newPhone();
    const seeker = await prisma.jobSeeker.create({
      data: { code: `JS-C${stamp.slice(-5)}`, name: 'Known Person', phone, minSalary: 1500000, maxSalary: 1800000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'lead', trades: { create: { trade: 'Cook', isPrimary: true } } },
    });
    seekerIds.push(seeker.id);
    const res = await api().post('/call-tab/dial').set('Authorization', bearer(agent)).send({ phone: phone.slice(-10) });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ known: true, subjectType: 'job_seeker', subjectId: seeker.id });
    expect(await prisma.callRecord.count({ where: { staffId: agent.id } })).toBe(0);
  });

  it('a number with no record is dialled as an unknown number and returns a reference to add the details after the call', async () => {
    const phone = newPhone();
    const res = await api().post('/call-tab/dial').set('Authorization', bearer(agent)).send({ phone });
    expect(res.status).toBe(200);
    expect(res.body.known).toBe(false);
    expect(res.body.callRecordId).toBeTruthy();
    expect(resolveRegistrationPrefill(res.body.prefill, agent.id, new Date())).toBe(phone);
    expect(resolveRegistrationPrefill(res.body.prefill, lead.id, new Date())).toBeNull();
    const record = await prisma.callRecord.findUniqueOrThrow({ where: { id: res.body.callRecordId } });
    expect(record).toMatchObject({ subjectType: null, subjectId: null, staffId: agent.id, purpose: 'general' });
  });

  it('a do-not-call number is refused, a bad number is refused, and a field agent cannot use the dial pad', async () => {
    const phone = newPhone();
    const seeker = await prisma.jobSeeker.create({
      data: { code: `JS-D${stamp.slice(-5)}`, name: 'Blocked Person', phone, minSalary: 1500000, maxSalary: 1800000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'lead', trades: { create: { trade: 'Cook', isPrimary: true } } },
    });
    seekerIds.push(seeker.id);
    await prisma.contactBlock.create({
      data: { subjectType: 'job_seeker', subjectId: seeker.id, kind: 'do_not_call', phoneHash: phoneHash(phone), byStaffId: lead.id, liveKey: liveKeyOf({ subjectType: 'job_seeker', subjectId: seeker.id }, 'do_not_call') },
    });
    const blocked = await api().post('/call-tab/dial').set('Authorization', bearer(agent)).send({ phone });
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('DO_NOT_CALL');
    await api().post('/call-tab/dial').set('Authorization', bearer(agent)).send({ phone: '12345' }).expect(400);
    await api().post('/call-tab/dial').set('Authorization', bearer(agent)).send({}).expect(400);
    await api().post('/call-tab/dial').set('Authorization', bearer(field)).send({ phone: newPhone() }).expect(403);
  });

  it('recent calls are the asker\'s own, newest first, with the person\'s name when there is one', async () => {
    const res = await api().get('/call-tab/recent').set('Authorization', bearer(agent));
    expect(res.status).toBe(200);
    expect(res.body.length).toBeGreaterThanOrEqual(1);
    expect(res.body[0]).toMatchObject({ direction: 'outbound', name: null });
    const other = await api().get('/call-tab/recent').set('Authorization', bearer(lead));
    expect(other.body).toEqual([]);
  });

  it('the team to hand a call to: staff with a TeleCMI user, never the asker, with the extension and whether free', async () => {
    const res = await api().get('/call-tab/team').set('Authorization', bearer(agent));
    expect(res.status).toBe(200);
    const names = res.body.map((m: { id: string }) => m.id);
    expect(names).toContain(lead.id);
    expect(names).not.toContain(agent.id);
    expect(res.body.find((m: { id: string }) => m.id === lead.id)).toMatchObject({ extension: '102', role: 'team_lead' });
    // Nothing that looks like a phone number leaves the server.
    // (Ids are random UUIDs and can hold ten digits in a row by chance, so they are left out of the check.)
    expect(JSON.stringify(res.body, (key, value) => (key === 'id' ? undefined : value))).not.toMatch(/\d{10}/);
  });
});
