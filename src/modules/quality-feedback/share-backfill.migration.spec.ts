import { readFileSync } from 'fs';
import { join } from 'path';
import { PrismaClient } from '@prisma/client';

jest.setTimeout(60000);

const SQL = readFileSync(join(__dirname, '..', '..', '..', 'prisma', 'migrations', '20261224000100_audit_feedback_share_backfill', 'migration.sql'), 'utf8');

describe('the release migration that starts the review windows when "My quality" goes live (audit feedback PR 4)', () => {
  const prisma = new PrismaClient();
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const callIds: string[] = [];

  afterAll(async () => {
    await prisma.callQualityScore.deleteMany({ where: { callRecordId: { in: callIds } } });
    await prisma.callRecord.deleteMany({ where: { id: { in: callIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await prisma.$disconnect();
  });

  it('is data only: one UPDATE of sharedAt, no table or column change', () => {
    const code = SQL.split('\n').filter((line) => !line.trim().startsWith('--')).join('\n');
    expect(code.match(/\b(CREATE|ALTER|DROP)\b/gi)).toBeNull();
    expect(code.match(/\bUPDATE\b/gi)).toHaveLength(1);
    expect(code).toContain('"sharedAt"');
  });

  it('gives every review the agent has not opened or confirmed the release time, and leaves the others alone', async () => {
    const agent = await prisma.staff.create({ data: { code: `BF-${stamp}-1`, name: 'Backfill Agent', email: `bf1.${stamp}@laboura.local`, passwordHash: 'hash', role: 'call_agent', status: 'active' } });
    const auditor = await prisma.staff.create({ data: { code: `BF-${stamp}-2`, name: 'Backfill Lead', email: `bf2.${stamp}@laboura.local`, passwordHash: 'hash', role: 'team_lead', status: 'active' } });
    staffIds.push(agent.id, auditor.id);
    const old = new Date('2026-12-01T06:00:00.000Z');
    const make = async (n: number, over: { sharedAt: Date | null; firstSeenAt?: Date; acknowledgedAt?: Date }) => {
      const call = await prisma.callRecord.create({
        data: { code: `CR-BF-${stamp}-${n}`, provider: 'mock', providerCallId: `bf-${stamp}-${n}`, staffId: agent.id, direction: 'outbound', providerStatus: 'completed', answered: true, durationSec: 60, createdAt: old },
      });
      callIds.push(call.id);
      return prisma.callQualityScore.create({ data: { callRecordId: call.id, staffId: agent.id, scoredByStaffId: auditor.id, checks: [], score: 80, createdAt: old, ...over } });
    };
    const unseen = await make(1, { sharedAt: old });
    const never = await make(2, { sharedAt: null });
    const seenAt = new Date('2026-12-02T06:00:00.000Z');
    const seen = await make(3, { sharedAt: old, firstSeenAt: seenAt });
    const confirmed = await make(4, { sharedAt: old, acknowledgedAt: seenAt });
    const before = Date.now();
    await prisma.$executeRawUnsafe(SQL);
    const row = (id: string) => prisma.callQualityScore.findUniqueOrThrow({ where: { id } });
    for (const id of [unseen.id, never.id]) {
      const r = await row(id);
      expect(r.sharedAt).not.toBeNull();
      expect((r.sharedAt as Date).getTime()).toBeGreaterThanOrEqual(before - 5000);
    }
    expect((await row(seen.id)).sharedAt?.getTime()).toBe(old.getTime());
    expect((await row(confirmed.id)).sharedAt?.getTime()).toBe(old.getTime());
  });
});
