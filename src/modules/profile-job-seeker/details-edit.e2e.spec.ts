import { profileWorld } from './test-people';

jest.setTimeout(180000);

describe('Changing a job seeker’s details (PATCH /profiles/job-seekers/:id/details)', () => {
  let w: Awaited<ReturnType<typeof profileWorld>>;
  let id: string;
  let code: string;
  const areas: string[] = [];
  const patch = (body: object) => w.as(w.agent2).patch(`/profiles/job-seekers/${id}/details`, body);
  const changes = async () => (await w.as(w.agent2).get(`/person-timeline/job-seekers/${id}?filter=changes`).expect(200)).body.events;

  beforeAll(async () => {
    w = await profileWorld('E');
    for (const n of [1, 2, 3, 4]) {
      const name = `Profile Area ${n} ${w.tail}`;
      await w.prisma.area.create({ data: { name, nameKey: name.toLowerCase() } });
      areas.push(name);
    }
    // Paid, and registered by another agent: neither locks his current details.
    const s = await w.seeker(5, w.agent.id, { status: 'active', paymentReceivedAt: new Date(), guaranteeStartsAt: new Date(), guaranteeFloorPaise: 1500000 });
    id = s.id;
    code = s.code;
    await w.prisma.payment.create({ data: { code: `PAY-ED-${w.stamp}`, type: 'activation', amount: 49900, status: 'succeeded', subjectType: 'job_seeker', subjectId: id, jobSeekerId: id, confirmedAt: new Date() } });
  });
  afterAll(async () => {
    await w.prisma.area.deleteMany({ where: { name: { in: areas } } });
    await w.cleanUp();
  });

  it('saves a paid person’s areas, salary and date at once, with one audit row and a timeline line', async () => {
    const res = await patch({ preferredLocalities: areas.slice(0, 2), minSalary: 2200000, maxSalary: 2400000, availableFrom: '2027-01-05', note: 'said on the call' }).expect(200);
    expect(res.body.wants).toMatchObject({ preferredLocalities: areas.slice(0, 2), minSalary: 2200000, availableFrom: '2027-01-05' });
    const audits = await w.prisma.auditLog.findMany({ where: { entityCode: code, action: 'job_seeker.details_changed' } });
    expect(audits).toHaveLength(1);
    expect(audits[0].changedFields.sort()).toEqual(['availableFrom', 'maxSalary', 'minSalary', 'preferredLocalities']);
    // The guarantee floor stays as it was once paid.
    expect((await w.prisma.jobSeeker.findUniqueOrThrow({ where: { id } })).guaranteeFloorPaise).toBe(1500000);
    const [line] = await changes();
    expect(line.staffName).toBe('CBPR Person');
    expect(line.changes).toEqual(expect.arrayContaining([expect.objectContaining({ label: 'Lowest salary', from: '15,000', to: '22,000' })]));
  });

  it('shows only "changed" for a name', async () => {
    await patch({ name: 'Secret Newname' }).expect(200);
    const [line] = await changes();
    expect(line.changes).toEqual([{ field: 'name', label: 'Name', from: null, to: null }]);
    expect(JSON.stringify(line)).not.toContain('Newname');
  });

  it('keeps one to three trades and the languages together', async () => {
    const res = await patch({ trades: [{ trade: 'Painter', yearsExperience: 2 }, { trade: 'Cook', yearsExperience: 4 }], languages: ['Kannada', 'Hindi'] }).expect(200);
    expect(res.body.wants.trades).toEqual([{ trade: 'Painter', yearsExperience: 2, isPrimary: true }, { trade: 'Cook', yearsExperience: 4, isPrimary: false }]);
    expect(res.body.contact.languages).toEqual(['Kannada', 'Hindi']);
  });

  it('refuses a fourth area, a fourth trade, a child’s birth date and anything not on the list, saving nothing', async () => {
    const before = await w.prisma.jobSeeker.findUniqueOrThrow({ where: { id } });
    await patch({ preferredLocalities: areas }).expect(400);
    await patch({ trades: ['A', 'B', 'C', 'D'].map((trade) => ({ trade, yearsExperience: 1 })) }).expect(400);
    await patch({ dateOfBirth: `${new Date().getFullYear() - 10}-01-01` }).expect(400);
    await patch({ phone: '9876543210' }).expect(400);
    await patch({ status: 'active', gender: 'male' }).expect(400);
    expect(await w.prisma.jobSeeker.findUniqueOrThrow({ where: { id } })).toEqual(before);
  });
});
