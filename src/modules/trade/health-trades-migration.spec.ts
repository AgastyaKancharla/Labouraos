import { readFileSync } from 'fs';
import { join } from 'path';
import { PrismaClient } from '@prisma/client';
import { HEALTH_TRADES, TRADE_CATALOGUE } from './trade-catalogue';
import { tradeNameKey } from './trade.service';

jest.setTimeout(60000);

const SQL = readFileSync(join(__dirname, '..', '..', '..', 'prisma', 'migrations', '20270116000300_health_trades_and_cleanup', 'migration.sql'), 'utf8');

/** Owner, 21 Dec 2026: healthcare trades (data migration, so production and the testing server get them on deploy). */
describe('healthcare trades migration (20270116000300)', () => {
  const prisma = new PrismaClient();
  const stamp = `${Date.now()}`;
  const seekerIds: string[] = [];
  const vacancyIds: string[] = [];
  let businessId: string | null = null;
  const OLD_KEYS = ['nurshing home helper', 'lab tech'];

  const cleanupOld = async () => {
    await prisma.trade.deleteMany({ where: { nameKey: { in: OLD_KEYS } } });
  };

  beforeAll(async () => {
    await cleanupOld();
    await prisma.$executeRawUnsafe(SQL);
  });

  afterAll(async () => {
    await prisma.auditLog.deleteMany({ where: { entityCode: { in: [...seekerIds.map((id) => `JS-HT-${stamp}-${id.slice(0, 2)}`)] } } });
    await prisma.vacancy.deleteMany({ where: { id: { in: vacancyIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    if (businessId) await prisma.business.deleteMany({ where: { id: businessId } });
    await cleanupOld();
    await prisma.$disconnect();
  });

  it('is data only: no table or column change, nothing renamed or deleted', () => {
    const code = SQL.split('\n').filter((line) => !line.trim().startsWith('--')).join('\n');
    expect(code.match(/\b(CREATE\s+(TABLE|INDEX)|ALTER\s+TABLE|DROP\s+(TABLE|COLUMN|INDEX|CONSTRAINT)|TRUNCATE|DELETE\s+FROM\s+"(Trade|JobSeeker|Vacancy|JobSeekerTrade)")/gi)).toBeNull();
    expect(code).not.toMatch(/SET "name"|SET "nameKey"/);
  });

  it('the 14 new trades exist with the right level, group, collar and fresher / experienced pay', async () => {
    expect(HEALTH_TRADES).toHaveLength(14);
    for (const [index, t] of HEALTH_TRADES.entries()) {
      const row = await prisma.trade.findUnique({ where: { nameKey: tradeNameKey(t.name) } });
      expect([t.name, row?.name]).toEqual([t.name, t.name]);
      expect(row).toMatchObject({
        active: true,
        category: t.category,
        collar: t.collar,
        minimumWageLevel: t.level,
        sortOrder: 145 + index,
        fresherMinPaise: t.fresher[0] * 100,
        fresherMaxPaise: t.fresher[1] * 100,
        experiencedMinPaise: t.experienced[0] * 100,
        experiencedMaxPaise: t.experienced[1] * 100,
        experiencedFromYears: t.experiencedFromYears,
        salaryMinPaise: t.fresher[0] * 100,
        salaryMaxPaise: t.experienced[1] * 100,
        payTip: t.tip,
      });
      expect(new Set(row?.alsoCalled)).toEqual(new Set(t.alsoCalled));
    }
    const ward = await prisma.trade.findUniqueOrThrow({ where: { nameKey: 'ward boy / aaya (gda)' } });
    expect([ward.fresherMinPaise, ward.fresherMaxPaise, ward.experiencedMinPaise, ward.experiencedMaxPaise]).toEqual([1400000, 1900000, 1800000, 2500000]);
    const driver = await prisma.trade.findUniqueOrThrow({ where: { nameKey: 'ambulance driver' } });
    expect(driver.category).toBe('Driving & delivery');
  });

  it('every "also called" name belongs to one active trade only, at most 12 each; Nurse no longer has anm', async () => {
    const trades = await prisma.trade.findMany({ where: { active: true } });
    const owner = new Map<string, string>();
    for (const t of trades) {
      expect(t.alsoCalled.length).toBeLessThanOrEqual(12);
      for (const a of t.alsoCalled) {
        expect([a, owner.get(a) ?? t.name]).toEqual([a, t.name]);
        owner.set(a, t.name);
      }
    }
    const byName = (n: string) => trades.find((t) => t.nameKey === tradeNameKey(n));
    const nurse = byName('Nurse');
    if (nurse) {
      expect(nurse.alsoCalled).not.toContain('anm');
      expect(nurse.alsoCalled).toEqual(expect.arrayContaining(['staff nurse', 'gnm', 'sister', 'icu nurse', 'daadi', 'shushrushaki']));
      expect(nurse.payTip).toContain('Karnataka Nursing Council registration.');
      expect((nurse.payTip ?? '').length).toBeLessThanOrEqual(300);
      expect((nurse.payTip ?? '').match(/Nursing Council/g)).toHaveLength(1);
    }
    expect(owner.get('anm')).toBe('Nursing assistant / ANM');
    expect(owner.get('gda')).toBe('Ward boy / aaya (GDA)');
    expect(owner.get('ward boy')).toBe('Ward boy / aaya (GDA)');
    expect(owner.get('aaya')).toBeUndefined();
    const pca = byName('Patient care attendant');
    if (pca) {
      for (const gone of ['ward boy', 'ward aaya', 'gda', 'nursing attendant']) expect(pca.alsoCalled).not.toContain(gone);
      expect(pca.alsoCalled).toEqual(expect.arrayContaining(['caregiver', 'elder care', 'home attendant', 'home care', 'aaraike', 'old age care']));
      expect(pca.experiencedMinPaise).toBe(2000000);
      expect(pca.experiencedMaxPaise).toBe(3000000);
    }
    const nanny = byName('Caretaker / nanny');
    if (nanny) expect(nanny.alsoCalled).toEqual(expect.arrayContaining(['ayah', 'bananthi', 'newborn care', 'baby massage', 'postnatal care']));
    const housekeeping = byName('Housekeeping');
    if (housekeeping) expect(housekeeping.alsoCalled).toEqual(expect.arrayContaining(['hospital housekeeping', 'hospital cleaner']));
  });

  it('the catalogue and the migration agree on the new names, and the catalogue keeps every alias on one trade', () => {
    for (const t of HEALTH_TRADES) expect(SQL).toContain(`'${t.name.replace(/'/g, "''")}'`);
    const owner = new Map<string, string>();
    for (const t of TRADE_CATALOGUE) for (const a of t.alsoCalled) {
      expect([a, owner.get(a) ?? t.name]).toEqual([a, t.name]);
      owner.set(a, t.name);
    }
    expect(owner.get('anm')).toBe('Nursing assistant / ANM');
  });

  it('running it again changes nothing (safe to repeat)', async () => {
    const snapshot = async () => (await prisma.trade.findMany({ orderBy: { nameKey: 'asc' }, select: { nameKey: true, active: true, alsoCalled: true, payTip: true, experiencedMaxPaise: true, salaryMaxPaise: true } }));
    const before = await snapshot();
    await prisma.$executeRawUnsafe(SQL);
    expect(await snapshot()).toEqual(before);
  });

  it('"Nurshing Home Helper" job seekers and vacancies move to Ward boy / aaya (GDA), floors follow, the old trade goes inactive', async () => {
    const old = await prisma.trade.create({
      data: { name: 'Nurshing Home Helper', nameKey: 'nurshing home helper', salaryMinPaise: 2000000, salaryMaxPaise: 3000000, minimumWageLevel: 'unskilled' },
    });
    const lab = await prisma.trade.create({
      data: { name: 'Lab Tech', nameKey: 'lab tech', salaryMinPaise: 1500000, salaryMaxPaise: 2000000, minimumWageLevel: 'unskilled' },
    });
    const seeker = (key: string, extra: Record<string, unknown> = {}) =>
      prisma.jobSeeker.create({
        data: { code: `JS-HT-${stamp}-${key}`, name: `Health ${key}`, phone: `+919${stamp.slice(-8)}${key === 'aa' ? '1' : key === 'bb' ? '2' : '3'}`, minSalary: 3000000, maxSalary: 3500000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'active', guaranteeFloorPaise: 3000000, ...extra },
      });
    const a = await seeker('aa');
    const b = await seeker('bb');
    const paid = await seeker('cc', { paymentReceivedAt: new Date('2026-12-10T05:00:00Z') });
    seekerIds.push(a.id, b.id, paid.id);
    await prisma.jobSeekerTrade.createMany({
      data: [
        { jobSeekerId: a.id, trade: 'Nurshing Home Helper', isPrimary: true, yearsExperience: 1 },
        { jobSeekerId: b.id, trade: 'nurshing home helper', isPrimary: true, yearsExperience: 3 },
        { jobSeekerId: b.id, trade: 'Ward boy / aaya (GDA)', isPrimary: false, yearsExperience: 0 },
        { jobSeekerId: paid.id, trade: 'NURSHING HOME HELPER', isPrimary: true, yearsExperience: 0 },
      ],
    });
    const business = await prisma.business.create({ data: { code: `BZ-HT-${stamp}`, name: 'Health Test Nursing Home', phone: `+918${stamp.slice(-8)}0`, ownerName: 'Owner' } });
    businessId = business.id;
    const vacancy = await prisma.vacancy.create({ data: { code: `VC-HT-${stamp}`, businessId: business.id, tradeSkill: 'nurshing home helper', status: 'open', headcount: 1 } });
    vacancyIds.push(vacancy.id);

    await prisma.$executeRawUnsafe(SQL);

    const tradesOf = async (id: string) => (await prisma.jobSeekerTrade.findMany({ where: { jobSeekerId: id }, orderBy: { trade: 'asc' } })).map((t) => [t.trade, t.isPrimary, t.yearsExperience]);
    expect(await tradesOf(a.id)).toEqual([['Ward boy / aaya (GDA)', true, 1]]);
    // Has both: the listed trade takes primary and the longer experience; the old row stays, not primary (no row deleted).
    expect(await tradesOf(b.id)).toEqual([['nurshing home helper', false, 3], ['Ward boy / aaya (GDA)', true, 3]]);
    expect(await tradesOf(paid.id)).toEqual([['Ward boy / aaya (GDA)', true, 0]]);
    expect((await prisma.vacancy.findUniqueOrThrow({ where: { id: vacancy.id } })).tradeSkill).toBe('Ward boy / aaya (GDA)');
    // Unpaid: the floor follows the new trade's top figure (₹25,000); paid: the frozen floor never moves.
    expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: a.id } })).guaranteeFloorPaise).toBe(2500000);
    expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: b.id } })).guaranteeFloorPaise).toBe(2500000);
    expect((await prisma.jobSeeker.findUniqueOrThrow({ where: { id: paid.id } })).guaranteeFloorPaise).toBe(3000000);
    expect((await prisma.trade.findUniqueOrThrow({ where: { id: old.id } })).active).toBe(false);
    expect((await prisma.trade.findUniqueOrThrow({ where: { id: lab.id } })).active).toBe(false);
    const ward = await prisma.trade.findUniqueOrThrow({ where: { nameKey: 'ward boy / aaya (gda)' } });
    expect(ward.alsoCalled).toContain('nursing home helper');
    const audit = await prisma.auditLog.findMany({ where: { entityType: 'trade', entityCode: old.id } });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: 'trade.merged_by_migration', actorId: 'system' });
    expect(audit[0].after).toMatchObject({ tradeName: 'Ward boy / aaya (GDA)', jobSeekerTradesRewritten: 2, vacanciesRewritten: 1 });
    await prisma.auditLog.deleteMany({ where: { entityType: 'trade', entityCode: { in: [old.id, lab.id] } } });
    await prisma.auditLog.deleteMany({ where: { action: 'job_seeker.guarantee_floor_recalculated', entityCode: { startsWith: `JS-HT-${stamp}` } } });
  });
});
