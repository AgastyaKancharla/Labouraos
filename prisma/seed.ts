import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { zoneForBusiness } from '../src/modules/trade/minimum-wage';
import { EXISTING_TRADES, TRADE_CATALOGUE } from '../src/modules/trade/trade-catalogue';

const ALLOWED_ENVIRONMENTS = new Set(['development', 'test']);

// The trade list and its pay tips (owner, 20 Dec 2026): src/modules/trade/trade-catalogue.ts, the same figures the
// migration 20270113000100_trade_pay_tips writes. Levels reviewed against the Karnataka notification of 22 May 2026.

/**
 * Validates that database seeding is permitted in the current environment.
 *
 * RATIONALE (Phase 6.5 Task 10):
 * The script creates admin accounts whose addresses are published in a public repository,
 * and because the CEO bootstrap endpoint refuses to run once any staff row exists,
 * seeding a live database would permanently disable the bootstrap path.
 *
 * Fails closed unless NODE_ENV is explicitly 'development' or 'test'.
 */
export function assertSeedAllowed(env?: string): void {
  const actualEnv = arguments.length === 0 ? process.env.NODE_ENV : env;
  if (!actualEnv || !ALLOWED_ENVIRONMENTS.has(actualEnv)) {
    const foundValue = actualEnv === undefined ? 'undefined (unset)' : `"${actualEnv}"`;
    throw new Error(
      `Refusing to seed database: NODE_ENV must be explicitly 'development' or 'test', but found ${foundValue}. Seeding live or staging databases is prohibited.`,
    );
  }
}

/** Hosts that can only be a database on this computer (or its local Docker network). */
const LOCAL_DATABASE_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', 'host.docker.internal', 'postgres', 'db']);

/**
 * M7: the seed creates CEO, Manager and Finance accounts with a password that
 * is published in this repository. It refuses any database that is not on
 * this computer, whatever NODE_ENV says, so a laptop whose .env points at the
 * live Supabase can never be seeded by mistake.
 */
export function assertSeedDatabaseIsLocal(databaseUrl: string | undefined = process.env.DATABASE_URL): void {
  let host = '';
  try {
    host = databaseUrl ? new URL(databaseUrl).hostname.toLowerCase() : '';
  } catch {
    host = '';
  }
  if (!host || !LOCAL_DATABASE_HOSTS.has(host)) {
    throw new Error(
      `Refusing to seed database: DATABASE_URL must point at a database on this computer (localhost), but found ${host ? `"${host}"` : 'no usable address'}. The seed's accounts use a published password and must never reach a hosted database.`,
    );
  }
}

/**
 * The seed finds its demo business and job seekers by phone but creates them
 * with fixed codes (BZ-00001, JS-00001, ...). When the tests run in one
 * database, a test that ran earlier may already hold one of those codes on a
 * record with another phone, and the create fails with "Unique constraint
 * failed on the fields: (code)". Move such a leftover record to a free code
 * first. The seed only ever runs on a local development or test database.
 */
async function freeSeedBusinessCode(prisma: PrismaClient, code: string, phone: string) {
  await prisma.business.updateMany({
    where: { code, NOT: { phone } },
    data: { code: `${code}-moved-${Date.now()}` },
  });
}

async function freeSeedJobSeekerCode(prisma: PrismaClient, code: string, phone: string) {
  await prisma.jobSeeker.updateMany({
    where: { code, NOT: { phone } },
    data: { code: `${code}-moved-${Date.now()}` },
  });
}

async function seedPrimaryTrade(prisma: PrismaClient, jobSeekerId: string, trade: string) {
  await prisma.jobSeekerTrade.updateMany({
    where: { jobSeekerId },
    data: { isPrimary: false },
  });
  await prisma.jobSeekerTrade.upsert({
    where: { jobSeekerId_trade: { jobSeekerId, trade } },
    update: { isPrimary: true },
    create: { jobSeekerId, trade, isPrimary: true },
  });
}

async function seedIdentityVerification(
  prisma: PrismaClient,
  jobSeekerId: string,
  status: string,
  vendorReference: string,
) {
  const existing = await prisma.identityVerification.findFirst({
    where: { jobSeekerId, vendorReference },
  });
  if (existing) {
    await prisma.identityVerification.update({
      where: { id: existing.id },
      data: { status },
    });
    return;
  }
  // Sample rows only: vendor seed_sample never counts as "verified by UIDAI" (only a signed
  // Secure QR — vendor uidai_secure_qr — does), so no screen shows the UIDAI badge for them.
  await prisma.identityVerification.create({
    data: {
      jobSeekerId,
      method: 'aadhaar_qr',
      vendor: 'seed_sample',
      vendorReference,
      status,
      nameMatches: status === 'verified' ? true : null,
      isAdult: status === 'verified' ? true : null,
      verifiedAt: status === 'verified' ? new Date('2026-06-01T09:35:00.000Z') : null,
    },
  });
}

export async function seed(prismaClient?: PrismaClient) {
  assertSeedAllowed();
  assertSeedDatabaseIsLocal();

  const prisma = prismaClient ?? new PrismaClient();
  const defaultPassword = 'Password123!Secure';
  const passwordHash = await bcrypt.hash(defaultPassword, 10);

  try {
    // Phase 20 Task 2: seed the managed trade list without overwriting CEO edits.
    // The 16 original trades keep their market range (salaryMin/Max); a new trade's range is fresher min to experienced max.
    const originalRange: Record<string, [number, number]> = {
      Housekeeping: [1600000, 2300000], Cook: [1800000, 3000000], 'Kitchen helper': [1500000, 2000000], Waiter: [1500000, 2200000],
      Driver: [2000000, 3000000], 'Delivery rider': [2200000, 3500000], 'Security guard': [1700000, 2400000], Electrician: [2100000, 3200000],
      Plumber: [2000000, 3000000], Carpenter: [2000000, 3200000], Painter: [1800000, 2800000], 'AC technician': [2000000, 3000000],
      'Helper / loader': [1500000, 2200000], 'Warehouse packer': [1900000, 2700000], 'Retail staff': [1500000, 2200000], 'Caretaker / nanny': [1500000, 2300000],
    };
    for (const [index, trade] of TRADE_CATALOGUE.entries()) {
      const nameKey = trade.name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-IN');
      const [salaryMinPaise, salaryMaxPaise] = originalRange[trade.name] ?? [trade.fresher[0] * 100, trade.experienced[1] * 100];
      await prisma.trade.upsert({
        where: { nameKey },
        update: {},
        create: {
          name: trade.name, nameKey, salaryMinPaise, salaryMaxPaise, minimumWageLevel: trade.level,
          sortOrder: index < EXISTING_TRADES.length ? index + 1 : 100 + index - EXISTING_TRADES.length,
          category: trade.category, collar: trade.collar,
          fresherMinPaise: trade.fresher[0] * 100, fresherMaxPaise: trade.fresher[1] * 100,
          experiencedMinPaise: trade.experienced[0] * 100, experiencedMaxPaise: trade.experienced[1] * 100,
          experiencedFromYears: trade.experiencedFromYears, alsoCalled: trade.alsoCalled, payTip: trade.tip || null,
        },
      });
    }

    // 0. PricingPolicy (Phase 9 Task 2)
    const existingPolicy = await prisma.pricingPolicy.findFirst();
    if (!existingPolicy) {
      await prisma.pricingPolicy.create({
        data: {
          activationFeePaise: 49900,
          // 1 Dec 2026 (owner): 15% of the first month's salary, GST off until GST registration,
          // ₹150 referral reward at joining, first hire ₹499 (column default).
          placementFeePercent: 15,
          gstPercent: 0,
          referralPayoutPaise: 15000,
          jobSeekerGuaranteeDays: 30,
          offerReplyHours: 48,
          maxHits: 3,
          interviewResultDeadline: '20:00', // no longer read (12 Dec 2026); column kept
          interviewResultEscalateHours: 24,
          placementPaymentDueHours: 24,
          replacementWindowDays: 60,
          replacementSearchDays: 15,
          maxFreeReplacements: 2,
          maxReplacementRejections: 2,
          claimReportDays: 7,
          claimDecisionHours: 48,
          noBypassMonths: 12,
          // 2 Dec 2026 (owner): the bypass charge is 15% of the first month's salary in total, no penalty on top.
          // Owner 5 Dec 2026: 50% on top of the fee (15% × 1.5 = 22.5%).
          noBypassPenaltyPercent: 50,
          payoutDetailsCoolingHours: 48,
          idleLogoutMinutes: 60,
          maxSessionMinutes: 120,
          loginCodeValidMinutes: 5,
          failedLoginLimit: 5,
          lockoutMinutes: 15,
          callingHoursStart: '09:00',
          callingHoursEnd: '21:00',
          followUpGraceDays: 2,
          patternWindowDays: 60,
          patternBusinessMinInterviews: 5,
          patternStopDays: 30,
          patternAgentMinInterviews: 10,
          patternAgentRejectionPercent: 80,
          matchPageSize: 3,
          salaryDaysPerMonth: 26,
          matchingWeights: {
            clock: 30,
            distance: 20,
            experience: 15,
            salary: 15,
            reliability: 10,
            completeness: 5,
            pastResults: 5,
          },
          adultMinimumAge: 18,
          duplicateBusinessRadiusMeters: 50,
          areaAutoFillMaxMeters: 1000,
          consentWithdrawalCallWindowMinutes: 60,
          walkInStart: '10:30',
          walkInEnd: '18:00',
        },
      });
    }

    // 1. Staff Members (one of each role)
    // 1a. CEO
    const ceo = await prisma.staff.upsert({
      where: { email: 'ceo@laboura.local' },
      update: {
        name: 'Arjun Mehta',
        role: 'ceo',
        city: 'Bengaluru',
      },
      create: {
        code: 'CEO-00001',
        name: 'Arjun Mehta',
        email: 'ceo@laboura.local',
        passwordHash,
        role: 'ceo',
        city: 'Bengaluru',
      },
    });

    // 1b. Manager
    const manager = await prisma.staff.upsert({
      where: { email: 'manager@laboura.local' },
      update: {
        name: 'Priya Sharma',
        role: 'manager',
        city: 'Bengaluru',
        reportsToId: ceo.id,
      },
      create: {
        code: 'MGR-00001',
        name: 'Priya Sharma',
        email: 'manager@laboura.local',
        passwordHash,
        role: 'manager',
        city: 'Bengaluru',
        reportsToId: ceo.id,
      },
    });

    // 1c. Team Lead
    const teamLead = await prisma.staff.upsert({
      where: { email: 'lead.koramangala@laboura.local' },
      update: {
        name: 'Vikram Rao',
        role: 'team_lead',
        city: 'Bengaluru',
        reportsToId: manager.id,
      },
      create: {
        code: 'TL-00001',
        name: 'Vikram Rao',
        email: 'lead.koramangala@laboura.local',
        passwordHash,
        role: 'team_lead',
        city: 'Bengaluru',
        reportsToId: manager.id,
      },
    });

    // 1d. Call Agent (under Team Lead)
    const callAgent = await prisma.staff.upsert({
      where: { email: 'call.agent@laboura.local' },
      update: {
        name: 'Deepa Nair',
        role: 'call_agent',
        city: 'Bengaluru',
        teamLeadId: teamLead.id,
        reportsToId: teamLead.id,
      },
      create: {
        code: 'CA-00001',
        name: 'Deepa Nair',
        email: 'call.agent@laboura.local',
        passwordHash,
        role: 'call_agent',
        city: 'Bengaluru',
        teamLeadId: teamLead.id,
        reportsToId: teamLead.id,
      },
    });

    // 1e. Field Agent (under Team Lead)
    const fieldAgent = await prisma.staff.upsert({
      where: { email: 'field.agent@laboura.local' },
      update: {
        name: 'Kiran Kumar',
        role: 'field_agent',
        city: 'Bengaluru',
        teamLeadId: teamLead.id,
        reportsToId: teamLead.id,
      },
      create: {
        code: 'FA-00001',
        name: 'Kiran Kumar',
        email: 'field.agent@laboura.local',
        passwordHash,
        role: 'field_agent',
        city: 'Bengaluru',
        teamLeadId: teamLead.id,
        reportsToId: teamLead.id,
      },
    });

    // 1f. Finance
    await prisma.staff.upsert({
      where: { email: 'finance@laboura.local' },
      update: {
        name: 'Sneha Patel',
        role: 'finance',
        city: 'Bengaluru',
        reportsToId: ceo.id,
      },
      create: {
        code: 'FIN-00001',
        name: 'Sneha Patel',
        email: 'finance@laboura.local',
        passwordHash,
        role: 'finance',
        city: 'Bengaluru',
        reportsToId: ceo.id,
      },
    });

    // Approved devices for non-management staff, so local login uses the staff code
    // and a device id printed below. Management (CEO, Manager, Finance) approves a
    // device with TOTP instead, so those accounts are not given a seed device.
    const seededDevices = [
      { staff: teamLead, deviceId: 'seed-device-TL-00001', approverId: manager.id },
      { staff: callAgent, deviceId: 'seed-device-CA-00001', approverId: teamLead.id },
      { staff: fieldAgent, deviceId: 'seed-device-FA-00001', approverId: teamLead.id },
    ];
    for (const row of seededDevices) {
      await prisma.staffDevice.upsert({
        where: { staffId_deviceId: { staffId: row.staff.id, deviceId: row.deviceId } },
        update: {
          status: 'approved',
          label: 'Seeded browser',
          platform: 'web',
          approvedByStaffId: row.approverId,
        },
        create: {
          staffId: row.staff.id,
          deviceId: row.deviceId,
          label: 'Seeded browser',
          platform: 'web',
          status: 'approved',
          requestedAt: new Date(),
          approvedAt: new Date(),
          approvedByStaffId: row.approverId,
        },
      });
      console.log(`Approved device for ${row.staff.code} (${row.staff.role}): ${row.deviceId}`);
    }
    console.log('Seeded staff log in with their staff code.');

    // 2. Businesses (different cities and localities)
    await freeSeedBusinessCode(prisma, 'BZ-00001', '+918011110001');
    const bz1 = await prisma.business.upsert({
      where: { phone: '+918011110001' },
      update: {
        name: 'Metro Facility Solutions',
        locality: 'Koramangala',
        city: 'Bengaluru',
        // Legal minimum wage zone from the address, as the app works it out (rev 193).
        minimumWageZone: zoneForBusiness({ city: 'Bengaluru', locality: 'Koramangala' }).zone,
        phoneVerified: true,
        latitude: 12.9352,
        longitude: 77.6245,
        geofenceFlag: false,
      },
      create: {
        code: 'BZ-00001',
        name: 'Metro Facility Solutions',
        phone: '+918011110001',
        phoneVerified: true,
        locality: 'Koramangala',
        city: 'Bengaluru',
        // Legal minimum wage zone from the address, as the app works it out (rev 193).
        minimumWageZone: zoneForBusiness({ city: 'Bengaluru', locality: 'Koramangala' }).zone,
        latitude: 12.9352,
        longitude: 77.6245,
        geofenceFlag: false,
      },
    });

    await freeSeedBusinessCode(prisma, 'BZ-00002', '+918011110002');

    const bz2 = await prisma.business.upsert({
      where: { phone: '+918011110002' },
      update: {
        name: 'Indira Retail Mart',
        locality: 'Indiranagar',
        city: 'Bengaluru',
        // Legal minimum wage zone from the address, as the app works it out (rev 193).
        minimumWageZone: zoneForBusiness({ city: 'Bengaluru', locality: 'Indiranagar' }).zone,
        phoneVerified: true,
        latitude: 12.9784,
        longitude: 77.6408,
        geofenceFlag: false,
      },
      create: {
        code: 'BZ-00002',
        name: 'Indira Retail Mart',
        phone: '+918011110002',
        phoneVerified: true,
        locality: 'Indiranagar',
        city: 'Bengaluru',
        // Legal minimum wage zone from the address, as the app works it out (rev 193).
        minimumWageZone: zoneForBusiness({ city: 'Bengaluru', locality: 'Indiranagar' }).zone,
        latitude: 12.9784,
        longitude: 77.6408,
        geofenceFlag: false,
      },
    });

    await freeSeedBusinessCode(prisma, 'BZ-00003', '+918211110003');

    const bz3 = await prisma.business.upsert({
      where: { phone: '+918211110003' },
      update: {
        name: 'Mysuru Industrial Fabrications',
        locality: 'Hebbal Industrial',
        city: 'Mysuru',
        // Legal minimum wage zone from the address, as the app works it out (rev 193).
        minimumWageZone: zoneForBusiness({ city: 'Mysuru', locality: 'Hebbal Industrial' }).zone,
        phoneVerified: true,
        latitude: 12.3051,
        longitude: 76.6551,
        geofenceFlag: true,
      },
      create: {
        code: 'BZ-00003',
        name: 'Mysuru Industrial Fabrications',
        phone: '+918211110003',
        phoneVerified: true,
        locality: 'Hebbal Industrial',
        city: 'Mysuru',
        // Legal minimum wage zone from the address, as the app works it out (rev 193).
        minimumWageZone: zoneForBusiness({ city: 'Mysuru', locality: 'Hebbal Industrial' }).zone,
        latitude: 12.3051,
        longitude: 76.6551,
        geofenceFlag: true,
      },
    });

    // BusinessVisit for bz3 to record geofence mismatch
    await prisma.businessVisit.deleteMany({
      where: { businessId: bz3.id },
    });
    await prisma.businessVisit.create({
      data: {
        businessId: bz3.id,
        staffId: fieldAgent.id,
        latitude: 12.9352, // 140km away from Mysuru registered address
        longitude: 77.6245,
        selfieUrl: 'https://storage.laboura.local/selfies/seed_bz3.jpg',
        selfieHash: 'hash_seed_bz3_geofence',
        geofenceFlag: true,
      },
    });

    // 2b. Vacancies (1-2 per business)
    const vc1 = await prisma.vacancy.upsert({
      where: { code: 'VC-00001' },
      update: {
        tradeSkill: 'Electrician',
        salaryMinPaise: 2200000,
        headcount: 2,
        status: 'open',
      },
      create: {
        code: 'VC-00001',
        city: bz1.city,
        businessId: bz1.id,
        capturedByStaffId: fieldAgent.id,
        tradeSkill: 'Electrician',
        salaryMinPaise: 2200000,
        headcount: 2,
        status: 'open',
      },
    });

    const vc2 = await prisma.vacancy.upsert({
      where: { code: 'VC-00002' },
      update: {
        tradeSkill: 'Plumber',
        salaryMinPaise: 2000000,
        headcount: 1,
        status: 'open',
      },
      create: {
        code: 'VC-00002',
        city: bz1.city,
        businessId: bz1.id,
        capturedByStaffId: fieldAgent.id,
        tradeSkill: 'Plumber',
        salaryMinPaise: 2000000,
        headcount: 1,
        status: 'open',
      },
    });

    const vc3 = await prisma.vacancy.upsert({
      where: { code: 'VC-00003' },
      update: {
        tradeSkill: 'Painter',
        salaryMinPaise: 1800000,
        headcount: 1,
        status: 'open',
      },
      create: {
        code: 'VC-00003',
        city: bz2.city,
        businessId: bz2.id,
        capturedByStaffId: callAgent.id,
        tradeSkill: 'Painter',
        salaryMinPaise: 1800000,
        headcount: 1,
        status: 'open',
      },
    });

    const vc4 = await prisma.vacancy.upsert({
      where: { code: 'VC-00004' },
      update: {
        tradeSkill: 'Welder',
        salaryMinPaise: 2400000,
        headcount: 1,
        status: 'open',
      },
      create: {
        code: 'VC-00004',
        city: bz3.city,
        businessId: bz3.id,
        capturedByStaffId: fieldAgent.id,
        tradeSkill: 'Welder',
        salaryMinPaise: 2400000,
        headcount: 1,
        status: 'open',
      },
    });

    // 3. Referral Partners
    const referral = await prisma.referral.upsert({
      where: { code: 'RF-00001' },
      update: {
        name: 'Rajesh Sharma',
        phone: '+919800000001',
        type: 'individual',
        city: 'Bengaluru',
      },
      create: {
        code: 'RF-00001',
        name: 'Rajesh Sharma',
        phone: '+919800000001',
        phoneVerified: true,
        type: 'individual',
        city: 'Bengaluru',
      },
    });

    // 4. Job Seekers (different cities and statuses: active, pending_payment)
    await freeSeedJobSeekerCode(prisma, 'JS-00001', '+919900000001');
    const js1 = await prisma.jobSeeker.upsert({
      where: { phone: '+919900000001' },
      update: {
        name: 'Suresh Gowda',
        minSalary: 1800000,
        maxSalary: 2500000,
        status: 'active',
        paymentReceivedAt: new Date('2026-06-01T10:00:00.000Z'), guaranteeStartsAt: new Date('2026-06-01T10:00:00.000Z'),
        referredById: referral.id,
        city: 'Bengaluru',
      },
      create: {
        code: 'JS-00001',
        name: 'Suresh Gowda',
        phone: '+919900000001',
        phoneVerified: true,
        minSalary: 1800000,
        maxSalary: 2500000,
        preferredCallWindowStart: '09:00',
        preferredCallWindowEnd: '18:00',
        status: 'active',
        paymentReceivedAt: new Date('2026-06-01T10:00:00.000Z'), guaranteeStartsAt: new Date('2026-06-01T10:00:00.000Z'),
        hitCount: 0,
        referredById: referral.id,
        city: 'Bengaluru',
      },
    });
    await seedPrimaryTrade(prisma, js1.id, 'Electrician');

    await freeSeedJobSeekerCode(prisma, 'JS-00002', '+919900000002');

    const js2 = await prisma.jobSeeker.upsert({
      where: { phone: '+919900000002' },
      update: {
        name: 'Anand Kumar',
        minSalary: 1600000,
        maxSalary: 2200000,
        status: 'pending_payment',
        paymentReceivedAt: null,
        city: 'Bengaluru',
      },
      create: {
        code: 'JS-00002',
        name: 'Anand Kumar',
        phone: '+919900000002',
        phoneVerified: true,
        minSalary: 1600000,
        maxSalary: 2200000,
        preferredCallWindowStart: '10:00',
        preferredCallWindowEnd: '19:00',
        status: 'pending_payment',
        paymentReceivedAt: null,
        hitCount: 0,
        city: 'Bengaluru',
      },
    });
    await seedPrimaryTrade(prisma, js2.id, 'Plumber');

    await freeSeedJobSeekerCode(prisma, 'JS-00003', '+919900000003');

    const js3 = await prisma.jobSeeker.upsert({
      where: { phone: '+919900000003' },
      update: {
        name: 'Manjunath R',
        minSalary: 1500000,
        maxSalary: 2000000,
        status: 'active',
        paymentReceivedAt: new Date('2026-06-05T10:00:00.000Z'), guaranteeStartsAt: new Date('2026-06-05T10:00:00.000Z'),
        city: 'Mysuru',
      },
      create: {
        code: 'JS-00003',
        name: 'Manjunath R',
        phone: '+919900000003',
        phoneVerified: true,
        minSalary: 1500000,
        maxSalary: 2000000,
        preferredCallWindowStart: '09:00',
        preferredCallWindowEnd: '20:00',
        status: 'active',
        paymentReceivedAt: new Date('2026-06-05T10:00:00.000Z'), guaranteeStartsAt: new Date('2026-06-05T10:00:00.000Z'),
        hitCount: 0,
        city: 'Mysuru',
      },
    });
    await seedPrimaryTrade(prisma, js3.id, 'Driver');
    await seedIdentityVerification(prisma, js3.id, 'verified', 'KYC-VENDOR-REF-003');

    // 4b. Phase 3 Seed Data: 1 hit, 2 hits, deactivated (3 hits), reactivated
    await freeSeedJobSeekerCode(prisma, 'JS-00004', '+919900000004');
    const js4 = await prisma.jobSeeker.upsert({
      where: { phone: '+919900000004' },
      update: {
        name: 'Kavitha M',
        minSalary: 1400000,
        maxSalary: 1800000,
        status: 'active',
        hitCount: 1,
        paymentReceivedAt: new Date('2026-06-10T10:00:00.000Z'), guaranteeStartsAt: new Date('2026-06-10T10:00:00.000Z'),
        city: 'Bengaluru',
      },
      create: {
        code: 'JS-00004',
        name: 'Kavitha M',
        phone: '+919900000004',
        phoneVerified: true,
        minSalary: 1400000,
        maxSalary: 1800000,
        preferredCallWindowStart: '09:00',
        preferredCallWindowEnd: '18:00',
        status: 'active',
        hitCount: 1,
        paymentReceivedAt: new Date('2026-06-10T10:00:00.000Z'), guaranteeStartsAt: new Date('2026-06-10T10:00:00.000Z'),
        city: 'Bengaluru',
      },
    });
    await seedPrimaryTrade(prisma, js4.id, 'Tailor');
    await seedIdentityVerification(prisma, js4.id, 'verified', 'KYC-VENDOR-REF-004');

    await freeSeedJobSeekerCode(prisma, 'JS-00005', '+919900000005');

    const js5 = await prisma.jobSeeker.upsert({
      where: { phone: '+919900000005' },
      update: {
        name: 'Deepak V',
        minSalary: 1600000,
        maxSalary: 2200000,
        status: 'active',
        hitCount: 2,
        paymentReceivedAt: new Date('2026-06-10T10:00:00.000Z'), guaranteeStartsAt: new Date('2026-06-10T10:00:00.000Z'),
        city: 'Bengaluru',
      },
      create: {
        code: 'JS-00005',
        name: 'Deepak V',
        phone: '+919900000005',
        phoneVerified: true,
        minSalary: 1600000,
        maxSalary: 2200000,
        preferredCallWindowStart: '09:00',
        preferredCallWindowEnd: '18:00',
        status: 'active',
        hitCount: 2,
        paymentReceivedAt: new Date('2026-06-10T10:00:00.000Z'), guaranteeStartsAt: new Date('2026-06-10T10:00:00.000Z'),
        city: 'Bengaluru',
      },
    });
    await seedPrimaryTrade(prisma, js5.id, 'Carpenter');
    await seedIdentityVerification(prisma, js5.id, 'verified', 'KYC-VENDOR-REF-005');

    await freeSeedJobSeekerCode(prisma, 'JS-00006', '+919900000006');

    const js6 = await prisma.jobSeeker.upsert({
      where: { phone: '+919900000006' },
      update: {
        name: 'Ravi Shankar',
        minSalary: 1500000,
        maxSalary: 2000000,
        status: 'deactivated',
        hitCount: 3,
        paymentReceivedAt: new Date('2026-05-15T10:00:00.000Z'), guaranteeStartsAt: new Date('2026-05-15T10:00:00.000Z'),
        city: 'Bengaluru',
      },
      create: {
        code: 'JS-00006',
        name: 'Ravi Shankar',
        phone: '+919900000006',
        phoneVerified: true,
        minSalary: 1500000,
        maxSalary: 2000000,
        preferredCallWindowStart: '09:00',
        preferredCallWindowEnd: '18:00',
        status: 'deactivated',
        hitCount: 3,
        paymentReceivedAt: new Date('2026-05-15T10:00:00.000Z'), guaranteeStartsAt: new Date('2026-05-15T10:00:00.000Z'),
        city: 'Bengaluru',
      },
    });
    await seedPrimaryTrade(prisma, js6.id, 'Mason');
    await seedIdentityVerification(prisma, js6.id, 'verified', 'KYC-VENDOR-REF-006');

    await freeSeedJobSeekerCode(prisma, 'JS-00007', '+919900000007');

    const js7 = await prisma.jobSeeker.upsert({
      where: { phone: '+919900000007' },
      update: {
        name: 'Lakshmi Bai',
        minSalary: 1200000,
        maxSalary: 1600000,
        status: 'active',
        hitCount: 0,
        paymentReceivedAt: new Date('2026-06-28T10:00:00.000Z'), guaranteeStartsAt: new Date('2026-06-28T10:00:00.000Z'),
        city: 'Bengaluru',
      },
      create: {
        code: 'JS-00007',
        name: 'Lakshmi Bai',
        phone: '+919900000007',
        phoneVerified: true,
        minSalary: 1200000,
        maxSalary: 1600000,
        preferredCallWindowStart: '09:00',
        preferredCallWindowEnd: '18:00',
        status: 'active',
        hitCount: 0,
        paymentReceivedAt: new Date('2026-06-28T10:00:00.000Z'), guaranteeStartsAt: new Date('2026-06-28T10:00:00.000Z'),
        city: 'Bengaluru',
      },
    });
    await seedPrimaryTrade(prisma, js7.id, 'Housekeeper');
    await seedIdentityVerification(prisma, js7.id, 'verified', 'KYC-VENDOR-REF-007');

    // Idempotent seeding of hits for JS4, JS5, JS6
    await prisma.jobSeekerHit.deleteMany({
      where: { jobSeekerId: { in: [js4.id, js5.id, js6.id] } },
    });

    await prisma.jobSeekerHit.createMany({
      data: [
        // JS4: 1 hit
        {
          jobSeekerId: js4.id,
          reason: 'offer_rejected',
          note: 'Candidate rejected first offer',
          recordedBy: ceo.id,
          recordedAt: new Date('2026-06-12T11:00:00.000Z'),
        },
        // JS5: 2 hits
        {
          jobSeekerId: js5.id,
          reason: 'no_pickup',
          note: 'No pickup AM+PM+SMS',
          recordedBy: 'system',
          recordedAt: new Date('2026-06-11T18:00:00.000Z'),
        },
        {
          jobSeekerId: js5.id,
          reason: 'offer_rejected',
          note: 'Candidate rejected second offer',
          recordedBy: ceo.id,
          recordedAt: new Date('2026-06-12T14:00:00.000Z'),
        },
        // JS6: 3 hits
        {
          jobSeekerId: js6.id,
          reason: 'no_pickup',
          note: 'No pickup AM+PM+SMS',
          recordedBy: 'system',
          recordedAt: new Date('2026-05-18T18:00:00.000Z'),
        },
        {
          jobSeekerId: js6.id,
          reason: 'interview_no_show',
          note: 'No show for interview',
          recordedBy: ceo.id,
          recordedAt: new Date('2026-05-20T11:00:00.000Z'),
        },
        {
          jobSeekerId: js6.id,
          reason: 'offer_rejected',
          note: 'Candidate rejected suitable offer',
          recordedBy: ceo.id,
          recordedAt: new Date('2026-05-22T16:00:00.000Z'),
        },
      ],
    });

    // Seed reactivation payment for JS7
    await prisma.payment.upsert({
      where: { gatewayReference: 'gw_seed_reactivation_js00007' },
      update: {
        status: 'succeeded',
        amount: 49900,
        reactivation: true,
        jobSeekerId: js7.id,
      },
      create: {
        code: 'PAY-00001',
        city: 'Bengaluru',
        type: 'activation',
        amount: 49900,
        status: 'succeeded',
        gatewayReference: 'gw_seed_reactivation_js00007',
        subjectType: 'job_seeker',
        subjectId: js7.id,
        jobSeekerId: js7.id,
        reactivation: true,
      },
    });

    // Seed dropped-out placement for replacement vacancy testing (inside 15-day window)
    const pl1 = await prisma.placement.upsert({
      where: { code: 'PL-00001' },
      update: {
        status: 'dropped_out',
        joinedDate: new Date('2026-06-10T10:00:00.000Z'),
        dropoutReportedAt: new Date('2026-06-25T10:00:00.000Z'), // 6 days before 2026-07-01 (<= 15 days)
        agreedSalary: 2200000,
        placementFee: 1100000,
        gstAmount: 198000,
      },
      create: {
        code: 'PL-00001',
        city: 'Bengaluru',
        vacancyId: vc1.id,
        jobSeekerId: js1.id,
        businessId: bz1.id,
        agreedSalary: 2200000,
        placementFee: 1100000,
        gstAmount: 198000,
        status: 'dropped_out',
        joinedDate: new Date('2026-06-10T10:00:00.000Z'),
        dropoutReportedAt: new Date('2026-06-25T10:00:00.000Z'),
      },
    });

    // VC-00005: Replacement vacancy inside 15-day window (created 4 days ago relative to 2026-07-01)
    await prisma.vacancy.upsert({
      where: { code: 'VC-00005' },
      update: {
        tradeSkill: 'Electrician',
        salaryMinPaise: 2200000,
        headcount: 1,
        status: 'open',
        replacementForPlacementId: pl1.id,
        createdAt: new Date('2026-06-27T10:00:00.000Z'),
      },
      create: {
        code: 'VC-00005',
        city: bz1.city,
        businessId: bz1.id,
        capturedByStaffId: fieldAgent.id,
        tradeSkill: 'Electrician',
        salaryMinPaise: 2200000,
        headcount: 1,
        status: 'open',
        replacementForPlacementId: pl1.id,
        createdAt: new Date('2026-06-27T10:00:00.000Z'),
      },
    });

    // Seed PL-00002: Confirmed + joined placement
    await freeSeedJobSeekerCode(prisma, 'JS-00008', '+919900000008');
    const js8 = await prisma.jobSeeker.upsert({
      where: { phone: '+919900000008' },
      update: {
        name: 'Ramesh Placed',
        minSalary: 1800000,
        maxSalary: 2200000,
        status: 'placed',
        paymentReceivedAt: new Date('2026-05-15T10:00:00.000Z'), guaranteeStartsAt: new Date('2026-05-15T10:00:00.000Z'),
        referredById: referral.id,
        city: 'Bengaluru',
      },
      create: {
        code: 'JS-00008',
        name: 'Ramesh Placed',
        phone: '+919900000008',
        phoneVerified: true,
        minSalary: 1800000,
        maxSalary: 2200000,
        preferredCallWindowStart: '09:00',
        preferredCallWindowEnd: '18:00',
        status: 'placed',
        paymentReceivedAt: new Date('2026-05-15T10:00:00.000Z'), guaranteeStartsAt: new Date('2026-05-15T10:00:00.000Z'),
        referredById: referral.id,
        city: 'Bengaluru',
      },
    });
    await seedPrimaryTrade(prisma, js8.id, 'Plumber');

    const pl2 = await prisma.placement.upsert({
      where: { code: 'PL-00002' },
      update: {
        status: 'active',
        joinedDate: new Date('2026-06-15T10:00:00.000Z'),
        agreedSalary: 2000000,
        placementFee: 1000000,
        gstAmount: 180000,
      },
      create: {
        code: 'PL-00002',
        city: 'Bengaluru',
        vacancyId: vc2.id,
        jobSeekerId: js8.id,
        businessId: bz1.id,
        agreedSalary: 2000000,
        placementFee: 1000000,
        gstAmount: 180000,
        status: 'active',
        joinedDate: new Date('2026-06-15T10:00:00.000Z'),
      },
    });

    // Seed referral payout payment for PL-00002 (completed, joined, paid-out placement)
    await prisma.payment.upsert({
      where: { gatewayReference: 'gw_seed_payout_pl00002' },
      update: {
        status: 'succeeded',
        amount: 20000,
        type: 'referral_payout',
        subjectType: 'referral',
        subjectId: referral.id,
        referralId: referral.id,
        placementId: pl2.id,
        jobSeekerId: js8.id,
        businessId: bz1.id,
      },
      create: {
        code: 'PAY-00002',
        city: 'Bengaluru',
        type: 'referral_payout',
        amount: 20000,
        status: 'succeeded',
        gatewayReference: 'gw_seed_payout_pl00002',
        subjectType: 'referral',
        subjectId: referral.id,
        referralId: referral.id,
        placementId: pl2.id,
        jobSeekerId: js8.id,
        businessId: bz1.id,
      },
    });

    // Seed PL-00003: Dropped placement past day 60
    await freeSeedJobSeekerCode(prisma, 'JS-00009', '+919900000009');
    const js9 = await prisma.jobSeeker.upsert({
      where: { phone: '+919900000009' },
      update: {
        name: 'Anand PastSixty',
        minSalary: 1600000,
        maxSalary: 2000000,
        status: 'active',
        paymentReceivedAt: new Date('2026-03-01T10:00:00.000Z'), guaranteeStartsAt: new Date('2026-03-01T10:00:00.000Z'),
        city: 'Bengaluru',
      },
      create: {
        code: 'JS-00009',
        name: 'Anand PastSixty',
        phone: '+919900000009',
        phoneVerified: true,
        minSalary: 1600000,
        maxSalary: 2000000,
        preferredCallWindowStart: '09:00',
        preferredCallWindowEnd: '18:00',
        status: 'active',
        paymentReceivedAt: new Date('2026-03-01T10:00:00.000Z'), guaranteeStartsAt: new Date('2026-03-01T10:00:00.000Z'),
        city: 'Bengaluru',
      },
    });
    await seedPrimaryTrade(prisma, js9.id, 'Painter');

    const pl3 = await prisma.placement.upsert({
      where: { code: 'PL-00003' },
      update: {
        status: 'dropped_out',
        joinedDate: new Date('2026-03-10T10:00:00.000Z'),
        dropoutReportedAt: new Date('2026-04-10T10:00:00.000Z'), // 82 days before 2026-07-01 (>60 days)
        agreedSalary: 1800000,
        placementFee: 900000,
        gstAmount: 162000,
      },
      create: {
        code: 'PL-00003',
        city: 'Bengaluru',
        vacancyId: vc3.id,
        jobSeekerId: js9.id,
        businessId: bz2.id,
        agreedSalary: 1800000,
        placementFee: 900000,
        gstAmount: 162000,
        status: 'dropped_out',
        joinedDate: new Date('2026-03-10T10:00:00.000Z'),
        dropoutReportedAt: new Date('2026-04-10T10:00:00.000Z'),
      },
    });

    // VC-00006: Replacement vacancy outside 15-day window (created 26 days ago relative to 2026-07-01)
    await prisma.vacancy.upsert({
      where: { code: 'VC-00006' },
      update: {
        tradeSkill: 'Electrician',
        salaryMinPaise: 2200000,
        headcount: 1,
        status: 'open',
        replacementForPlacementId: pl1.id,
        createdAt: new Date('2026-06-05T10:00:00.000Z'),
      },
      create: {
        code: 'VC-00006',
        city: bz1.city,
        businessId: bz1.id,
        capturedByStaffId: fieldAgent.id,
        tradeSkill: 'Electrician',
        salaryMinPaise: 2200000,
        headcount: 1,
        status: 'open',
        replacementForPlacementId: pl1.id,
        createdAt: new Date('2026-06-05T10:00:00.000Z'),
      },
    });

    // Seed PL-00004: Dropped placement with 3 replacement rejections (clock paused)
    await freeSeedJobSeekerCode(prisma, 'JS-00010', '+919900000010');
    const js10 = await prisma.jobSeeker.upsert({
      where: { phone: '+919900000010' },
      update: {
        name: 'Karthik Paused',
        minSalary: 2200000,
        maxSalary: 2600000,
        status: 'active',
        paymentReceivedAt: new Date('2026-04-20T10:00:00.000Z'), guaranteeStartsAt: new Date('2026-04-20T10:00:00.000Z'),
        city: 'Bengaluru',
      },
      create: {
        code: 'JS-00010',
        name: 'Karthik Paused',
        phone: '+919900000010',
        phoneVerified: true,
        minSalary: 2200000,
        maxSalary: 2600000,
        preferredCallWindowStart: '09:00',
        preferredCallWindowEnd: '18:00',
        status: 'active',
        paymentReceivedAt: new Date('2026-04-20T10:00:00.000Z'), guaranteeStartsAt: new Date('2026-04-20T10:00:00.000Z'),
        city: 'Bengaluru',
      },
    });
    await seedPrimaryTrade(prisma, js10.id, 'Welder');

    const pl4 = await prisma.placement.upsert({
      where: { code: 'PL-00004' },
      update: {
        status: 'dropped_out',
        joinedDate: new Date('2026-05-01T10:00:00.000Z'),
        dropoutReportedAt: new Date('2026-05-15T10:00:00.000Z'),
        agreedSalary: 2400000,
        placementFee: 1200000,
        gstAmount: 216000,
      },
      create: {
        code: 'PL-00004',
        city: 'Bengaluru',
        vacancyId: vc4.id,
        jobSeekerId: js10.id,
        businessId: bz3.id,
        agreedSalary: 2400000,
        placementFee: 1200000,
        gstAmount: 216000,
        status: 'dropped_out',
        joinedDate: new Date('2026-05-01T10:00:00.000Z'),
        dropoutReportedAt: new Date('2026-05-15T10:00:00.000Z'),
      },
    });

    // Idempotent 3 rejected replacement candidates for PL-00004
    await prisma.replacementCandidate.deleteMany({
      where: { placementId: pl4.id },
    });
    await prisma.replacementCandidate.createMany({
      data: [
        {
          placementId: pl4.id,
          jobSeekerId: js1.id,
          status: 'rejected',
          rejectionReason: 'Not available immediately',
          rejectedAt: new Date('2026-05-18T10:00:00.000Z'),
        },
        {
          placementId: pl4.id,
          jobSeekerId: js3.id,
          status: 'rejected',
          rejectionReason: 'Shift timing conflict',
          rejectedAt: new Date('2026-05-21T10:00:00.000Z'),
        },
        {
          placementId: pl4.id,
          jobSeekerId: js4.id,
          status: 'rejected',
          rejectionReason: 'Third rejection - paused clock',
          rejectedAt: new Date('2026-05-25T10:00:00.000Z'),
        },
      ],
    });

    // 4.5. Phase 7 Mock Provider Records
    // Seeded examples of each provider's records: OTP, WhatsApp, Telephony, DPDP Consent, KYC
    await prisma.callbackTask.upsert({
      where: { callId: 'call_seed_tollfree_00001' },
      update: {},
      create: {
        callId: 'call_seed_tollfree_00001',
        phone: '+919876543210',
        callerName: 'Sunita Rao (Seeded)',
        jobSeekerId: js1.id,
        virtualNumber: '18001234567',
        status: 'completed',
        recordingUrl:
          'https://telephony-storage.laboura.in/recordings/call_seed_tollfree_00001.mp3',
        recordingConsent: true,
        assignedToStaffId: callAgent.id,
      },
    });

    await prisma.auditLog.upsert({
      where: { code: 'AUD-00070' },
      update: {
        actorId: ceo.id,
        action: 'dpdp_consent.recorded',
        entityType: 'telephony_call',
        entityCode: 'call_seed_tollfree_00001',
        after: {
          consented: true,
          noticeGiven: true,
          announcement:
            'This call is recorded for quality, training and compliance under the Digital Personal Data Protection Act. By continuing, you consent to this recording.',
          recordingUrl:
            'https://telephony-storage.laboura.in/recordings/call_seed_tollfree_00001.mp3',
          callerPhone: '+919876543210',
          virtualNumber: '18001234567',
          timestamp: new Date('2026-06-01T10:00:00.000Z'),
        },
        city: 'Bengaluru',
      },
      create: {
        code: 'AUD-00070',
        actorId: ceo.id,
        action: 'dpdp_consent.recorded',
        entityType: 'telephony_call',
        entityCode: 'call_seed_tollfree_00001',
        after: {
          consented: true,
          noticeGiven: true,
          announcement:
            'This call is recorded for quality, training and compliance under the Digital Personal Data Protection Act. By continuing, you consent to this recording.',
          recordingUrl:
            'https://telephony-storage.laboura.in/recordings/call_seed_tollfree_00001.mp3',
          callerPhone: '+919876543210',
          virtualNumber: '18001234567',
          timestamp: new Date('2026-06-01T10:00:00.000Z'),
        },
        city: 'Bengaluru',
      },
    });

    await prisma.auditLog.upsert({
      where: { code: 'AUD-00071' },
      update: {
        actorId: callAgent.id,
        action: 'whatsapp.send_attempt',
        entityType: 'whatsapp_message',
        entityCode: 'wamid_seed_00001',
        after: {
          phone: '+919876543210',
          templateName: 'call_attempt_notice',
          status: 'sent',
          timestamp: new Date('2026-06-01T10:05:00.000Z'),
        },
        city: 'Bengaluru',
      },
      create: {
        code: 'AUD-00071',
        actorId: callAgent.id,
        action: 'whatsapp.send_attempt',
        entityType: 'whatsapp_message',
        entityCode: 'wamid_seed_00001',
        after: {
          phone: '+919876543210',
          templateName: 'call_attempt_notice',
          status: 'sent',
          timestamp: new Date('2026-06-01T10:05:00.000Z'),
        },
        city: 'Bengaluru',
      },
    });

    await prisma.auditLog.upsert({
      where: { code: 'AUD-00072' },
      update: {
        actorId: callAgent.id,
        action: 'otp.send_attempt',
        entityType: 'otp_request',
        entityCode: 'otp_seed_req_00001',
        after: {
          phone: '+919876543210',
          requestId: 'otp_seed_req_00001',
          timestamp: new Date('2026-06-01T09:30:00.000Z'),
        },
        city: 'Bengaluru',
      },
      create: {
        code: 'AUD-00072',
        actorId: callAgent.id,
        action: 'otp.send_attempt',
        entityType: 'otp_request',
        entityCode: 'otp_seed_req_00001',
        after: {
          phone: '+919876543210',
          requestId: 'otp_seed_req_00001',
          timestamp: new Date('2026-06-01T09:30:00.000Z'),
        },
        city: 'Bengaluru',
      },
    });

    await seedIdentityVerification(prisma, js1.id, 'verified', 'ovse_seed_kyc_ref_998877');

    await prisma.auditLog.upsert({
      where: { code: 'AUD-00073' },
      update: {
        actorId: ceo.id,
        action: 'kyc.verified',
        entityType: 'job_seeker',
        entityCode: js1.code,
        after: {
          status: 'verified',
          vendorReference: 'ovse_seed_kyc_ref_998877',
          vendor: 'seed_sample',
          timestamp: new Date('2026-06-01T09:35:00.000Z'),
        },
        city: 'Bengaluru',
      },
      create: {
        code: 'AUD-00073',
        actorId: ceo.id,
        action: 'kyc.verified',
        entityType: 'job_seeker',
        entityCode: js1.code,
        after: {
          status: 'verified',
          vendorReference: 'ovse_seed_kyc_ref_998877',
          vendor: 'seed_sample',
          timestamp: new Date('2026-06-01T09:35:00.000Z'),
        },
        city: 'Bengaluru',
      },
    });

    // 5. Synchronize sequences past seeded codes so IdService will never collide
    const mapping: Record<string, string> = {
      BZ: 'Business',
      JS: 'JobSeeker',
      RF: 'Referral',
      VC: 'Vacancy',
      PL: 'Placement',
      PAY: 'Payment',
      AUD: 'AuditLog',
      CALL: 'CallRecord',
    };

    for (const [prefix, tableName] of Object.entries(mapping)) {
      const clean = prefix.toLowerCase().replace(/[^a-z0-9]/g, '_');
      const seqName = `seq_id_${clean}`;
      await prisma.$executeRawUnsafe(
        `CREATE SEQUENCE IF NOT EXISTS "${seqName}" START WITH 1;`
      );
      await prisma.$executeRawUnsafe(`
        DO $$
        DECLARE
          max_val integer;
        BEGIN
          SELECT COALESCE(MAX(SUBSTRING(code FROM ${prefix.length + 2})::int), 0)
          INTO max_val
          FROM "${tableName}"
          WHERE code ~ '^${prefix}-[0-9]+$';

          IF max_val > 0 THEN
            PERFORM setval('"${seqName}"', max_val, true);
          END IF;
        END $$;
      `);
    }

    return { success: true };
  } finally {
    if (!prismaClient) {
      await prisma.$disconnect();
    }
  }
}

if (require.main === module) {
  seed()
    .then(() => {
      console.log('Database seeded successfully.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Error seeding database:', err);
      process.exit(1);
    });
}
