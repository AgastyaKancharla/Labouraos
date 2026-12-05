import { INestApplication, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ReferralService } from './referral.service';
import { verifiedOtpFor } from '../../test-support/verified-otp';
import { CreateReferralDto } from './dto/create-referral.dto';
import { SearchService } from '../screens-call-agent/search.service';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';

/**
 * A Team Lead reads only referral partners registered by their team. The registering
 * agent is kept on the partner; partners registered before that (none kept) are seen
 * by the CEO and Managers only. A Manager sees his own teams' partners and those (rev 182).
 */
describe('Referral partners: Team Lead reads only their team\'s', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let referrals: ReferralService;
  let search: SearchService;
  const stamp = String(Date.now());
  const staff: Record<string, { id: string; role: string }> = {};
  const referralIds: string[] = [];
  const byName: Record<string, string> = {};

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    referrals = app.get(ReferralService);
    search = app.get(SearchService);
    const make = async (key: string, role: string, teamLeadId: string | null = null) => {
      const row = await prisma.staff.create({
        data: { code: `RTS-${key}-${stamp}`, name: `Ref ${key}`, email: `rts-${key.toLowerCase()}-${stamp}@laboura.local`, passwordHash: 'x', role, city: 'Bengaluru', teamLeadId },
      });
      staff[key] = { id: row.id, role };
    };
    await make('CEO', 'ceo');
    await make('MGR', 'manager');
    await make('TL', 'team_lead');
    await make('OTHERTL', 'team_lead');
    await make('MINE', 'call_agent', staff.TL.id);
    await make('THEIRS', 'field_agent', staff.OTHERTL.id);

    let n = 0;
    const partner = async (name: string, registeredByStaffId: string | null) => {
      n += 1;
      const row = await prisma.referral.create({
        data: { code: `RF-RTS-${stamp}-${n}`, name: `Quokka ${name}`, phone: `+9191${stamp.slice(-6)}${String(n).padStart(2, '0')}`, city: 'Bengaluru', registeredByStaffId },
      });
      referralIds.push(row.id);
      byName[name] = row.id;
    };
    await partner('mine', staff.MINE.id);
    await partner('byLead', staff.TL.id);
    await partner('theirs', staff.THEIRS.id);
    await partner('old', null);
  }, 60000);

  afterAll(async () => {
    await prisma.referral.deleteMany({ where: { id: { in: referralIds } } });
    const ids = Object.values(staff).map((s) => s.id);
    await prisma.auditLog.deleteMany({ where: { actorId: { in: ids } } });
    await prisma.staff.updateMany({ where: { id: { in: ids } }, data: { teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: ids } } });
    await app.close();
  });

  const as = (key: string) => ({ id: staff[key].id, role: staff[key].role });
  const listed = async (key: string) => {
    const rows = await referrals.findAll(as(key));
    return Object.entries(byName).filter(([, id]) => rows.some((r) => r.id === id)).map(([name]) => name).sort();
  };

  it('lists for a Team Lead only partners their team registered, never older unattributed ones', async () => {
    expect(await listed('TL')).toEqual(['byLead', 'mine']);
    expect(await listed('OTHERTL')).toEqual(['theirs']);
  });

  it('opens one only inside the team (404 otherwise)', async () => {
    await expect(referrals.findById(byName.mine, as('TL'))).resolves.toMatchObject({ id: byName.mine });
    await expect(referrals.findById(byName.theirs, as('TL'))).rejects.toBeInstanceOf(NotFoundException);
    await expect(referrals.findById(byName.old, as('TL'))).rejects.toBeInstanceOf(NotFoundException);
  });

  it('leaves the CEO every partner, old ones included', async () => {
    expect(await listed('CEO')).toEqual(['byLead', 'mine', 'old', 'theirs']);
    await expect(referrals.findById(byName.old, as('CEO'))).resolves.toMatchObject({ id: byName.old });
  });

  it("gives a Manager his own teams' partners and those with no owner yet (AGENTS.md §7, rev 182)", async () => {
    // No Team Lead reports to him yet: only the unattributed partner.
    expect(await listed('MGR')).toEqual(['old']);
    await expect(referrals.findById(byName.old, as('MGR'))).resolves.toMatchObject({ id: byName.old });
    await expect(referrals.findById(byName.mine, as('MGR'))).rejects.toBeInstanceOf(NotFoundException);
    await prisma.staff.update({ where: { id: staff.TL.id }, data: { reportsToId: staff.MGR.id } });
    try {
      expect(await listed('MGR')).toEqual(['byLead', 'mine', 'old']);
      await expect(referrals.findById(byName.theirs, as('MGR'))).rejects.toBeInstanceOf(NotFoundException);
      const res = await search.search({ sub: staff.MGR.id, role: 'manager', code: 'MGR', email: null } as JwtPayload, 'quokka', 'referral');
      const found = Object.entries(byName).filter(([, id]) => res.results.some((r) => r.id === id)).map(([name]) => name).sort();
      expect(found).toEqual(['byLead', 'mine', 'old']);
    } finally {
      await prisma.staff.update({ where: { id: staff.TL.id }, data: { reportsToId: null } });
    }
  });

  it('applies the same scope to the search bar', async () => {
    const found = async (key: string) => {
      const res = await search.search({ sub: staff[key].id, role: staff[key].role, code: key, email: null } as JwtPayload, 'quokka', 'referral');
      return Object.entries(byName).filter(([, id]) => res.results.some((r) => r.id === id)).map(([name]) => name).sort();
    };
    expect(await found('TL')).toEqual(['byLead', 'mine']);
    expect(await found('CEO')).toEqual(['byLead', 'mine', 'old', 'theirs']);
  });

  // 4 Dec role-scope audit, open item: a partner assigned to the team (rev 194) was not found by
  // the Team Lead's search, which matched only who registered him (own-team.ts personOwners).
  it("finds a partner assigned to the Team Lead's team in the search bar, and not one assigned elsewhere", async () => {
    const found = async (key: string) => {
      const res = await search.search({ sub: staff[key].id, role: staff[key].role, code: key, email: null } as JwtPayload, 'quokka', 'referral');
      return Object.entries(byName).filter(([, id]) => res.results.some((r) => r.id === id)).map(([name]) => name).sort();
    };
    await prisma.referral.update({ where: { id: byName.old }, data: { assignedStaffId: staff.MINE.id } });
    try {
      expect(await found('TL')).toEqual(['byLead', 'mine', 'old']);
      expect(await found('OTHERTL')).toEqual(['theirs']);
    } finally {
      await prisma.referral.update({ where: { id: byName.old }, data: { assignedStaffId: null } });
    }
  });

  it('records the agent who registers a partner', async () => {
    const phone = `+9190${stamp.slice(-6)}77`;
    const created = await referrals.create(
      {
        name: 'New Partner',
        phone,
        type: 'individual',
        whatsappPhone: phone,
        language: 'en',
        individualRole: 'shop_staff',
        locality: 'Indiranagar',
        pincode: '560038',
        heardFrom: 'field_visit',
        otpRequestId: await verifiedOtpFor(app, phone),
        city: 'Bengaluru',
      } as CreateReferralDto,
      staff.MINE.id,
    );
    referralIds.push(created.id);
    expect(created.registeredByStaffId).toBe(staff.MINE.id);
    await expect(referrals.findById(created.id, as('TL'))).resolves.toMatchObject({ id: created.id });
  });
});
