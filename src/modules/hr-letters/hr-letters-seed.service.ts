import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { SEED_POLICIES, SEED_TEMPLATE_VERSIONS, SEED_TEMPLATES } from './letter-seed';

/**
 * Puts the drafted wording (letter-seed.ts) in the database as DRAFT version 1 the first time the server starts,
 * and any later seeded wording (SEED_TEMPLATE_VERSIONS, e.g. the lawyer-reviewed offer and appointment letters of
 * 15 Dec 2026 as version 2) as a further DRAFT for the CEO to approve.
 * Idempotent: an upsert that changes nothing when the row is already there, so a version the CEO approved is never
 * touched and two servers starting together do no harm. New wording is otherwise a new version made on the CEO screen.
 */
@Injectable()
export class HrLettersSeedService implements OnModuleInit {
  private readonly logger = new Logger(HrLettersSeedService.name);

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.seed();
    } catch (error) {
      // A missing table (a deploy that has not migrated yet) must not stop the server; the next start seeds.
      this.logger.warn(`HR letter drafts not seeded: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async seed(): Promise<void> {
    for (const t of SEED_TEMPLATES) {
      await this.prisma.hrLetterTemplate.upsert({
        where: { key_version: { key: t.key, version: 1 } },
        update: {},
        create: { key: t.key, version: 1, title: t.title, kind: t.kind, refPrefix: t.refPrefix, needsMoney: t.needsMoney, body: t.body, reviewNotes: t.reviewNotes, status: 'draft' },
      });
    }
    for (const v of SEED_TEMPLATE_VERSIONS) {
      const base = SEED_TEMPLATES.find((t) => t.key === v.key);
      if (!base) continue;
      await this.prisma.hrLetterTemplate.upsert({
        where: { key_version: { key: v.key, version: v.version } },
        update: {},
        create: { key: v.key, version: v.version, title: v.title, kind: base.kind, refPrefix: base.refPrefix, needsMoney: base.needsMoney, body: v.body, reviewNotes: v.reviewNotes, status: 'draft' },
      });
    }
    for (const p of SEED_POLICIES) {
      await this.prisma.hrPolicy.upsert({
        where: { key_version: { key: p.key, version: 1 } },
        update: {},
        create: { key: p.key, version: 1, title: p.title, summary: p.summary, appliesTo: p.appliesTo, optionalFor: p.optionalFor, status: 'draft' },
      });
    }
  }
}
