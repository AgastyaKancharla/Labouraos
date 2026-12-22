import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { nationalMobileDigits } from '../../common/phone/indian-mobile';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { ContactOutcomeClock } from '../contact-outcome/contact-outcome.clock';
import { PROJECTOR_CURSOR_KEY, PROJECT_WINDOW_DAYS } from './inbox-projector.service';

/** Counts only: how the shadow table compares with the tables the screens still read. No numbers, no names. */
@Injectable()
export class InboxShadowCheckService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly switches: RuntimeSwitchService,
    private readonly clock: ContactOutcomeClock,
  ) {}

  async check() {
    const now = this.clock.now();
    const windowStart = new Date(now.getTime() - PROJECT_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    const [itemsNeedingReply, itemsNeedingCall, ownerConflicts, itemsTotal, chatsWaiting, openTasks, cursor, mode] = await Promise.all([
      this.prisma.inboxItem.count({ where: { needsReply: true } }),
      this.prisma.inboxItem.count({ where: { needsCall: true } }),
      this.prisma.inboxItem.count({ where: { ownerConflict: true } }),
      this.prisma.inboxItem.count(),
      this.prisma.whatsAppConversation.count({ where: { waitingSince: { not: null }, NOT: { phone: { startsWith: 'anon:' } } } }),
      this.prisma.callbackTask.findMany({ where: { status: { not: 'completed' }, createdAt: { gte: windowStart } }, select: { phone: true } }),
      this.switches.getInternal(PROJECTOR_CURSOR_KEY),
      this.switches.value('inbox_items'),
    ]);
    const openCallNumbers = new Set(openTasks.map((t) => nationalMobileDigits(t.phone)).filter((p) => p.length === 10)).size;
    const cursorAt = cursor ? new Date(cursor) : null;
    const lagSeconds = cursorAt && !Number.isNaN(cursorAt.getTime()) ? Math.max(0, Math.round((now.getTime() - cursorAt.getTime()) / 1000)) : null;
    return {
      mode,
      itemsTotal,
      needsReply: { items: itemsNeedingReply, conversationsWaiting: chatsWaiting, difference: itemsNeedingReply - chatsWaiting },
      needsCall: { items: itemsNeedingCall, distinctOpenCallbackNumbers: openCallNumbers, difference: itemsNeedingCall - openCallNumbers },
      ownerConflicts,
      lagSeconds,
    };
  }
}
