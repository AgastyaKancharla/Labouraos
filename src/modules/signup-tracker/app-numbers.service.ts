import { ForbiddenException, Injectable } from '@nestjs/common';
import { noCheckLeft } from '../business/business-candidate-access';
import { PrismaService } from '../../common/prisma/prisma.service';
import { shownNumber } from '../../common/phone/shown-number';
import { BANNED_STATUS } from '../../common/banned/not-banned';
import { decryptCallRoutingPhone } from '../staff/call-routing-key';
import { SEEKER_REQUIRED_CONSENTS } from './signup-facts.service';
import { SignupTrackerClock } from './signup-tracker-clock';
import type { Actor } from './signup-views.service';

/**
 * Everything about the Laboura app on one page for the CEO (owner, 26 Dec 2026: "how many downloads day by day, where
 * people got stuck, their list, their numbers, everything in one place"). Read only. It counts what the records say:
 * nothing here is typed in by anyone, and nothing is estimated.
 *
 * "Opened" is a phone that opened the app for the first time (AppInstall). A download that was never opened cannot be
 * seen here; the Play Store console counts those once the app is there.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const IST_MS = 5.5 * 60 * 60 * 1000;
const RANGES = [1, 7, 30, 90];
/** A number typed by someone who stopped there is shown for this long, then only counted. */
const TYPED_NUMBER_FOLLOW_UP_DAYS = 7;
const PEOPLE_LIMIT = 2000;
const NOT_IN_APP_LIMIT = 5000;

/** Where a person stands: the first thing that is not done yet. `ours` = it waits for Laboura, not for the person. */
export const APP_PLACES = ['opened', 'number', 'code', 'details', 'permission', 'selfie', 'id', 'id_ours', 'agreement', 'check_ours', 'terms', 'done'] as const;
export type AppPlace = (typeof APP_PLACES)[number];

export interface AppPerson {
  key: string;
  kind: 'job_seeker' | 'business' | 'referral' | null;
  code: string | null;
  name: string | null;
  phone: string | null;
  area: string | null;
  work: string | null;
  place: AppPlace;
  /** When the person last did something in the app. */
  lastSeenAt: string;
  joinedAt: string;
  /** Laboura's team made this record before the person opened the app. */
  fromTeam: boolean;
  alertsOn: boolean;
}

/** The India day of a moment, as yyyy-mm-dd. */
export function indiaDay(at: Date): string {
  return new Date(at.getTime() + IST_MS).toISOString().slice(0, 10);
}

@Injectable()
export class AppNumbersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: SignupTrackerClock,
  ) {}

  private range(days: unknown): number {
    const n = Number(days);
    return RANGES.includes(n) ? n : 7;
  }

  async page(actor: Actor, rawDays?: string) {
    if (actor.role !== 'ceo') throw new ForbiddenException('CEO only');
    const now = this.clock.now();
    const days = this.range(rawDays);
    const todayStart = new Date(Math.floor((now.getTime() + IST_MS) / DAY_MS) * DAY_MS - IST_MS);
    const since = new Date(todayStart.getTime() - (days - 1) * DAY_MS);
    const [byDay, people, activity, totals] = await Promise.all([this.byDay(since, days), this.people(since), this.activity(since), this.totals(now, todayStart)]);
    return { now: now.toISOString(), days, totals, byDay, people: people.rows, funnel: people.funnel, activity };
  }

  // ------------------------------------------------------------ day by day

  private async byDay(since: Date, days: number) {
    const from = { gte: since };
    const [opened, accounts, profiles, interests] = await Promise.all([
      this.prisma.appInstall.findMany({ where: { firstOpenAt: from }, select: { firstOpenAt: true } }),
      this.prisma.customerAccount.findMany({ where: { createdAt: from }, select: { createdAt: true } }),
      this.prisma.customerProfile.findMany({ where: { createdAt: from, status: 'active' }, select: { createdAt: true, kind: true } }),
      this.prisma.matchInterest.findMany({
        where: { OR: [{ seekerSaidAt: from }, { businessSaidAt: from }] },
        select: { seekerSaidAt: true, businessSaidAt: true },
      }),
    ]);
    const rows = Array.from({ length: days }, (_, i) => ({ day: indiaDay(new Date(since.getTime() + i * DAY_MS)), opened: 0, joined: 0, jobSeekers: 0, businesses: 0, partners: 0, interested: 0 }));
    const at = new Map(rows.map((r) => [r.day, r]));
    const add = (when: Date | null, field: 'opened' | 'joined' | 'jobSeekers' | 'businesses' | 'partners' | 'interested') => {
      const row = when && when >= since ? at.get(indiaDay(when)) : undefined;
      if (row) row[field] += 1;
    };
    for (const x of opened) add(x.firstOpenAt, 'opened');
    for (const x of accounts) add(x.createdAt, 'joined');
    for (const x of profiles) add(x.createdAt, x.kind === 'business' ? 'businesses' : x.kind === 'referral' ? 'partners' : 'jobSeekers');
    for (const x of interests) {
      add(x.seekerSaidAt, 'interested');
      add(x.businessSaidAt, 'interested');
    }
    return rows;
  }

  // ------------------------------------------------------------ the people and where each one stands

  private async people(since: Date) {
    const [installs, openedOnly, accounts] = await Promise.all([
      this.prisma.appInstall.findMany({
        // The number page promises a call only in the 7 days after the number was typed (legal check, 26 Dec 2026).
        where: { firstOpenAt: { gte: since }, accountId: null, phoneEncrypted: { not: null }, numberAt: { gte: new Date(Date.now() - TYPED_NUMBER_FOLLOW_UP_DAYS * 24 * 60 * 60 * 1000) } },
        orderBy: { lastOpenAt: 'desc' },
        take: PEOPLE_LIMIT,
        select: { id: true, step: true, phoneEncrypted: true, lastOpenAt: true, firstOpenAt: true },
      }),
      this.prisma.appInstall.count({ where: { firstOpenAt: { gte: since }, accountId: null, OR: [{ phoneEncrypted: null }, { numberAt: { lt: new Date(Date.now() - TYPED_NUMBER_FOLLOW_UP_DAYS * 24 * 60 * 60 * 1000) } }] } }),
      this.prisma.customerAccount.findMany({
        where: { createdAt: { gte: since }, status: { notIn: ['deleted', 'blocked'] } },
        orderBy: { createdAt: 'desc' },
        take: PEOPLE_LIMIT,
        select: {
          id: true, phone: true, createdAt: true, lastSeenAt: true, displayName: true,
          profiles: { where: { status: 'active' }, select: { id: true, kind: true, linkedVia: true, jobSeekerId: true, businessId: true, referralId: true } },
          devices: { where: { revokedAt: null }, select: { pushToken: true, pushPermission: true } },
        },
      }),
    ]);
    const facts = await this.facts(accounts.flatMap((a) => a.profiles));
    const accountPhones = new Set(accounts.map((a) => tenDigits(a.phone)).filter(Boolean));
    const rows: AppPerson[] = [];
    const typed = new Set<string>();
    for (const install of installs) {
      const phone = safeDecrypt(install.phoneEncrypted);
      // The same person on another phone, or a number typed twice, is one row.
      if (!phone || accountPhones.has(phone) || typed.has(phone)) continue;
      typed.add(phone);
      rows.push({
        key: `i-${install.id}`, kind: null, code: null, name: null, phone: shownNumber(phone), area: null, work: null, place: install.step === 'number' ? 'number' : 'code',
        lastSeenAt: install.lastOpenAt.toISOString(), joinedAt: install.firstOpenAt.toISOString(), fromTeam: false, alertsOn: false,
      });
    }
    for (const account of accounts) {
      const base = {
        phone: account.phone ? shownNumber(account.phone) : null,
        lastSeenAt: (account.lastSeenAt ?? account.createdAt).toISOString(),
        joinedAt: account.createdAt.toISOString(),
        alertsOn: account.devices.some((d) => d.pushToken !== null && d.pushPermission === 'granted'),
      };
      if (account.profiles.length === 0) {
        rows.push({ key: `a-${account.id}`, kind: null, code: null, name: account.displayName, area: null, work: null, place: 'details', fromTeam: false, ...base });
        continue;
      }
      for (const profile of account.profiles) {
        const id = profile.jobSeekerId ?? profile.businessId ?? profile.referralId ?? '';
        const fact = facts.get(id);
        // A banned person is on no list (23 Dec 2026).
        if (!fact) continue;
        rows.push({ key: `p-${profile.id}`, kind: profile.kind as AppPerson['kind'], fromTeam: profile.linkedVia !== 'self_registered', ...fact, ...base });
      }
    }
    const funnel: Record<AppPlace, number> = Object.fromEntries(APP_PLACES.map((p) => [p, 0])) as Record<AppPlace, number>;
    funnel.opened = openedOnly;
    for (const row of rows) funnel[row.place] += 1;
    return { rows, funnel };
  }

  /** What each record says, by the record's id. */
  private async facts(profiles: { jobSeekerId: string | null; businessId: string | null; referralId: string | null }[]) {
    const ids = (pick: 'jobSeekerId' | 'businessId' | 'referralId') => [...new Set(profiles.map((p) => p[pick]).filter((x): x is string => x !== null))];
    const seekerIds = ids('jobSeekerId');
    const businessIds = ids('businessId');
    const referralIds = ids('referralId');
    const [seekers, consents, checks, businesses, agreements, referrals, terms, partnerChecks] = await Promise.all([
      this.prisma.jobSeeker.findMany({
        where: { id: { in: seekerIds }, anonymisedAt: null, storeReview: false, status: { not: BANNED_STATUS } },
        select: { id: true, code: true, name: true, locality: true, photoStoragePath: true, trades: { orderBy: { isPrimary: 'desc' }, take: 1, select: { trade: true } } },
      }),
      this.prisma.consent.findMany({ where: { subjectType: 'job_seeker', subjectId: { in: seekerIds }, granted: true, withdrawnAt: null }, select: { subjectId: true, purpose: true } }),
      this.prisma.identityVerification.findMany({ where: { jobSeekerId: { in: seekerIds } }, orderBy: { createdAt: 'desc' }, select: { jobSeekerId: true, status: true, nameMatches: true, isAdult: true } }),
      this.prisma.business.findMany({
        where: { id: { in: businessIds }, anonymisedAt: null, storeReview: false },
        select: { id: true, code: true, name: true, locality: true, businessType: true, verificationStatus: true, autoCheckReasons: true, appCheckStatus: true },
      }),
      this.prisma.businessAgreement.findMany({ where: { businessId: { in: businessIds } }, select: { businessId: true } }),
      this.prisma.referral.findMany({ where: { id: { in: referralIds }, anonymisedAt: null }, select: { id: true, code: true, name: true, locality: true, photoStoragePath: true } }),
      this.prisma.consent.findMany({ where: { subjectType: 'referral', subjectId: { in: referralIds }, purpose: 'agreement_terms', granted: true, withdrawnAt: null }, select: { subjectId: true } }),
      this.prisma.referralIdentityVerification.findMany({ where: { referralId: { in: referralIds } }, orderBy: { createdAt: 'desc' }, select: { referralId: true, status: true, nameMatches: true, isAdult: true } }),
    ]);
    const given = new Map<string, Set<string>>();
    for (const c of consents) given.set(c.subjectId, (given.get(c.subjectId) ?? new Set()).add(c.purpose));
    type Check = { status: string; nameMatches: boolean | null; isAdult: boolean | null };
    const idPlace = (list: Check[]): AppPlace => {
      if (list.some((v) => v.status === 'verified' && v.nameMatches === true && v.isAdult === true)) return 'done';
      return list[0]?.status === 'pending' ? 'id_ours' : 'id';
    };
    const signed = new Set(agreements.map((a) => a.businessId));
    const agreed = new Set(terms.map((t) => t.subjectId));
    const out = new Map<string, Pick<AppPerson, 'code' | 'name' | 'area' | 'work' | 'place'>>();
    for (const s of seekers) {
      const ok = given.get(s.id) ?? new Set<string>();
      const place: AppPlace = !SEEKER_REQUIRED_CONSENTS.every((p) => ok.has(p)) ? 'permission' : !s.photoStoragePath ? 'selfie' : idPlace(checks.filter((c) => c.jobSeekerId === s.id));
      out.set(s.id, { code: s.code, name: s.name, area: s.locality, work: s.trades[0]?.trade ?? null, place });
    }
    for (const b of businesses) {
      const place: AppPlace = b.verificationStatus === 'verified' || noCheckLeft(b, signed.has(b.id)) ? 'done' : signed.has(b.id) ? 'check_ours' : 'agreement';
      out.set(b.id, { code: b.code, name: b.name, area: b.locality, work: b.businessType, place });
    }
    for (const r of referrals) {
      const place: AppPlace = !agreed.has(r.id) ? 'terms' : !r.photoStoragePath ? 'selfie' : idPlace(partnerChecks.filter((c) => c.referralId === r.id));
      out.set(r.id, { code: r.code, name: r.name, area: r.locality, work: null, place });
    }
    return out;
  }

  // ------------------------------------------------------------ what people do in the app

  private async activity(since: Date) {
    const from = { gte: since };
    const [seekersSaid, businessesSaid, bothYes, booked, positions, selected] = await Promise.all([
      this.prisma.matchInterest.count({ where: { seekerSaidAt: from } }),
      this.prisma.matchInterest.count({ where: { businessSaidAt: from } }),
      this.prisma.matchInterest.count({ where: { seekerSaidAt: { not: null }, businessSaidAt: { not: null }, OR: [{ seekerSaidAt: from }, { businessSaidAt: from }] } }),
      this.prisma.appMeeting.count({ where: { bookedAt: from } }),
      this.prisma.appPosition.aggregate({ where: { paidAt: from }, _count: { _all: true }, _sum: { feePaise: true, gstPaise: true } }),
      this.prisma.appMeeting.count({ where: { status: 'selected', updatedAt: from } }),
    ]);
    return {
      seekersInterested: seekersSaid,
      businessesInterested: businessesSaid,
      bothInterested: bothYes,
      interviewsBooked: booked,
      selected,
      businessPayments: positions._count._all,
      businessPaidPaise: (positions._sum.feePaise ?? 0) + (positions._sum.gstPaise ?? 0),
    };
  }

  private async totals(now: Date, todayStart: Date) {
    const live = { status: { notIn: ['deleted', 'blocked'] } };
    const [phones, accounts, usedToday, usedWeek, alertsOn, seekersOut, businessesOut] = await Promise.all([
      this.prisma.appInstall.count(),
      this.prisma.customerAccount.count({ where: live }),
      this.prisma.appInstall.count({ where: { lastOpenAt: { gte: todayStart } } }),
      this.prisma.appInstall.count({ where: { lastOpenAt: { gte: new Date(now.getTime() - 7 * DAY_MS) } } }),
      this.prisma.customerDevice.count({ where: { revokedAt: null, pushToken: { not: null }, pushPermission: 'granted' } }),
      this.prisma.jobSeeker.count({ where: this.seekerNotInApp() }),
      this.prisma.business.count({ where: this.businessNotInApp() }),
    ]);
    return { phones, accounts, usedToday, usedWeek, alertsOn, notInApp: { jobSeekers: seekersOut, businesses: businessesOut } };
  }

  // ------------------------------------------------------------ onboarded by the team, not in the app yet

  private seekerNotInApp() {
    return { anonymisedAt: null, storeReview: false, status: { not: BANNED_STATUS }, customerProfiles: { none: {} } };
  }

  private businessNotInApp() {
    return { anonymisedAt: null, storeReview: false, customerProfiles: { none: {} } };
  }

  /** The people and businesses Laboura already has who never signed in to the app: the first ones to invite. */
  async notInApp(actor: Actor) {
    if (actor.role !== 'ceo') throw new ForbiddenException('CEO only');
    const [seekers, businesses] = await Promise.all([
      this.prisma.jobSeeker.findMany({
        where: this.seekerNotInApp(), orderBy: { createdAt: 'desc' }, take: NOT_IN_APP_LIMIT,
        select: { id: true, code: true, name: true, phone: true, locality: true, createdAt: true, trades: { orderBy: { isPrimary: 'desc' }, take: 1, select: { trade: true } } },
      }),
      this.prisma.business.findMany({
        where: this.businessNotInApp(), orderBy: { createdAt: 'desc' }, take: NOT_IN_APP_LIMIT,
        select: { id: true, code: true, name: true, phone: true, locality: true, createdAt: true, businessType: true },
      }),
    ]);
    return {
      rows: [
        ...seekers.map((s) => ({ key: s.id, kind: 'job_seeker' as const, code: s.code, name: s.name, phone: shownNumber(s.phone), area: s.locality, work: s.trades[0]?.trade ?? null, since: s.createdAt.toISOString() })),
        ...businesses.map((b) => ({ key: b.id, kind: 'business' as const, code: b.code, name: b.name, phone: shownNumber(b.phone), area: b.locality, work: b.businessType, since: b.createdAt.toISOString() })),
      ],
    };
  }
}

function tenDigits(phone: string | null): string {
  return (phone ?? '').replace(/\D/g, '').slice(-10);
}

function safeDecrypt(stored: string | null): string | null {
  try {
    return stored ? decryptCallRoutingPhone(stored) : null;
  } catch {
    return null;
  }
}
