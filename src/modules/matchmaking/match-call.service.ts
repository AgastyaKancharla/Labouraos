import { Injectable, NotFoundException } from '@nestjs/common';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';
import { DeskBoardService, fitView } from './desk-board.service';
import { SEEKER_NOT_BANNED } from '../../common/banned/not-banned';

/**
 * Owner, 28 Dec 2026 (one outcome box): what the screen needs to ask the job questions for a call, wherever the box opens
 * (the desk, or the full-screen "outcome needed" gate).
 */
@Injectable()
export class MatchCallService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly boards: DeskBoardService,
  ) {}

  async questions(actor: JwtPayload, callRecordId: string) {
    const call = await this.prisma.callRecord.findUnique({
      where: { id: callRecordId },
      select: { id: true, staffId: true, subjectType: true, subjectId: true, purpose: true, relatedType: true },
    });
    if (!call || (call.staffId !== actor.sub && actor.role !== 'ceo')) throw new NotFoundException('Call not found');
    const matchCall = call.purpose === 'match_call' || call.relatedType === 'vacancy-match';
    const out = { matchCall, subjectId: call.subjectId, fits: [] as ReturnType<typeof fitView>[], waiting: [] as WaitingVacancy[] };
    if (!call.subjectId) return out;
    if (call.subjectType === 'job_seeker') {
      const board = await this.boards.board(actor);
      out.fits = (board.fits.get(call.subjectId) ?? []).map(fitView);
    } else if (call.subjectType === 'business') {
      out.waiting = await this.waitingForOwner(call.subjectId);
    }
    return out;
  }

  /** The business's vacancies with the people who said yes and wait for the owner. Names and codes only. */
  private async waitingForOwner(businessId: string): Promise<WaitingVacancy[]> {
    const rows = await this.prisma.matchInterest.findMany({
      where: { ...SEEKER_NOT_BANNED, businessId, status: 'open', seekerSaidAt: { not: null }, businessSaidAt: null },
      orderBy: { seekerSaidAt: 'asc' },
      select: {
        vacancy: { select: { id: true, code: true, roleTitle: true, tradeSkill: true } },
        jobSeeker: { select: { id: true, code: true, name: true } },
      },
    });
    const byVacancy = new Map<string, WaitingVacancy>();
    for (const row of rows) {
      const entry = byVacancy.get(row.vacancy.id) ?? {
        vacancyId: row.vacancy.id, vacancyCode: row.vacancy.code, trade: row.vacancy.roleTitle || row.vacancy.tradeSkill, people: [],
      };
      entry.people.push({ jobSeekerId: row.jobSeeker.id, code: row.jobSeeker.code, name: row.jobSeeker.name });
      byVacancy.set(row.vacancy.id, entry);
    }
    return [...byVacancy.values()];
  }
}

export interface WaitingVacancy {
  vacancyId: string;
  vacancyCode: string;
  trade: string;
  people: Array<{ jobSeekerId: string; code: string; name: string }>;
}
