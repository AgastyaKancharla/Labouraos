import { NoPickupEvaluationJob } from '../../jobs/no-pickup-evaluation.job';
import { profileWorld } from './test-people';

jest.setTimeout(180000);

describe('Hand-made hits: the third forfeits, even while automatic hits are off', () => {
  let w: Awaited<ReturnType<typeof profileWorld>>;
  let id: string;
  const hit = (body: object) => w.as(w.agent).post(`/job-seekers/${id}/manual-hit`, { note: 'told on the call', ...body });
  const row = () => w.prisma.jobSeeker.findUniqueOrThrow({ where: { id } });

  beforeAll(async () => {
    w = await profileWorld('H');
    await w.prisma.runtimeSwitch.deleteMany({ where: { key: 'automatic_hits' } });
    id = (await w.seeker(3, w.agent.id, { status: 'consented' })).id;
  });
  afterAll(async () => w.cleanUp());

  it('takes "no reply to an offer" only after the reply hours, and only about his own interview', async () => {
    const fresh = await w.offer(id, 4);
    await hit({ reason: 'offer_no_reply' }).expect(400);
    await hit({ reason: 'offer_declined', interviewId: '00000000-0000-0000-0000-000000000000' }).expect(400);
    await hit({ reason: 'offer_declined', callRecordId: '00000000-0000-0000-0000-000000000000' }).expect(400);
    await w.prisma.interview.update({ where: { id: fresh.interview.id }, data: { offerSentAt: new Date(Date.now() - 49 * 3600 * 1000) } });
    const first = await hit({ reason: 'offer_no_reply' }).expect(201);
    expect(first.body).toMatchObject({ interviewId: fresh.interview.id, hitCount: 1, status: 'consented' });
    // The same offer does not count twice.
    await hit({ reason: 'offer_no_reply', interviewId: fresh.interview.id }).expect(400);
  });

  it('forfeits at the third hit with no refund; the agent cannot undo it, the Team Lead brings him back as he was', async () => {
    await hit({ reason: 'offer_declined' }).expect(201);
    const third = await hit({ reason: 'interview_no_show' }).expect(201);
    expect(third.body).toMatchObject({ hitCount: 3, status: 'deactivated' });
    const history = await w.prisma.statusHistory.findFirst({ where: { subjectId: id, toStatus: 'deactivated' } });
    expect(history?.reason).toBe('forfeited_three_hits');
    expect(await w.prisma.payment.count({ where: { jobSeekerId: id, type: 'refund' } })).toBe(0);
    const profile = (await w.as(w.ceo).get(`/profiles/job-seekers/${id}`).expect(200)).body;
    expect(profile.header.statusLabel).toBe('Forfeited (3 hits)');

    await w.as(w.agent).post(`/job-seeker-hits/${third.body.id}/reverse`, { reversalReason: 'wrong press' }).expect(403);
    await w.as(w.lead).post(`/job-seeker-hits/${third.body.id}/reverse`, { reversalReason: 'wrong press' }).expect(201);
    expect(await row()).toMatchObject({ hitCount: 2, status: 'consented' });
  });

  it('the no-pickup sweep still records nothing while the switch is off', async () => {
    await w.prisma.jobSeeker.update({ where: { id }, data: { status: 'active' } });
    const before = await w.prisma.jobSeekerHit.count({ where: { jobSeekerId: id } });
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    for (const [channel, timeOfDay, at] of [['call', 'am', '09:30'], ['call', 'pm', '16:30'], ['whatsapp', 'pm', '16:40']]) {
      await w.prisma.contactAttempt.create({ data: { jobSeekerId: id, channel, timeOfDay, outcome: 'no_pickup', attemptedAt: new Date(`${today}T${at}:00+05:30`) } as never });
    }
    await w.app.get(NoPickupEvaluationJob, { strict: false }).evaluateNoPickups();
    expect(await w.prisma.jobSeekerHit.count({ where: { jobSeekerId: id } })).toBe(before);
  });
});
