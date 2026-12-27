import { profileWorld } from './test-people';

jest.setTimeout(180000);

/** Keys holding job salaries (work details, every role sees them); every other ...Paise key is money. */
const SALARY_KEYS = new Set(['lastSalaryPaise', 'salaryMinPaise', 'salaryMaxPaise']);
function moneyKeys(value: unknown, found: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((v) => moneyKeys(v, found));
  else if (value && typeof value === 'object') {
    for (const [key, v] of Object.entries(value)) {
      if (key.endsWith('Paise') && !SALARY_KEYS.has(key)) found.push(key);
      moneyKeys(v, found);
    }
  }
  return found;
}

describe('One-page job seeker profile (GET /profiles/job-seekers/:id)', () => {
  let w: Awaited<ReturnType<typeof profileWorld>>;
  let id: string;
  let path: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const read = async (): Promise<any> => (await w.as(w.ceo).get(path).expect(200)).body;
  const link = (kind: string, body: { links: Array<{ kind: string; state: string; button: string }> }) => body.links.find((l) => l.kind === kind)!;

  beforeAll(async () => {
    w = await profileWorld('P');
    id = (await w.seeker(1, w.agent.id)).id;
    path = `/profiles/job-seekers/${id}`;
    const day = 24 * 3600 * 1000;
    await w.offer(id, 2, { status: 'confirmed', candidateRespondedAt: new Date(), offerSentAt: new Date(Date.now() - day) });
  });
  afterAll(async () => w.cleanUp());

  it('opens for the CEO, the manager, the team lead and a call agent', async () => {
    for (const p of [w.ceo, w.manager, w.lead, w.agent, w.agent2]) await w.as(p).get(path).expect(200);
  });

  // scope: another team cannot open this job seeker
  it('is 404 outside the viewer’s scope', async () => {
    for (const p of [w.otherLead, w.otherManager, w.matchmaker]) await w.as(p).get(path).expect(404);
    await w.as(w.ceo).get('/profiles/job-seekers/00000000-0000-0000-0000-000000000000').expect(404);
  });

  // scope: another team cannot edit this job seeker
  it('cannot be edited outside the viewer’s scope', async () => {
    for (const p of [w.otherLead, w.otherManager, w.matchmaker]) await w.as(p).patch(`${path}/details`, { gender: 'male' }).expect(404);
    expect((await w.prisma.jobSeeker.findUniqueOrThrow({ where: { id } })).gender).toBeNull();
  });

  it('is closed to HR, Finance, field agents and the Quality Auditor', async () => {
    for (const role of ['hr', 'finance', 'field_agent', 'quality_auditor']) {
      const p = await w.make(role, role.toUpperCase().slice(0, 3), role === 'field_agent' ? w.lead.id : w.ceo.id);
      await w.as(p).get(path).expect(403);
      await w.as(p).patch(`${path}/details`, { gender: 'male' }).expect(403);
    }
  });

  it('gives the right button for each link state', async () => {
    let body = await read();
    expect(link('consent', body)).toMatchObject({ state: 'not_sent', button: 'send' });
    expect(link('balance', body)).toMatchObject({ state: 'not_sent', button: 'none' });

    const sent = await w.prisma.publicLink.create({ data: { tokenHash: `pr-${w.stamp}`, purpose: 'registration', subjectType: 'job_seeker', subjectId: id, createdByStaffId: w.agent.id, metadata: { registrationOnly: true }, expiresAt: new Date(Date.now() + 24 * 3600 * 1000) } });
    body = await read();
    expect(link('consent', body)).toMatchObject({ state: 'waiting', button: 'resend' });

    await w.prisma.publicLink.update({ where: { id: sent.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    body = await read();
    expect(link('consent', body)).toMatchObject({ state: 'expired', button: 'send_again' });

    for (const purpose of ['job_matching', 'contact', 'share_with_employer']) {
      await w.prisma.consent.create({ data: { subjectType: 'job_seeker', subjectId: id, purpose, granted: true, noticeVersion: 'v1', language: 'en', method: 'sms_link', grantedAt: new Date() } });
    }
    await w.prisma.payment.create({ data: { code: `PAY-PR-${w.stamp}`, type: 'activation', amount: 9900, status: 'succeeded', subjectType: 'job_seeker', subjectId: id, jobSeekerId: id, confirmedAt: new Date() } });
    await w.prisma.jobSeeker.update({ where: { id }, data: { paymentReceivedAt: new Date(), guaranteeStartsAt: new Date(), status: 'active' } });
    body = await read();
    expect(link('first', body)).toMatchObject({ state: 'done', button: 'none' });
    expect(body.header.promise).toMatchObject({ day: 1, ofDays: 30 });
  });

  it('shows each interview as the same seven steps', async () => {
    const body = await read();
    expect(body.interviews).toHaveLength(1);
    const steps = body.interviews[0].steps as Array<{ key: string; state: string }>;
    expect(steps.map((s) => s.key)).toEqual(['offered', 'reply', 'interview', 'result', 'balance', 'joining_date', 'joined']);
    expect(steps.slice(0, 2).map((s) => s.state)).toEqual(['done', 'done']);
    expect(steps.slice(3).map((s) => s.state).filter((s) => s === 'done')).toEqual([]);
  });

  it('gives a Manager no money key, and an agent or Team Lead only link prices', async () => {
    const forManager = (await w.as(w.manager).get(path).expect(200)).body;
    expect(moneyKeys(forManager)).toEqual([]);
    for (const p of [w.agent, w.lead]) {
      const body = (await w.as(p).get(path).expect(200)).body;
      expect(moneyKeys(body.payments)).toEqual([]);
      expect(body.links.some((l: { amountPaise?: number }) => l.amountPaise !== undefined)).toBe(true);
      expect(body.payments[0]).not.toHaveProperty('amountPaise');
    }
    expect((await read()).payments[0].amountPaise).toBe(9900);
  });

  it('serves the timeline chips, and records a copied link as copied', async () => {
    for (const filter of ['all', 'talk', 'money', 'jobs', 'changes', 'milestones']) {
      await w.as(w.agent).get(`/person-timeline/job-seekers/${id}?filter=${filter}`).expect(200);
    }
    const made = await w.prisma.publicLink.create({ data: { tokenHash: `pr-c-${w.stamp}`, purpose: 'registration', subjectType: 'job_seeker', subjectId: id, createdByStaffId: w.agent2.id, metadata: { registrationOnly: true }, expiresAt: new Date(Date.now() + 3600000) } });
    await w.prisma.auditLog.create({ data: { code: `AU-PR-${w.stamp}`, actorId: w.agent2.id, action: 'job_seeker.link_copied', entityType: 'job_seeker', entityCode: id, after: { kind: 'registration' } } });
    const events = (await w.as(w.agent).get(`/person-timeline/job-seekers/${id}?filter=money`).expect(200)).body.events;
    expect(events.find((e: { id: string }) => e.id === made.id)).toMatchObject({ copied: true, staffName: 'CBPR Person' });
    const row = link('consent', await read()) as unknown as { copied: { by: string } | null };
    expect(row.copied).toMatchObject({ by: 'CBPR Person' });
  });
});
