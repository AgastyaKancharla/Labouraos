import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { JobSeekerService } from './job-seeker.service';

/**
 * Owner, 26 Dec 2026: the automatic hit rule is paused (switch `automatic_hits`; no row means off). This spec runs against the
 * real database with the switch at its default (no row): a system hit never switches the profile off; a staff member's third
 * hit does (owner, 28 Dec 2026). (The rule with the switch on is tested in phase-3-deactivation.spec.ts.)
 */
describe('3-hit switch-off while automatic hits are paused (26 Dec 2026)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jobSeekers: JobSeekerService;
  let switches: RuntimeSwitchService;
  let staffId: string;
  let seekerId: string;
  let seekerCode: string;
  const stamp = Date.now();

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jobSeekers = app.get(JobSeekerService);
    switches = app.get(RuntimeSwitchService);
    await prisma.runtimeSwitch.deleteMany({ where: { key: 'automatic_hits' } });

    const staff = await prisma.staff.create({
      data: {
        code: `CA-PAUSE-${stamp}`, name: 'Call Agent Pause', email: `ca_pause_${stamp}@laboura.local`,
        passwordHash: await bcrypt.hash('Password123!Secure', 10), role: 'call_agent', city: 'Bengaluru',
      },
    });
    staffId = staff.id;
    seekerCode = `JS-PAUSE-${stamp}`;
    const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    const seeker = await prisma.jobSeeker.create({
      data: {
        code: seekerCode, name: 'Pause Candidate', phone: `94${stamp.toString().slice(-8)}`, phoneVerified: true,
        trades: { create: { trade: 'Painter', isPrimary: true } }, minSalary: 1400000, maxSalary: 2000000,
        preferredCallWindowStart: '09:00', preferredCallWindowEnd: '18:00', status: 'active', hitCount: 0,
        paymentReceivedAt: fiveDaysAgo, guaranteeStartsAt: fiveDaysAgo, city: 'Bengaluru',
      },
    });
    seekerId = seeker.id;
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.runtimeSwitch.deleteMany({ where: { key: 'automatic_hits' } });
      await prisma.jobSeekerHit.deleteMany({ where: { jobSeekerId: seekerId } });
      await prisma.statusHistory.deleteMany({ where: { subjectId: seekerId } });
      await prisma.auditLog.deleteMany({ where: { entityCode: seekerCode } });
      if (seekerId) await prisma.jobSeeker.deleteMany({ where: { id: seekerId } });
      await prisma.staff.deleteMany({ where: { id: staffId } });
    }
    if (app) await app.close();
  });

  it('the switch is off by default (no row)', async () => {
    await expect(switches.isOn('automatic_hits')).resolves.toBe(false);
  });

  // Owner, 28 Dec 2026: the switch gates only the hits the system records by itself; a staff member's third hit forfeits.
  it('a hit the system records is counted but never switches the profile off', async () => {
    for (const reason of ['offer_rejected', 'interview_no_show', 'offer_declined']) {
      await jobSeekers.recordHit(seekerId, reason, 'system recorded', 'system');
    }
    const seeker = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: seekerId } });
    expect(seeker.hitCount).toBe(3);
    expect(seeker.status).toBe('active');
    const history = await prisma.statusHistory.findMany({ where: { subjectId: seekerId, toStatus: 'deactivated' } });
    expect(history).toHaveLength(0);
    const audits = await prisma.auditLog.findMany({ where: { entityCode: seekerCode, action: 'job_seeker.deactivated' } });
    expect(audits).toHaveLength(0);
  });

  it('a hit staff record at the limit forfeits the profile although the switch is off', async () => {
    await jobSeekers.recordHit(seekerId, 'offer_declined', 'staff recorded', staffId);
    const seeker = await prisma.jobSeeker.findUniqueOrThrow({ where: { id: seekerId } });
    expect(seeker.status).toBe('deactivated');
    const history = await prisma.statusHistory.findMany({ where: { subjectId: seekerId, toStatus: 'deactivated' } });
    expect(history).toHaveLength(1);
    expect(history[0].reason).toBe('forfeited_three_hits');
  });
});
