import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Complaint, Notification } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { notificationLink } from '../notification/notification.constants';
import { ClearInfo, NotificationDraft, NotificationService } from '../notification/notification.service';
import { NotificationSourcesService } from '../notification/notification-sources.service';
import { DirectoryRow, StaffDirectory } from '../notification/staff-directory';
import { CATEGORY_LABEL, escalationLevel, isOpen, isOverdue } from './complaint-rules';

/**
 * Bells for complaints: whoever it is with (the Team Lead, Finance, HR or the CEO), the Manager once it has been
 * open 48 hours, the CEO at 5 days or when it was reopened twice. A bell clears by itself when the complaint is
 * resolved. The text carries the code and the topic, never the words the person wrote.
 */
@Injectable()
export class ComplaintBellsService implements OnModuleInit {
  private readonly logger = new Logger(ComplaintBellsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly sources: NotificationSourcesService,
  ) {}

  onModuleInit(): void {
    this.sources.registerRequestSource('complaints', (now) => this.syncAll(now));
  }

  recipients(row: Complaint, dir: StaffDirectory, now: Date): Array<{ person: DirectoryRow; why: string }> {
    const out: Array<{ person: DirectoryRow; why: string }> = [];
    const add = (person: DirectoryRow | null | undefined, why: string) => {
      if (person && person.status === 'active' && person.id !== row.loggedByStaffId) out.push({ person, why });
    };
    if (row.routedTo === 'team_lead') add(dir.get(row.ownerStaffId), row.acknowledgedAt ? 'Complaint to resolve' : 'New complaint to acknowledge');
    if (row.routedTo === 'finance') for (const person of dir.active('finance')) add(person, 'Complaint for Finance');
    if (row.routedTo === 'hr') for (const person of dir.active('hr')) add(person, 'Staff complaint for HR');
    if (row.routedTo === 'ceo') for (const person of dir.ceos()) add(person, 'Complaint for the CEO');
    const level = escalationLevel(row, now);
    if (level >= 1 && row.routedTo === 'team_lead') {
      const owner = dir.get(row.ownerStaffId);
      const manager = owner?.role === 'manager' ? null : owner ? dir.chainOf(owner.id).manager : null;
      add(manager, 'Still open after 48 hours');
    }
    if (level >= 2) for (const person of dir.ceos()) add(person, 'Still open after 5 days, or reopened twice');
    return out;
  }

  drafts(row: Complaint, dir: StaffDirectory, now: Date): NotificationDraft[] {
    if (!isOpen(row.status)) return [];
    const seen = new Set<string>();
    const out: NotificationDraft[] = [];
    for (const { person, why } of this.recipients(row, dir, now)) {
      if (seen.has(person.id)) continue;
      seen.add(person.id);
      out.push({
        recipientStaffId: person.id,
        kind: 'complaint',
        title: `${row.code} · ${CATEGORY_LABEL[row.category] ?? 'Complaint'}`,
        body: isOverdue(row, now) ? `${why} · overdue` : why,
        link: notificationLink(person.role, 'complaint', { id: row.id }),
        subjectType: 'complaint',
        subjectId: row.id,
      });
    }
    return out;
  }

  clearInfo(row: Complaint | null): ClearInfo {
    if (!row) return { byStaffId: null, reason: 'complaint_gone' };
    if (!isOpen(row.status)) return { byStaffId: row.closedByStaffId ?? null, reason: `complaint_${row.status}` };
    return { byStaffId: null, reason: 'moved' };
  }

  /** After every change: the bells match the complaint now. A bell never blocks the work itself. */
  async sync(id: string, now: Date = this.notifications.now()): Promise<void> {
    try {
      const row = await this.prisma.complaint.findUnique({ where: { id } });
      const dir = await this.sources.directory();
      await this.notifications.syncSubject('complaint', 'complaint', id, row ? this.drafts(row, dir, now) : [], this.clearInfo(row), now);
    } catch (error) {
      this.logger.warn(`Bell for complaint ${id} failed: ${(error as Error).message}`);
    }
  }

  async syncAll(now: Date = this.notifications.now()): Promise<void> {
    const dir = await this.sources.directory();
    const open = await this.prisma.complaint.findMany({ where: { status: { in: ['new', 'in_progress', 'waiting_for_customer', 'reopened'] } } });
    const cache = new Map<string, Complaint | null>(open.map((row) => [row.id, row]));
    await this.notifications.reconcileKind(
      'complaint',
      open.flatMap((row) => this.drafts(row, dir, now)),
      async (note: Notification) => {
        if (!cache.has(note.subjectId)) cache.set(note.subjectId, await this.prisma.complaint.findUnique({ where: { id: note.subjectId } }));
        return this.clearInfo(cache.get(note.subjectId) ?? null);
      },
      now,
    );
  }
}
