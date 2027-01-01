import { Injectable } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { hideBanned } from '../../common/banned/not-banned';
import { inKarnataka, placeQuery } from '../../common/geo/place-query';
import { PrismaService } from '../../common/prisma/prisma.service';
import { MapsLinkService } from '../maps-link/maps-link.service';

/** People looked up in one run (every few minutes), so a long list never holds up the other work or the map service. */
export const PINS_PER_RUN = 15;
const LOOK_AT = 1000;
const NOT_FOUND = 'job_seeker.place_not_found';

/**
 * Owner, 1 Jan 2027: half of our job seekers had an area in words ("Nagarbhavi, Bangalore") and no place on the map, so the 20 km
 * rule could not measure them. The forms only know our own area list and PIN codes; this asks the map for the rest, also for
 * everybody who registers from now on. Only the area's words are sent, never a name or a number. What he typed is not changed.
 */
@Injectable()
export class PlacePinService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly maps: MapsLinkService,
    private readonly audit: AuditService,
  ) {}

  async sweep(): Promise<{ placed: number; notFound: number }> {
    const people = await this.prisma.jobSeeker.findMany({
      where: hideBanned({ latitude: null, anonymisedAt: null }),
      orderBy: { createdAt: 'desc' },
      take: LOOK_AT,
      select: { id: true, code: true, locality: true },
    });
    const ask = people.flatMap((p) => { const query = placeQuery(p.locality); return query ? [{ ...p, query }] : []; });
    if (!ask.length) return { placed: 0, notFound: 0 };
    // Looked for before under the same words: not asked again until the area is changed.
    const tried = await this.prisma.auditLog.findMany({ where: { action: NOT_FOUND, entityCode: { in: ask.map((p) => p.code) } }, select: { entityCode: true, after: true } });
    const missed = new Set(tried.map((t) => `${t.entityCode}|${(t.after as { asked?: string } | null)?.asked ?? ''}`));
    let placed = 0;
    let notFound = 0;
    for (const p of ask.filter((x) => !missed.has(`${x.code}|${x.query}`)).slice(0, PINS_PER_RUN)) {
      const { place, reached } = await this.maps.findPlace(p.query);
      if (!reached) break;
      if (!place || !inKarnataka(place)) {
        await this.audit.log({ actorId: 'system', action: NOT_FOUND, entityType: 'job_seeker', entityCode: p.code, after: { asked: p.query } });
        notFound += 1;
        continue;
      }
      // Only while there is still no pin and the words are the same: an edit made meanwhile wins.
      const { count } = await this.prisma.jobSeeker.updateMany({ where: { id: p.id, latitude: null, locality: p.locality }, data: { latitude: place.latitude, longitude: place.longitude } });
      if (!count) continue;
      await this.audit.log({ actorId: 'system', action: 'job_seeker.place_found', entityType: 'job_seeker', entityCode: p.code, after: { asked: p.query } });
      placed += 1;
    }
    return { placed, notFound };
  }
}
