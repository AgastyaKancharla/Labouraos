import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import type { Subscription } from 'rxjs';
import { LiveEventsService } from '../../common/live/live-events.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { setTeleCmiUserStatus, type TeleCmiUserStatus } from '../telephony/telecmi';
import { teleCmiUserOf } from './work-queue-presence';

/** The attendance statuses in which a company-number call may ring somebody: Active, and on a call. */
export const RINGS_IN: ReadonlySet<string> = new Set(['available', 'on_call']);

/** What TeleCMI is told, given the person's own open attendance status (null: no day is open, so nothing to correct). */
export function statusForAttendance(wanted: TeleCmiUserStatus, attendance: string | null): TeleCmiUserStatus {
  return wanted === 'online' && attendance !== null && !RINGS_IN.has(attendance) ? 'break' : wanted;
}

/**
 * Owner, 30 Dec 2026: "I want them to receive calls only when they are Active." On 29 Dec company-number calls rang two
 * agents 20 times in meetings and breaks: only the agent's own browser told TeleCMI `break`, and nothing corrected
 * TeleCMI when it held `online` all the same. The server knows the real status, so it now has the last word:
 *
 * 1. `online` asked for by a screen becomes `break` while the person's saved status is not Active (`say`);
 * 2. the moment a status changes to anything but Active, the server itself tells TeleCMI `break`;
 * 3. when a call arrives (TeleCMI's `waiting` event, seconds before it rings anybody), `break` is said again for every
 *    call agent who is not Active.
 *
 * The server never says `online` by itself: only the agent's screen knows that the browser phone is ready. Reports for one
 * person go one at a time and each reads the saved status just before it is sent, so an older one cannot undo a newer one.
 * Nothing here throws into its caller.
 */
@Injectable()
export class TeleCmiStatusKeeper implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TeleCmiStatusKeeper.name);
  private readonly turns = new Map<string, Promise<unknown>>();
  private changes?: Subscription;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly live?: LiveEventsService,
  ) {}

  onModuleInit(): void {
    this.changes = this.live?.eventsOf('attendance_status').subscribe((event) => {
      const status = event.data.status;
      if (typeof status === 'string' && !RINGS_IN.has(status)) void this.hold(event.staffId);
    });
  }

  onModuleDestroy(): void {
    this.changes?.unsubscribe();
  }

  /** The person's screen asks for a status. True when TeleCMI took what was sent. */
  say(staffId: string, agentId: string, wanted: TeleCmiUserStatus): Promise<boolean> {
    return this.inTurn(staffId, async () => setTeleCmiUserStatus(agentId, statusForAttendance(wanted, await this.openStatus(staffId))));
  }

  /** Tells TeleCMI `break` for this person, unless he is Active again by the time it is sent. */
  async hold(staffId: string): Promise<boolean> {
    if (!configured()) return false;
    try {
      return await this.inTurn(staffId, async () => {
        const status = await this.openStatus(staffId);
        if (status === null || RINGS_IN.has(status)) return false;
        const agentId = await teleCmiUserOf(this.prisma, staffId);
        if (!agentId) return false;
        const told = await setTeleCmiUserStatus(agentId, 'break');
        if (!told) this.logger.warn('TeleCMI did not take a break status');
        return told;
      });
    } catch (error) {
      this.logger.warn(`Break status not sent: ${error instanceof Error ? error.message : 'unknown error'}`);
      return false;
    }
  }

  /** A call has just arrived: every call agent who is not Active is held on `break` before TeleCMI picks whom to ring. */
  async holdEveryoneNotActive(): Promise<number> {
    if (!configured()) return 0;
    try {
      const agents = await this.prisma.staff.findMany({ where: { role: 'call_agent', status: 'active', callRoutingPhone: { not: null } }, select: { id: true } });
      const open = await this.prisma.attendanceSegment.findMany({
        where: { staffId: { in: agents.map((a) => a.id) }, endedAt: null, status: { notIn: [...RINGS_IN] }, day: { logoutAt: null } },
        select: { staffId: true },
        distinct: ['staffId'],
      });
      const told = await Promise.all(open.map((row) => this.hold(row.staffId)));
      return told.filter(Boolean).length;
    } catch (error) {
      this.logger.warn(`Break statuses not checked: ${error instanceof Error ? error.message : 'unknown error'}`);
      return 0;
    }
  }

  private async openStatus(staffId: string): Promise<string | null> {
    const row = await this.prisma.attendanceSegment.findFirst({
      where: { staffId, endedAt: null, day: { logoutAt: null } },
      orderBy: [{ startedAt: 'desc' }, { createdAt: 'desc' }],
      select: { status: true },
    });
    return row?.status ?? null;
  }

  private inTurn<T>(staffId: string, run: () => Promise<T>): Promise<T> {
    const turn = (this.turns.get(staffId) ?? Promise.resolve()).then(run, run);
    const settled = turn.then(
      () => undefined,
      () => undefined,
    );
    this.turns.set(staffId, settled);
    void settled.then(() => {
      if (this.turns.get(staffId) === settled) this.turns.delete(staffId);
    });
    return turn;
  }
}

function configured(): boolean {
  return (process.env.TELECMI_PLATFORM ?? '').toLowerCase() === 'chub' && Boolean(process.env.TELECMI_APP_ID && process.env.TELECMI_SECRET);
}
