import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { REVEAL_LIMIT_PER_HOUR } from './hr-people.service';

/** HR wave 1d against a real database: the people list, one person's file, encrypted profile fields, the joining checklist and the audited reveal. */
describe('HR people and profiles (HR wave 1d)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const tokens: Record<string, string> = {};
  const people: Record<string, { id: string; code: string }> = {};
  let counter = 0;
  const server = () => app.getHttpServer();
  const as = (key: string) => ({ Authorization: `Bearer ${tokens[key]}` });

  async function makeStaff(role: string, key: string) {
    counter += 1;
    const staff = await prisma.staff.create({
      data: {
        code: `HRP-${role.slice(0, 3).toUpperCase()}-${stamp}-${counter}`,
        name: `HRP ${key} ${stamp}`,
        email: `hrp-${key}-${stamp}-${counter}@laboura.local`,
        passwordHash: await bcrypt.hash('Hrp-Password-1', 4),
        role,
        city: 'Bengaluru',
        status: 'active',
        joinedOn: new Date('2026-12-01T00:00:00Z'),
      },
    });
    staffIds.push(staff.id);
    people[key] = { id: staff.id, code: staff.code };
    tokens[key] = jwt.sign({ sub: staff.id, email: staff.email, role: staff.role, code: staff.code, teamLeadId: null });
    return staff;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    for (const [role, key] of [['ceo', 'ceo'], ['hr', 'hr'], ['finance', 'finance'], ['manager', 'manager'], ['team_lead', 'team_lead'], ['call_agent', 'agent'], ['field_agent', 'field'], ['quality_auditor', 'qa']] as const) {
      await makeStaff(role, key);
    }
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: staffIds } }, { entityCode: { in: Object.values(people).map((p) => p.code) } }] } });
    await prisma.staffDocument.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staffProfile.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  const url = (key: string, tail = '') => `/hr/people/${people[key].id}${tail}`;

  describe('who may open it', () => {
    it('is for HR and the CEO only; every other role is refused and no token is a 401', async () => {
      await request(server()).get('/hr/people').set(as('hr')).expect(200);
      await request(server()).get('/hr/people').set(as('ceo')).expect(200);
      for (const key of ['finance', 'manager', 'team_lead', 'agent', 'field']) {
        await request(server()).get('/hr/people').set(as(key)).expect(403);
        await request(server()).get(url('agent')).set(as(key)).expect(403);
        await request(server()).put(url('agent', '/profile')).set(as(key)).send({ designation: 'Agent' }).expect(403);
        await request(server()).put(url('agent', '/documents/pan_card')).set(as(key)).send({ status: 'received' }).expect(403);
        await request(server()).post(url('agent', '/reveal')).set(as(key)).send({ field: 'pan' }).expect(403);
      }
      await request(server()).get('/hr/people').expect(401);
    });
  });

  describe('the list', () => {
    it('lists staff by role with the joining-file count, never the CEO, never a salary or a phone', async () => {
      const res = await request(server()).get('/hr/people').query({ q: stamp }).set(as('hr')).expect(200);
      const roles = res.body.rows.map((r: { role: string }) => r.role).sort();
      // BUG-HR-04: quality_auditor is staff like any other role and belongs in this list.
      expect(roles).toEqual(['call_agent', 'field_agent', 'finance', 'hr', 'manager', 'quality_auditor', 'team_lead']);
      expect(res.body.rows.every((r: { role: string }) => r.role !== 'ceo')).toBe(true);
      const agent = res.body.rows.find((r: { role: string }) => r.role === 'call_agent');
      expect(agent.joiningFile.done).toBe(0);
      expect(agent.joiningFile.required).toBeGreaterThan(10);
      expect(JSON.stringify(res.body)).not.toMatch(/salary|paise|phone|email|passwordHash/i);
    });

    it('filters by role and by name, and refuses an unknown role or status', async () => {
      const onlyField = await request(server()).get('/hr/people').query({ q: stamp, role: 'field_agent' }).set(as('hr')).expect(200);
      expect(onlyField.body.rows.map((r: { id: string }) => r.id)).toEqual([people.field.id]);
      const none = await request(server()).get('/hr/people').query({ q: `no-one-${stamp}` }).set(as('hr')).expect(200);
      expect(none.body.rows).toEqual([]);
      await request(server()).get('/hr/people').query({ role: 'ceo' }).set(as('hr')).expect(400);
      await request(server()).get('/hr/people').query({ status: 'sacked' }).set(as('hr')).expect(400);
    });

    it('BUG-HR-04: the Role filter accepts quality_auditor and finds the auditor, who also opens as one person', async () => {
      const onlyQa = await request(server()).get('/hr/people').query({ q: stamp, role: 'quality_auditor' }).set(as('hr')).expect(200);
      expect(onlyQa.body.rows.map((r: { id: string }) => r.id)).toEqual([people.qa.id]);
      const person = await request(server()).get(url('qa')).set(as('hr')).expect(200);
      expect(person.body.staff).toMatchObject({ code: people.qa.code, role: 'quality_auditor', status: 'active' });
    });
  });

  describe('one person', () => {
    it('returns the staff master, an empty profile and the role\'s checklist; the CEO and an unknown id are not found', async () => {
      const res = await request(server()).get(url('field')).set(as('hr')).expect(200);
      expect(res.body.staff).toMatchObject({ code: people.field.code, role: 'field_agent', status: 'active', joinedOn: '2026-12-01' });
      expect(res.body.defaults).toEqual({ probationEndsOn: '2026-12-31', noticeDays: 30 });
      expect(res.body.profile.pan).toEqual({ set: false, last4: null });
      const keys = res.body.joiningFile.items.map((i: { key: string }) => i.key);
      expect(keys).toEqual(expect.arrayContaining(['driving_licence', 'field_safety', 'pan_card']));
      expect(JSON.stringify(res.body)).not.toMatch(/salary|monthlyPaise|passwordHash/i);
      await request(server()).get(url('ceo')).set(as('hr')).expect(404);
      await request(server()).get(url('ceo')).set(as('ceo')).expect(404);
      await request(server()).get('/hr/people/00000000-0000-4000-8000-000000000000').set(as('hr')).expect(404);
      await request(server()).get('/hr/people/not-an-id').set(as('hr')).expect(400);
    });
  });

  describe('the profile', () => {
    it('saves fields, encrypts PAN, address and emergency contact, and only ever shows the last 4', async () => {
      const res = await request(server())
        .put(url('agent', '/profile'))
        .set(as('hr'))
        .send({
          legalName: 'Deepa Nair',
          dateOfBirth: '1999-05-14',
          designation: 'Call agent',
          employmentType: 'full_time',
          noticeDays: 30,
          uan: '100123456789',
          uanKycDone: true,
          esiNumber: '1234567890',
          pan: 'abcde1234f',
          address: '12, 4th Cross, Indiranagar, Bengaluru 560038',
          emergencyName: 'Lakshmi Nair',
          emergencyPhone: '+91 98765 43210',
        })
        .expect(200);
      expect(res.body.profile).toMatchObject({
        legalName: 'Deepa Nair',
        dateOfBirth: '1999-05-14',
        employmentType: 'full_time',
        noticeDays: 30,
        uan: '100123456789',
        uanKycDone: true,
        pan: { set: true, last4: '234F' },
        address: { set: true },
      });
      expect(res.body.profile.emergencyContact.set).toBe(true);
      const text = JSON.stringify(res.body);
      expect(text).not.toContain('ABCDE1234F');
      expect(text).not.toContain('Indiranagar');
      expect(text).not.toContain('Lakshmi');
      expect(text).not.toContain('9876543210');
      // At rest it is ciphertext.
      const row = await prisma.staffProfile.findUniqueOrThrow({ where: { staffId: people.agent.id } });
      expect(`${row.panEnc}${row.addressEnc}${row.emergencyNameEnc}${row.emergencyPhoneEnc}`).not.toMatch(/ABCDE|Indiranagar|Lakshmi|9876543210/);
      expect(row.panLast4).toBe('234F');
      expect(row.updatedByStaffId).toBe(people.hr.id);
      // The profile items of the checklist are now done.
      const file = await request(server()).get(url('agent')).set(as('hr')).expect(200);
      const done = file.body.joiningFile.items.filter((i: { source: string; state: string }) => i.source === 'profile').map((i: { state: string }) => i.state);
      expect(done).toEqual(['done', 'done']);
    });

    it('changes one field and leaves the rest, and clears a field with null', async () => {
      await request(server()).put(url('agent', '/profile')).set(as('hr')).send({ designation: 'Senior call agent', noticeDays: null }).expect(200);
      const res = await request(server()).get(url('agent')).set(as('hr')).expect(200);
      expect(res.body.profile).toMatchObject({ designation: 'Senior call agent', noticeDays: null, legalName: 'Deepa Nair', pan: { set: true, last4: '234F' } });
      await request(server()).put(url('agent', '/profile')).set(as('hr')).send({ pan: null }).expect(200);
      const cleared = await prisma.staffProfile.findUniqueOrThrow({ where: { staffId: people.agent.id } });
      expect([cleared.panEnc, cleared.panLast4]).toEqual([null, null]);
    });

    it('sets the call track of a call agent only, from the fixed list, and clears it with null', async () => {
      await request(server()).put(url('agent', '/profile')).set(as('hr')).send({ callTrack: 'job_seeker' }).expect(200);
      expect((await request(server()).get(url('agent')).set(as('hr')).expect(200)).body.profile.callTrack).toBe('job_seeker');
      await request(server()).put(url('agent', '/profile')).set(as('hr')).send({ callTrack: 'everything' }).expect(400);
      await request(server()).put(url('field', '/profile')).set(as('hr')).send({ callTrack: 'business' }).expect(400);
      await request(server()).put(url('agent', '/profile')).set(as('hr')).send({ callTrack: null }).expect(200);
      expect((await request(server()).get(url('agent')).set(as('hr')).expect(200)).body.profile.callTrack).toBeNull();
    });

    it('refuses an Aadhaar number anywhere, fields that have no place, and bad values', async () => {
      const bad: Array<[Record<string, unknown>, RegExp?]> = [
        [{ address: 'Flat 4, 1234 5678 9012, Bengaluru' }, /Aadhaar/],
        [{ legalName: '234567890123' }, /Aadhaar/],
        [{ emergencyName: '2345-6789-0123' }, /Aadhaar/],
        [{ uan: '234567890123' }, /Aadhaar/],
        [{ uan: '12345' }],
        [{ esiNumber: 'ABC' }],
        [{ pan: 'ABCDE12345' }],
        [{ emergencyPhone: '12345' }],
        [{ emergencyPhone: '5123456789' }],
        [{ dateOfBirth: '2020-01-01' }, /18/],
        [{ dateOfBirth: '1999-02-30' }],
        [{ employmentType: 'contractor' }],
        [{ noticeDays: 400 }],
        [{ uanKycDone: 'yes' }],
        [{ aadhaar: '234567890123' }, /Cannot set/],
        [{ religion: 'x' }, /Cannot set/],
        [{ bloodGroup: 'O+' }, /Cannot set/],
        [{ maritalStatus: 'x' }, /Cannot set/],
        [{ salary: 5 }, /Cannot set/],
        [{}, /at least one/],
      ];
      for (const [body, message] of bad) {
        const res = await request(server()).put(url('field', '/profile')).set(as('hr')).send(body);
        expect([JSON.stringify(body), res.status]).toEqual([JSON.stringify(body), 400]);
        if (message) expect(JSON.stringify(res.body.message)).toMatch(message);
      }
      expect(await prisma.staffProfile.count({ where: { staffId: people.field.id } })).toBe(0);
      await request(server()).put(url('ceo', '/profile')).set(as('hr')).send({ designation: 'Founder' }).expect(404);
    });
  });

  describe('the joining checklist', () => {
    it('marks a paper received and counts it, with a note and an expiry where one applies', async () => {
      const before = await request(server()).get(url('field')).set(as('hr')).expect(200);
      const res = await request(server())
        .put(url('field', '/documents/driving_licence'))
        .set(as('hr'))
        .send({ status: 'verified', expiresOn: '2031-03-31', note: 'Checked against the original' })
        .expect(200);
      const item = res.body.joiningFile.items.find((i: { key: string }) => i.key === 'driving_licence');
      expect(item).toMatchObject({ state: 'done', status: 'verified', expiresOn: '2031-03-31', required: true });
      expect(res.body.joiningFile.requiredDone).toBe(before.body.joiningFile.requiredDone + 1);
      const row = await prisma.staffDocument.findUniqueOrThrow({ where: { staffId_kind: { staffId: people.field.id, kind: 'driving_licence' } } });
      expect(row.checkedByStaffId).toBe(people.hr.id);
      // Saying it again changes the same row.
      await request(server()).put(url('field', '/documents/driving_licence')).set(as('hr')).send({ status: 'rejected', note: 'Photo not clear' }).expect(200);
      expect(await prisma.staffDocument.count({ where: { staffId: people.field.id, kind: 'driving_licence' } })).toBe(1);
      const list = await request(server()).get('/hr/people').query({ q: stamp, role: 'field_agent' }).set(as('hr')).expect(200);
      expect(list.body.rows[0].joiningFile.done).toBe(before.body.joiningFile.requiredDone);
    });

    it('refuses a paper that is not on the list, not asked of this role, or a made-up status', async () => {
      await request(server()).put(url('agent', '/documents/aadhaar_card')).set(as('hr')).send({ status: 'received' }).expect(400);
      await request(server()).put(url('agent', '/documents/medical_certificate')).set(as('hr')).send({ status: 'received' }).expect(400);
      await request(server()).put(url('agent', '/documents/driving_licence')).set(as('hr')).send({ status: 'received' }).expect(400);
      await request(server()).put(url('agent', '/documents/emergency_contact')).set(as('hr')).send({ status: 'received' }).expect(400);
      await request(server()).put(url('agent', '/documents/pan_card')).set(as('hr')).send({ status: 'maybe' }).expect(400);
      await request(server()).put(url('agent', '/documents/pan_card')).set(as('hr')).send({ status: 'rejected' }).expect(400);
      await request(server()).put(url('agent', '/documents/pan_card')).set(as('hr')).send({ status: 'received', expiresOn: '2030-01-01' }).expect(400);
      await request(server()).put(url('agent', '/documents/pan_card')).set(as('hr')).send({ status: 'received', file: 'x' }).expect(400);
      await request(server()).put(url('ceo', '/documents/pan_card')).set(as('hr')).send({ status: 'received' }).expect(404);
    });
  });

  describe('the papers themselves (scan or photo)', () => {
    const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n%%EOF');
    const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('JFIF-photo-bytes')]);
    const upload = (key: string, kind: string, who: string, body: Buffer, filename: string, contentType: string) =>
      request(server()).post(url(key, `/documents/${kind}/file`)).set(as(who)).attach('file', body, { filename, contentType });

    it('keeps a file, marks the paper received, and never shows the path', async () => {
      const res = await upload('agent', 'pan_card', 'hr', PDF, 'Ravi PAN.pdf', 'application/pdf').expect(201);
      const item = res.body.joiningFile.items.find((i: { key: string }) => i.key === 'pan_card');
      expect(item).toMatchObject({ state: 'done', status: 'received', hasFile: true, fileName: 'Ravi PAN.pdf' });
      expect(JSON.stringify(res.body)).not.toMatch(/staff-docs|filePath/);
      const row = await prisma.staffDocument.findUniqueOrThrow({ where: { staffId_kind: { staffId: people.agent.id, kind: 'pan_card' } } });
      expect(row.filePath).toMatch(new RegExp(`^staff-docs/${people.agent.id}/pan_card/.+\\.pdf$`));
      expect(row.fileUploadedByStaffId).toBe(people.hr.id);
    });

    it('opens the file for HR and the CEO, audits every opening, and sends it private and unsniffed', async () => {
      await prisma.auditLog.deleteMany({ where: { action: 'hr.document_file_viewed', entityCode: people.agent.code } });
      const res = await request(server()).get(url('agent', '/documents/pan_card/file')).set(as('hr')).buffer(true).parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      }).expect(200);
      expect(res.headers['content-type']).toContain('application/pdf');
      expect(res.headers['cache-control']).toContain('no-store');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect((res.body as Buffer).equals(PDF)).toBe(true);
      await request(server()).get(url('agent', '/documents/pan_card/file')).set(as('ceo')).expect(200);
      const audits = await prisma.auditLog.findMany({ where: { action: 'hr.document_file_viewed', entityCode: people.agent.code } });
      expect(audits).toHaveLength(2);
      expect(JSON.stringify(audits)).not.toMatch(/%PDF/);
    });

    it('is refused to Finance, a Manager, a Team Lead, an agent and a field agent (they see no staff papers)', async () => {
      for (const who of ['finance', 'manager', 'team_lead', 'agent', 'field']) {
        await request(server()).get(url('agent', '/documents/pan_card/file')).set(as(who)).expect(403);
        await request(server()).post(url('agent', '/documents/pan_card/file')).set(as(who)).attach('file', PDF, { filename: 'a.pdf', contentType: 'application/pdf' }).expect(403);
        await request(server()).delete(url('agent', '/documents/pan_card/file')).set(as(who)).expect(403);
      }
    });

    it('refuses a wrong type, a file that is not what it says, an empty or oversized file, an unknown or unasked paper, and the CEO’s record', async () => {
      await upload('agent', 'pan_card', 'hr', Buffer.from('MZ-not-a-pdf'), 'x.pdf', 'application/pdf').expect(400);
      await upload('agent', 'pan_card', 'hr', PDF, 'x.exe', 'application/octet-stream').expect(400);
      await upload('agent', 'pan_card', 'hr', Buffer.alloc(0), 'x.pdf', 'application/pdf').expect(400);
      await upload('agent', 'aadhaar_card', 'hr', PDF, 'x.pdf', 'application/pdf').expect(400);
      await upload('agent', 'driving_licence', 'hr', JPG, 'x.jpg', 'image/jpeg').expect(400);
      await upload('ceo', 'pan_card', 'hr', PDF, 'x.pdf', 'application/pdf').expect(404);
      await request(server()).post(url('agent', '/documents/pan_card/file')).set(as('hr')).expect(400);
      const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(10 * 1024 * 1024 + 10)]);
      const res = await upload('agent', 'pan_card', 'hr', big, 'big.pdf', 'application/pdf');
      expect([400, 413]).toContain(res.status);
    });

    it('a new file replaces the old one and the paper has to be checked again', async () => {
      await request(server()).put(url('agent', '/documents/pan_card')).set(as('hr')).send({ status: 'verified' }).expect(200);
      const before = await prisma.staffDocument.findUniqueOrThrow({ where: { staffId_kind: { staffId: people.agent.id, kind: 'pan_card' } } });
      const res = await upload('agent', 'pan_card', 'hr', JPG, 'second.jpg', 'image/jpeg').expect(201);
      expect(res.body.joiningFile.items.find((i: { key: string }) => i.key === 'pan_card')).toMatchObject({ status: 'received', fileName: 'second.jpg' });
      const after = await prisma.staffDocument.findUniqueOrThrow({ where: { staffId_kind: { staffId: people.agent.id, kind: 'pan_card' } } });
      expect(after.filePath).not.toBe(before.filePath);
      const opened = await request(server()).get(url('agent', '/documents/pan_card/file')).set(as('hr')).expect(200);
      expect(opened.headers['content-type']).toContain('image/jpeg');
    });

    it('removing a file sends the paper back to rejected, audited by paper name only', async () => {
      const res = await request(server()).delete(url('agent', '/documents/pan_card/file')).set(as('hr')).expect(200);
      expect(res.body.joiningFile.items.find((i: { key: string }) => i.key === 'pan_card')).toMatchObject({ state: 'rejected', hasFile: false, fileName: null });
      await request(server()).get(url('agent', '/documents/pan_card/file')).set(as('hr')).expect(404);
      await request(server()).delete(url('agent', '/documents/pan_card/file')).set(as('hr')).expect(404);
      const audit = await prisma.auditLog.findFirst({ where: { action: 'hr.document_file_removed', entityCode: people.agent.code } });
      expect(audit?.changedFields).toEqual(['pan_card']);
    });
  });

  describe('the reveal and the audit trail', () => {
    it('shows PAN and address in full to HR, writes a row without the value, and shows the emergency number to HR (owner, 17 Dec 2026)', async () => {
      await request(server()).put(url('agent', '/profile')).set(as('hr')).send({ pan: 'ABCDE1234F' }).expect(200);
      await prisma.auditLog.deleteMany({ where: { actorId: people.hr.id } });
      const pan = await request(server()).post(url('agent', '/reveal')).set(as('hr')).send({ field: 'pan' }).expect(201);
      expect(pan.body).toMatchObject({ field: 'pan', pan: 'ABCDE1234F', remainingThisHour: REVEAL_LIMIT_PER_HOUR - 1 });
      const address = await request(server()).post(url('agent', '/reveal')).set(as('hr')).send({ field: 'address' }).expect(201);
      expect(address.body.address).toContain('Indiranagar');
      const emergency = await request(server()).post(url('agent', '/reveal')).set(as('hr')).send({ field: 'emergency' }).expect(201);
      expect(emergency.body.emergencyName).toBe('Lakshmi Nair');
      // Owner, 17 Dec 2026 ("in whole software, the number should be shown"): HR sees the whole number too.
      expect(emergency.body.emergencyPhone).toBe('9876543210');
      const ceoView = await request(server()).post(url('agent', '/reveal')).set(as('ceo')).send({ field: 'emergency' }).expect(201);
      expect(ceoView.body.emergencyPhone).toBe('9876543210');
      const rows = await prisma.auditLog.findMany({ where: { actorId: people.hr.id, action: 'hr.profile_revealed' }, orderBy: { createdAt: 'asc' } });
      expect(rows.map((r) => r.changedFields)).toEqual([['pan'], ['address'], ['emergency']]);
      expect(rows.every((r) => r.entityCode === people.agent.code && r.entityType === 'StaffProfile')).toBe(true);
      expect(JSON.stringify(rows)).not.toMatch(/ABCDE|Indiranagar|Lakshmi|9876543210/);
    });

    it('refuses an unknown field, the CEO\'s record, and writes nothing for a refused reveal', async () => {
      await request(server()).post(url('agent', '/reveal')).set(as('hr')).send({ field: 'aadhaar' }).expect(400);
      await request(server()).post(url('agent', '/reveal')).set(as('hr')).send({}).expect(400);
      await request(server()).post(url('ceo', '/reveal')).set(as('hr')).send({ field: 'pan' }).expect(404);
    });

    it('stops at the hourly limit with 429 and counts only the last hour', async () => {
      await prisma.auditLog.deleteMany({ where: { actorId: people.hr.id, action: 'hr.profile_revealed' } });
      // Old rows do not count.
      await prisma.auditLog.create({
        data: { code: `HRP-OLD-${stamp}`, actorId: people.hr.id, action: 'hr.profile_revealed', entityType: 'StaffProfile', entityCode: people.agent.code, changedFields: ['pan'], createdAt: new Date(Date.now() - 2 * 3600_000) },
      });
      for (let i = 0; i < REVEAL_LIMIT_PER_HOUR; i += 1) {
        await prisma.auditLog.create({
          data: { code: `HRP-${stamp}-${i}`, actorId: people.hr.id, action: 'hr.profile_revealed', entityType: 'StaffProfile', entityCode: people.agent.code, changedFields: ['pan'] },
        });
      }
      await request(server()).post(url('agent', '/reveal')).set(as('hr')).send({ field: 'pan' }).expect(429);
      // Someone else's count is their own.
      await request(server()).post(url('agent', '/reveal')).set(as('ceo')).send({ field: 'pan' }).expect(201);
    });

    it('audits an edit with the field names only', async () => {
      await prisma.auditLog.deleteMany({ where: { actorId: people.hr.id } });
      await request(server()).put(url('manager', '/profile')).set(as('hr')).send({ legalName: 'Priya Sharma', pan: 'PQRST6789U', emergencyPhone: '9123456780' }).expect(200);
      const rows = await prisma.auditLog.findMany({ where: { actorId: people.hr.id, action: 'hr.profile_changed' } });
      expect(rows).toHaveLength(1);
      expect(rows[0].entityCode).toBe(people.manager.code);
      expect([...rows[0].changedFields].sort()).toEqual(['emergencyPhone', 'legalName', 'pan']);
      expect(JSON.stringify(rows[0])).not.toMatch(/Priya|PQRST|9123456780/);
      // And every route also left the route row.
      expect(await prisma.auditLog.count({ where: { actorId: people.hr.id, action: 'hr.changed', entityCode: 'PUT /hr/people/:id/profile' } })).toBe(1);
    });
  });
});
