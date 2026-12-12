import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { SEED_COURSES } from './week1';

/**
 * Puts the four week-1 courses in the database the first time the server starts. Idempotent: an upsert with an empty
 * update, so a course HR edited is never touched. A missing table (a deploy that has not migrated yet) must not stop the server.
 */
@Injectable()
export class HrTrainingSeedService implements OnModuleInit {
  private readonly logger = new Logger(HrTrainingSeedService.name);

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.seed();
    } catch (error) {
      this.logger.warn(`Week-1 courses not seeded: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async seed(): Promise<void> {
    for (const c of SEED_COURSES) {
      await this.prisma.hrTrainingCourse.upsert({
        where: { key: c.key },
        update: {},
        create: { key: c.key, title: c.title, summary: c.summary, kind: c.kind, roles: c.roles, passMarkPercent: c.passMarkPercent, active: true, createdByStaffId: 'system' },
      });
    }
  }
}
