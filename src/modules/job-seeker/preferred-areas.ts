import { BadRequestException } from '@nestjs/common';
import type { PrismaService } from '../../common/prisma/prisma.service';
import { areaNameKey } from '../area/area.service';

/** Owner, 21 Dec 2026: a job seeker gives up to 3 preferred work areas (one "Will travel up to" km applies to all). */
export const MAX_PREFERRED_AREAS = 3;

/**
 * Checks `preferredLocalities` and returns the areas by their names in OUR Area list (never what the person typed or
 * Google's spelling): at most 3, no repeats (case and spaces ignored), each one must be in the list (the forms add a
 * new area to the list before they use it). Used by registration, the staff edit and the customer edit, so every
 * path stores the same names that matching later looks up.
 */
export async function normalisePreferredAreas(
  prisma: Pick<PrismaService, 'area'>,
  value: unknown,
  field = 'preferredLocalities',
): Promise<string[]> {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new BadRequestException(`${field} must be a list of area names`);
  const typed = value.map((item) => (typeof item === 'string' ? item.trim().replace(/\s+/g, ' ') : ''));
  if (typed.some((name) => !name || name.length > 120)) throw new BadRequestException(`${field} has an empty or too long area name`);
  const keys = typed.map(areaNameKey);
  if (new Set(keys).size !== keys.length) throw new BadRequestException(`${field} lists an area twice`);
  if (typed.length > MAX_PREFERRED_AREAS) throw new BadRequestException(`Choose at most ${MAX_PREFERRED_AREAS} preferred work areas`);
  if (typed.length === 0) return [];
  const rows = await prisma.area.findMany({ where: { nameKey: { in: keys } }, select: { name: true, nameKey: true } });
  const byKey = new Map(rows.map((row) => [row.nameKey, row.name]));
  return typed.map((name, index) => {
    const known = byKey.get(keys[index]);
    if (!known) throw new BadRequestException(`'${name}' is not in our area list. Pick it from the list or add it first.`);
    return known;
  });
}
