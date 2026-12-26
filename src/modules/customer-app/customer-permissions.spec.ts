import { randomUUID } from 'crypto';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ConsentClock } from '../consent/consent-clock';
import { JOB_SEEKER_REQUIRED_CONSENT_PURPOSES } from '../consent/consent.constants';
import { ConsentService } from '../consent/consent.service';
import { RetentionService } from '../retention/retention.service';
import { CustomerPermissionsService } from './customer-permissions.service';

/** Me → Privacy → My permissions (26 Dec 2026), against the real database. */
describe('My permissions in the app', () => {
  const prisma = new PrismaService();
  const clock = new ConsentClock();
  const audit = { log: jest.fn(async () => undefined) } as unknown as AuditService;
  const consent = new ConsentService(prisma, clock, audit);
  const consumeStepUp = jest.fn(async () => undefined);
  let seekerId = '';
  let profile: Record<string, unknown> = {};
  const service = new CustomerPermissionsService(prisma, { profile: async () => profile } as never, { consumeStepUp } as never, consent, clock, audit);
  const statusNow = async () => (await prisma.jobSeeker.findUniqueOrThrow({ where: { id: seekerId } })).status;

  beforeEach(async () => {
    consumeStepUp.mockClear();
    const tag = randomUUID().slice(0, 8);
    const seeker = await prisma.jobSeeker.create({ data: { code: `JS-PM-${tag}`, name: 'Permission Test', phone: `+9170${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`, minSalary: 1200000, maxSalary: 2200000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '20:00', status: 'active' } });
    seekerId = seeker.id;
    profile = { kind: 'job_seeker', jobSeekerId: seekerId };
    // Agreed under the older notice: those permissions still count.
    for (const purpose of JOB_SEEKER_REQUIRED_CONSENT_PURPOSES) await consent.grant({ subjectType: 'job_seeker', subjectId: seekerId, purpose, noticeVersion: '1.3', language: 'en', method: 'sms_link' });
  });
  afterEach(async () => {
    await prisma.consent.deleteMany({ where: { subjectId: seekerId } });
    await prisma.statusHistory.deleteMany({ where: { subjectId: seekerId } });
    await prisma.jobSeeker.delete({ where: { id: seekerId } });
  });
  afterAll(() => prisma.$disconnect());

  it('lists the six permissions, given or not, with what taking each one back means', async () => {
    const { permissions } = await service.list('acc', 'p');
    expect(permissions.map((p) => [p.purpose, p.given, p.required])).toEqual([
      ['job_matching', true, true], ['profile_sharing', true, true], ['call_recording', true, true], ['aadhaar_verification', true, true], ['job_updates', true, true], ['promotions', false, false],
    ]);
    expect(permissions.every((p) => p.withdrawal.length > 10)).toBe(true);
  });

  it('taking back "find jobs for me" pauses the profile after the PIN; giving it again starts it again', async () => {
    const off = await service.set('acc', 'sess', 'p', 'job_matching', false);
    expect(off.permissions[0]).toMatchObject({ purpose: 'job_matching', given: false });
    expect(consumeStepUp).toHaveBeenCalledWith('sess', 'permissions');
    expect(await statusNow()).toBe('paused');
    expect(await prisma.consent.findFirst({ where: { subjectId: seekerId, purpose: 'job_matching' } })).toMatchObject({ granted: false, withdrawnMethod: 'in_app' });
    await service.set('acc', 'sess', 'p', 'job_matching', true);
    expect(await statusNow()).toBe('active');
  });

  it('an app sign-up that never gave a permission is found for clean-up after 30 days; one that did, or was made by staff, is not', async () => {
    const retention = new RetentionService(prisma, {} as never, {} as never, {} as never);
    const never = () => (retention as unknown as { neverGavePermission(now: Date): Promise<Set<string>> }).neverGavePermission(new Date());
    await prisma.consent.deleteMany({ where: { subjectId: seekerId } });
    await prisma.jobSeeker.update({ where: { id: seekerId }, data: { status: 'lead', createdAt: new Date(Date.now() - 31 * 86_400_000) } });
    expect((await never()).has(seekerId)).toBe(false); // staff made it: no app account
    const account = await prisma.customerAccount.create({ data: { createdVia: 'phone', phone: `+9171${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}` } });
    await prisma.customerProfile.create({ data: { accountId: account.id, kind: 'job_seeker', jobSeekerId: seekerId, linkedVia: 'self_registered' } });
    expect((await never()).has(seekerId)).toBe(true);
    await consent.grant({ subjectType: 'job_seeker', subjectId: seekerId, purpose: 'job_matching', noticeVersion: '1.4', language: 'en', method: 'in_app' });
    expect((await never()).has(seekerId)).toBe(false);
    await prisma.customerProfile.deleteMany({ where: { accountId: account.id } });
    await prisma.customerAccount.delete({ where: { id: account.id } });
  });

  it('a profile paused for another reason stays paused; the same answer again asks for no PIN; nonsense is refused', async () => {
    await prisma.jobSeeker.update({ where: { id: seekerId }, data: { status: 'paused' } });
    await prisma.statusHistory.create({ data: { subjectType: 'job_seeker', subjectId: seekerId, fromStatus: 'active', toStatus: 'paused', reason: 'Asked to wait a month' } });
    await service.set('acc', 'sess', 'p', 'promotions', true);
    expect(await statusNow()).toBe('paused');
    consumeStepUp.mockClear();
    await service.set('acc', 'sess', 'p', 'promotions', true);
    expect(consumeStepUp).not.toHaveBeenCalled();
    await expect(service.set('acc', 'sess', 'p', 'everything', false)).rejects.toMatchObject({ status: 400 });
    await expect(service.set('acc', 'sess', 'p', 'promotions', 'yes')).rejects.toMatchObject({ status: 400 });
    profile = { kind: 'business', businessId: 'b' };
    await expect(service.list('acc', 'p')).rejects.toMatchObject({ status: 409 });
  });
});
