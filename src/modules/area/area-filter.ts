import type { Prisma } from '@prisma/client';
import { NOT_BANNED_SEEKER } from '../../common/banned/not-banned';
import type { PrismaService } from '../../common/prisma/prisma.service';
import { areaNameKey } from './area.service';

/**
 * Owner, 21 Dec 2026: "in software job seeker profile and business I want filter with areas what we have registered".
 * Every job seeker and business list can be narrowed to one or several areas, and the picker shows the area names that
 * really exist in the data with how many people (or shops) each has, e.g. "JP Nagar (42)".
 *
 *  - Job seeker area = his home area (`locality`) OR any of his preferred work areas (`preferredLocalities`, PR #522).
 *  - Business area = the shop's own area (`locality`); branches do not count.
 *  - "jp nagar", "JP Nagar" and "JP  Nagar" are one area (areaNameKey); the picker shows OUR list's spelling (Area.name)
 *    when the area is in the list, else the spelling used most.
 *  - The counts are for the same people the list may show (the caller passes the role's scope), never for anyone else.
 */
export const MAX_AREA_FILTER = 20;

export interface AreaFacet {
  name: string;
  count: number;
}

/** `?areas=JP Nagar,HSR Layout` (or a repeated / array value) → clean, de-duplicated names; at most 20. */
export function parseAreas(raw: unknown): string[] {
  const parts = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    if (typeof part !== 'string') continue;
    const name = part.trim().replace(/\s+/g, ' ');
    if (!name || name.length > 120) continue;
    const key = areaNameKey(name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length >= MAX_AREA_FILTER) break;
  }
  return out;
}

type AreaDb = Pick<PrismaService, 'area' | 'jobSeeker' | 'business'>;

/** Every spelling stored for the asked areas: the names given, our list's spelling, and each raw `locality` that has the same key. */
async function spellings(prisma: AreaDb, table: 'jobSeeker' | 'business', areas: string[]) {
  const keys = new Set(areas.map(areaNameKey));
  const [known, stored] = await Promise.all([
    prisma.area.findMany({ where: { nameKey: { in: [...keys] } }, select: { name: true } }),
    table === 'jobSeeker'
      ? prisma.jobSeeker.findMany({ where: { locality: { not: null } }, distinct: ['locality'], select: { locality: true } })
      : prisma.business.findMany({ where: { locality: { not: null } }, distinct: ['locality'], select: { locality: true } }),
  ]);
  const names = new Set<string>([...areas, ...known.map((a) => a.name)]);
  const localities = new Set<string>(names);
  for (const row of stored) if (row.locality && keys.has(areaNameKey(row.locality))) localities.add(row.locality);
  return { names: [...names], localities: [...localities] };
}

/** A where for job seekers living in OR preferring any of these areas. Nothing asked: no limit. */
export async function jobSeekerAreaWhere(prisma: AreaDb, areas: string[] | undefined): Promise<Prisma.JobSeekerWhereInput | undefined> {
  if (!areas?.length) return undefined;
  const { names, localities } = await spellings(prisma, 'jobSeeker', areas);
  return { OR: [{ locality: { in: localities } }, { preferredLocalities: { hasSome: names } }] };
}

/** A where for businesses whose own shop area is any of these areas. */
export async function businessAreaWhere(prisma: AreaDb, areas: string[] | undefined): Promise<Prisma.BusinessWhereInput | undefined> {
  if (!areas?.length) return undefined;
  const { localities } = await spellings(prisma, 'business', areas);
  return { locality: { in: localities } };
}

/** Counts people per area; one person counts once per area even if home and preferred are the same area. */
export function tallyAreas(people: ReadonlyArray<readonly (string | null | undefined)[]>, listNames: ReadonlyMap<string, string>): AreaFacet[] {
  const counts = new Map<string, { count: number; spellings: Map<string, number> }>();
  for (const person of people) {
    const mine = new Set<string>();
    for (const raw of person) {
      const spelled = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
      if (!spelled) continue;
      const key = areaNameKey(spelled);
      if (mine.has(key)) continue;
      mine.add(key);
      const entry = counts.get(key) ?? { count: 0, spellings: new Map() };
      entry.count += 1;
      entry.spellings.set(spelled, (entry.spellings.get(spelled) ?? 0) + 1);
      counts.set(key, entry);
    }
  }
  return [...counts.entries()]
    .map(([key, entry]) => ({
      name: listNames.get(key) ?? [...entry.spellings.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0],
      count: entry.count,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

async function listSpellings(prisma: Pick<PrismaService, 'area'>): Promise<Map<string, string>> {
  const rows = await prisma.area.findMany({ select: { name: true, nameKey: true } });
  return new Map(rows.map((r) => [r.nameKey, r.name]));
}

/** The area picker of a job seeker list: home area and preferred work areas of the people in `scope`. */
export async function jobSeekerAreaFacets(prisma: AreaDb, scope: Prisma.JobSeekerWhereInput): Promise<{ areas: AreaFacet[] }> {
  const [rows, names] = await Promise.all([
    prisma.jobSeeker.findMany({ where: { AND: [{ anonymisedAt: null }, NOT_BANNED_SEEKER, scope] }, select: { locality: true, preferredLocalities: true } }),
    listSpellings(prisma),
  ]);
  return { areas: tallyAreas(rows.map((r) => [r.locality, ...r.preferredLocalities]), names) };
}

/** The area picker of a business list: the shop's own area of the businesses in `scope`. */
export async function businessAreaFacets(prisma: AreaDb, scope: Prisma.BusinessWhereInput): Promise<{ areas: AreaFacet[] }> {
  const [rows, names] = await Promise.all([
    prisma.business.findMany({ where: { AND: [{ anonymisedAt: null }, scope] }, select: { locality: true } }),
    listSpellings(prisma),
  ]);
  return { areas: tallyAreas(rows.map((r) => [r.locality]), names) };
}
