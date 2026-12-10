import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { recordStatusChange } from '../../common/status-history/status-history.helper';
import { MessagingService } from '../message/messaging.service';
import { istDateKey } from '../signup-tracker/signup-timing';
import { JOINING_DATE_TASK_KIND } from '../follow-up/follow-up.constants';
import { PlacementService } from './placement.service';
import { joiningDateText } from './joining-text';

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;
/** A field agent moves it on the owner's answered joining call (FA11), not here. */
const ROLES = ['call_agent', 'team_lead', 'manager', 'ceo'];
/** The new joining day is today or later, and at most this many days ahead. */
export const MAX_JOINING_DAYS_AHEAD = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface JoiningDateChange {
  placementId: string;
  code: string;
  joiningDate: string;
  previousJoiningDate: string;
  joiningMovedCount: number;
}

/**
 * An office person changes the joining date of a confirmed placement (owner decision, 10 Dec 2026):
 * the fee was paid after the old date, or the job seeker and the business agreed another day on the phone.
 * Only a confirmed placement that has not joined yet moves. The job seeker gets `joining_confirmed` with
 * the new day and the business `joining_date_moved` (WhatsApp first, SMS as backup), the open "agree a new
 * date" task closes, and the change is audited with its reason. Every role sees only the placements of its own scope.
 */
@Injectable()
export class JoiningDateChangeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly placements: PlacementService,
    @Optional() private readonly messaging?: MessagingService,
  ) {}

  async change(
    placementRef: string,
    body: { joiningDate?: unknown; reason?: unknown },
    actorId: string,
    opts: { now?: Date; closeTask?: boolean } = {},
  ): Promise<JoiningDateChange> {
    const now = opts.now ?? new Date();
    const actor = await this.prisma.staff.findUnique({ where: { id: actorId }, select: { id: true, role: true, teamLeadId: true } });
    if (!actor) throw new NotFoundException('Staff not found');
    if (!ROLES.includes(actor.role)) throw new ForbiddenException(`Role '${actor.role}' cannot change a joining date`);
    const placement = await this.prisma.placement.findFirst({
      where: { OR: [{ id: placementRef }, { code: placementRef }] },
      include: { business: true, jobSeeker: true, vacancy: { select: { shiftStartTime: true } } },
    });
    if (!placement) throw new NotFoundException(`Placement '${placementRef}' not found`);
    if (actor.role !== 'ceo') {
      // The same who-can-see rule as the placement list: a placement out of scope answers 404.
      const scope = await this.placements.placementListScope(actor);
      const visible = await this.prisma.placement.findFirst({ where: { AND: [scope, { id: placement.id }] }, select: { id: true } });
      if (!visible) throw new NotFoundException(`Placement '${placementRef}' not found`);
    }
    if (placement.status !== 'confirmed' || !placement.joiningDate) {
      throw new BadRequestException('The joining date can move only after the fee is paid and before he has joined');
    }
    if (placement.joinedDate) throw new BadRequestException('He has already joined: the joining date cannot move');

    const date = typeof body.joiningDate === 'string' ? body.joiningDate : '';
    if (!DATE_KEY.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00.000Z`))) throw new BadRequestException('Pick the new joining date from the calendar');
    const today = istDateKey(now.getTime());
    if (date < today) throw new BadRequestException('The new joining date cannot be in the past');
    const last = istDateKey(now.getTime() + MAX_JOINING_DAYS_AHEAD * DAY_MS);
    if (date > last) throw new BadRequestException(`The new joining date is at most ${MAX_JOINING_DAYS_AHEAD} days away`);
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (reason.length < 3) throw new BadRequestException('Say why the joining date moves (3 characters at least)');
    if (reason.length > 300) throw new BadRequestException('The reason is too long (300 characters at most)');

    const joiningDate = new Date(`${date}T00:00:00.000Z`);
    if (istDateKey(placement.joiningDate.getTime()) === date) throw new BadRequestException('That is already the joining date');
    const previous = placement.joiningDate;

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.placement.update({
        where: { id: placement.id },
        data: { joiningDate, joiningMovedCount: { increment: 1 } },
        select: { joiningMovedCount: true },
      });
      if (opts.closeTask !== false) {
        await tx.followUpTask.updateMany({
          where: { kind: JOINING_DATE_TASK_KIND, relatedType: 'placement', relatedId: placement.id, status: 'pending' },
          data: { status: 'done', completedAt: now, answer: 'new_date_agreed', notes: `New joining date ${date}: ${reason}` },
        });
      }
      await recordStatusChange(tx as never, {
        subjectType: 'placement',
        subjectId: placement.id,
        fromStatus: 'confirmed',
        toStatus: 'confirmed',
        changedByStaffId: actor.id,
        reason: `joining_date_changed: ${date} (was ${istDateKey(previous.getTime())}): ${reason}`,
        changedAt: now,
      });
      return row;
    });

    // `12:00 IST` of the new day is the instant the date text is read from, as in the owner's "joining moved" answer.
    const noon = new Date(`${date}T12:00:00+05:30`);
    const first = placement.jobSeeker.name.trim().split(/\s+/)[0] ?? placement.jobSeeker.name;
    if (this.messaging) {
      await this.messaging.sendPreferWhatsApp({
        template: 'joining_confirmed', subjectType: 'job_seeker', subjectId: placement.jobSeekerId,
        relatedType: 'placement', relatedId: placement.id,
        variables: { candidateName: placement.jobSeeker.name, businessName: placement.business.name, joiningDate: joiningDateText(noon, placement.vacancy?.shiftStartTime ?? null) },
      });
      await this.messaging.sendPreferWhatsApp({
        template: 'joining_date_moved', subjectType: 'business', subjectId: placement.businessId,
        relatedType: 'placement', relatedId: placement.id,
        variables: { candidateFirstName: first, joiningDate: new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' }).format(noon) },
      });
    }
    await this.audit.log({
      actorId: actor.id, action: 'placement.joining_moved', entityType: 'Placement', entityCode: placement.code,
      city: placement.city, before: { joiningDate: previous.toISOString() }, after: { joiningDate: joiningDate.toISOString() },
      changedFields: ['joiningDate'], reason,
    });
    return {
      placementId: placement.id,
      code: placement.code,
      joiningDate: date,
      previousJoiningDate: istDateKey(previous.getTime()),
      joiningMovedCount: updated.joiningMovedCount,
    };
  }
}
