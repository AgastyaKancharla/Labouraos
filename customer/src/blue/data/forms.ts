import type { Area, BusinessForm, BusinessType, FormOptions, FoundShop, JobSeekerForm, Pin, ReferralForm, Trade } from '@/api/types';
import type { BusinessDraft, JobSeekerDraft, PartnerDraft } from '../state/drafts';
import { line, type Line } from './core';
import { ageOn, birthKey, dayKey, startKey } from './when';

/** What is typed in the three sign-ups → what the server takes, and what is still missing. Pure. */

/** Most works a person may have: the server's number. */
export const maxWorks = (o: FormOptions | undefined): number => o?.jobSeeker?.maxTrades ?? 3;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Words people type → the works of the server's own list: by name first, then by the other words for it. */
export function findWork(trades: readonly Trade[], typed: string): Trade[] {
  const q = typed.trim().toLowerCase();
  if (!q) return [...trades];
  const rank = (t: Trade): number => {
    const name = t.name.toLowerCase();
    if (name.startsWith(q)) return 0;
    if (name.includes(q)) return 1;
    if (t.alsoCalled?.some((word) => word.toLowerCase().startsWith(q))) return 2;
    return t.alsoCalled?.some((word) => word.toLowerCase().includes(q)) || t.category?.toLowerCase().includes(q) ? 3 : 9;
  };
  return trades
    .map((trade, i) => ({ trade, i, at: rank(trade) }))
    .filter((x) => x.at < 9)
    .sort((a, b) => a.at - b.at || a.i - b.i)
    .map((x) => x.trade);
}

/** The works under the server's own headings (J12), in its order. */
export function workGroups(trades: readonly Trade[]): { name: string; works: Trade[] }[] {
  const groups = new Map<string, Trade[]>();
  for (const trade of trades) groups.set(trade.category ?? '', [...(groups.get(trade.category ?? '') ?? []), trade]);
  return [...groups].map(([name, works]) => ({ name, works }));
}

type Works = JobSeekerDraft['works'];

/** A tap on a listed work. `full`: there is no room for one more, and nothing changed. */
export function toggleWork(works: Works, name: string, most: number): { works: Works; full: boolean } {
  if (works.some((w) => same(w.name, name))) return { works: works.filter((w) => !same(w.name, name)), full: false };
  return works.length >= most ? { works, full: true } : { works: [...works, { name, years: 0 }], full: false };
}

/** A work in the person's own words. A name of the list picks the listed one. */
export function addOwnWork(works: Works, typed: string, trades: readonly Trade[], most: number): { works: Works; full: boolean } {
  const own = typed.trim().replace(/\s+/g, ' ');
  if (own.length < 2) return { works, full: false };
  const listed = trades.find((t) => same(t.name, own))?.name;
  if (works.some((w) => same(w.name, own))) return { works, full: false };
  if (works.length >= most) return { works, full: true };
  return { works: [...works, { name: listed ?? own, years: 0, ...(listed ? {} : { own: true }) }], full: false };
}

/** What businesses usually pay for the main work, a month in paise; null when the list does not say. */
export function usualPay(trades: readonly Trade[], work: string | undefined): { minPaise: number; maxPaise: number; paidMaxPaise: number | null } | null {
  const trade = trades.find((t) => work !== undefined && same(t.name, work));
  return trade && trade.salaryMaxPaise > 0 ? { minPaise: trade.salaryMinPaise, maxPaise: trade.salaryMaxPaise, paidMaxPaise: trade.paidMaxPaise ?? null } : null;
}

function km(a: Pin | Area, b: Pin | Area): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.latitude - a.latitude) / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(h));
}

/** The PIN code the server needs with an area: the listed area's own, else the nearest listed area's (within 10 km); '' when there is none. */
export function pincodeOf(areas: readonly Area[], area: string, pin: Pin | null): string {
  const listed = areas.find((a) => same(a.name, area));
  if (listed) return listed.pincode;
  if (!pin) return '';
  const near = areas.map((a) => ({ a, far: km(pin, a) })).sort((x, y) => x.far - y.far)[0];
  return near && near.far <= 10 ? near.a.pincode : '';
}

/** The listed area's middle, when the person gave no place of their own. */
const middleOf = (areas: readonly Area[], area: string): Pin | null => {
  const listed = areas.find((a) => same(a.name, area));
  return listed ? { latitude: listed.latitude, longitude: listed.longitude } : null;
};

// ------------------------------------------------------------------ job seeker

export type SeekerPage = 'you' | 'work' | 'area' | 'pay';

/** What a page of the sign-up still needs; null: go on. */
export function seekerMissing(page: SeekerPage, d: JobSeekerDraft, o: FormOptions | undefined, today: string = dayKey()): Line | null {
  switch (page) {
    case 'you':
      if (d.name.trim().length < 2) return line('Please add your full name.');
      if (!birthKey(d.birth, today)) return line(d.birth.trim() ? 'There is no such date. Please check the day, the month and the year.' : 'Please add your date of birth.');
      return d.gender ? null : line('Please pick your gender.');
    case 'work':
      if (d.works.length === 0) return line('Please pick the work you do.');
      if (d.works.length > maxWorks(o)) return line('Pick up to {n} kinds of work.', { n: maxWorks(o) });
      return d.languages.length > 0 ? null : line('Please pick at least one language.');
    case 'area':
      if (!d.area.trim()) return line('Pick your area from the list.');
      return o && !pincodeOf(o.areas, d.area, d.pin) ? line('We do not know this area yet. Pick the nearest one from the list.') : null;
    case 'pay':
      if (!d.pay) return line('Please add the lowest pay you will take.');
      if (!d.shift) return line('Please pick when you can work.');
      if (!d.jobType) return line('Please pick the kind of job.');
      return d.start ? null : line('Please pick when you can start.');
  }
}

/** The first page with something missing, looked at again right before sending. */
export function firstMissing(d: JobSeekerDraft, o: FormOptions | undefined): { page: SeekerPage; what: Line } | null {
  for (const page of ['you', 'work', 'area', 'pay'] as const) {
    const what = seekerMissing(page, d, o);
    if (what) return { page, what };
  }
  return null;
}

export const isAdult = (birth: string, today: string = dayKey()): boolean => ageOn(birth, today) >= 18;

/**
 * The design asks only the least pay. The server needs a top too: the top of what businesses usually pay for the main work,
 * and never less than what the person asked. It hides no job.
 */
export function toSeekerForm(d: JobSeekerDraft, o: FormOptions, today: string = dayKey()): JobSeekerForm {
  const least = (d.pay ?? 0) * 100;
  const usual = usualPay(o.trades, d.works[0]?.name);
  return {
    fullName: d.name.trim().replace(/\s+/g, ' '),
    dateOfBirth: birthKey(d.birth, today) ?? '',
    gender: d.gender ?? 'other',
    messageLanguage: 'en',
    bestTimeToCall: '09-21',
    area: d.area.trim(),
    pincode: pincodeOf(o.areas, d.area, d.pin),
    pin: d.pin ?? middleOf(o.areas, d.area),
    travelKm: d.km,
    trades: d.works.map((w) => (w.own ? { trade: 'other', otherName: w.name.trim(), years: w.years } : { trade: w.name, years: w.years })),
    availableFrom: startKey(d.start ?? 'now', today),
    lookingSince: today,
    salaryMinPaise: least,
    salaryMaxPaise: Math.max(least, usual?.maxPaise ?? 0),
    salaryPeriod: 'monthly',
    shift: d.shift ?? 'any',
    jobType: d.jobType ?? 'full_time',
    languagesSpoken: d.languages,
    heardFrom: 'laboura_app',
    ...(d.referralCode.trim() ? { referralCode: d.referralCode.trim().toUpperCase() } : {}),
  };
}

/** Only works that are not on the list: our team adds them first, and no job and no payment can come before that. */
export const onlyOwnWork = (d: Pick<JobSeekerDraft, 'works'>): boolean => d.works.length > 0 && d.works.every((w) => w.own === true);

// ------------------------------------------------------------------ business

export type BusinessPage = 'you' | 'business' | 'place' | 'permissions';

/** The server's own groups of kinds of business; empty on a server that sends none. */
export const kindGroups = (o: FormOptions | undefined) => o?.business?.businessTypeGroups ?? [];
export const SIZES: readonly BusinessForm['employeeBand'][] = ['1-5', '6-20', '21-50', '51-200', '200+'];

export function businessMissing(page: BusinessPage, d: BusinessDraft, ticks: Readonly<Record<string, boolean>> = {}, needed: readonly string[] = []): Line | null {
  switch (page) {
    case 'you':
      if (d.ownerName.trim().length < 2) return line('Please add your full name.');
      return d.ownerRole ? null : line('Are you the owner or the manager? Pick one.');
    case 'business':
      if (d.name.trim().length < 2) return line('Type the name of your business.');
      if (!d.kind) return line('Pick the kind of business.');
      if (d.kind === 'other' && d.otherKind.trim().length < 2) return line('Type what kind of business it is.');
      return d.size ? null : line('Pick how many people work there.');
    case 'place':
      return d.area.trim() ? null : line('Pick your area from the list.');
    case 'permissions':
      return needed.every((purpose) => ticks[purpose] === true) ? null : line('Tick the boxes to go on. Without them we cannot find people for you.');
  }
}

/** What only a place picked on Google knows; not kept in the draft. */
export type PickedShop = Pick<FoundShop, 'shopNumber' | 'street' | 'pincode' | 'mapsLink'>;

/** Without a pin nothing is sent for it: the middle of the area is not the door of the shop. */
export function toBusinessForm(d: BusinessDraft, o: FormOptions, permissions: string[], shop: PickedShop | null = null): BusinessForm {
  return {
    contactName: d.ownerName.trim(),
    contactRole: d.ownerRole ?? 'manager',
    boardName: d.name.trim(),
    legalName: d.name.trim(),
    businessType: (d.kind ?? 'other') as BusinessType,
    ...(d.kind === 'other' ? { businessTypeOther: d.otherKind.trim().slice(0, o.business?.businessTypeOtherMax ?? 80) } : {}),
    employeeBand: (d.size ?? '1-5') as BusinessForm['employeeBand'],
    yearsBand: null,
    openingTime: null,
    closingTime: null,
    shopNumber: shop?.shopNumber ?? '',
    street: shop?.street || d.address.trim(),
    landmark: '',
    area: d.area.trim(),
    pincode: shop?.pincode || pincodeOf(o.areas, d.area, d.pin),
    pin: d.pinLater ? null : d.pin,
    ...(shop?.mapsLink ? { mapsLink: shop.mapsLink } : {}),
    permissions,
    documents: {},
    noDocuments: false,
    staffNeeded: [],
    billingEmail: '',
    heardFrom: 'laboura_app',
    visitPreferredAt: null,
  };
}

// ------------------------------------------------------------------ partner

/** The roles the server takes; "Student" and the like go as `other`. */
export const PARTNER_ROLES: readonly NonNullable<ReferralForm['individualKind']>[] = ['auto_driver', 'shop_owner', 'existing_worker', 'shop_staff', 'security_guard', 'other'];

export function partnerMissing(d: PartnerDraft, o: FormOptions | undefined): Line | null {
  if (d.name.trim().length < 2) return line('Please add your full name.');
  if (!d.role) return line('Pick what you do.');
  if (!d.area.trim()) return line('Pick your area from the list.');
  return o && !pincodeOf(o.areas, d.area, d.pin) ? line('We do not know this area yet. Pick the nearest one from the list.') : null;
}

export function toPartnerForm(d: PartnerDraft, o: FormOptions, ownPhone: string | null): ReferralForm {
  const role = PARTNER_ROLES.find((r) => r === d.role) ?? 'other';
  return {
    name: d.name.trim().replace(/\s+/g, ' '),
    partnerType: 'individual',
    individualKind: role,
    businessType: null,
    businessName: null,
    area: d.area.trim(),
    pincode: pincodeOf(o.areas, d.area, d.pin),
    pin: d.pin ?? middleOf(o.areas, d.area),
    messageLanguage: 'en',
    whatsappPhone: ownPhone,
  };
}
