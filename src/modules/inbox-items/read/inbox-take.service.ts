import { HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { codedError } from '../../../common/http/coded-error';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { mobileLookupValues } from '../../../common/phone/indian-mobile';
import { TelephonyService } from '../../telephony/telephony.service';
import { WhatsAppInboxService } from '../../whatsapp-inbox/whatsapp-inbox.service';
import { InboxProjectorService } from '../inbox-projector.service';
import { InboxActor } from './inbox-scope.service';

/**
 * "Take" on an Inbox item. No new ownership writes: a nobody's item is taken with the chat Take and the missed-call take
 * that already exist, for that number, then the item is projected again. Someone else's item is 409 NOT_YOURS.
 */
@Injectable()
export class InboxTakeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chats: WhatsAppInboxService,
    private readonly telephony: TelephonyService,
    private readonly projector: InboxProjectorService,
  ) {}

  async take(actor: InboxActor, id: string): Promise<{ taken: true; already?: true }> {
    // Someone else's item is 409 NOT_YOURS (an agent who saw it in the pile a moment ago is told so), not 404.
    const item = typeof id === 'string' && id.length <= 64 ? await this.prisma.inboxItem.findUnique({ where: { id } }) : null;
    if (!item) throw new NotFoundException('Not found');
    if (item.ownerStaffId === actor.id) return { taken: true, already: true };
    if (item.ownerStaffId) throw this.notYours();

    let took = 0;
    if (item.conversationId) {
      const chat = await this.prisma.whatsAppConversation.findUnique({ where: { id: item.conversationId }, select: { status: true, assignedStaffId: true } });
      if (chat && chat.status === 'open' && !chat.assignedStaffId) {
        try {
          await this.chats.take(actor, item.conversationId);
          took += 1;
        } catch (error) {
          // Somebody was a moment faster: the item is projected again below and the answer is NOT_YOURS.
          if (!(error instanceof HttpException) || ![HttpStatus.NOT_FOUND, HttpStatus.CONFLICT].includes(error.getStatus())) throw error;
        }
      }
    }
    // Every open missed call of this number that nobody holds (one take moves the same caller's repeats along).
    const lookup = mobileLookupValues(item.phone);
    for (let round = 0; round < 5; round += 1) {
      const task = await this.prisma.callbackTask.findFirst({
        where: { phone: { in: lookup }, status: { not: 'completed' }, assignedToStaffId: null },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      });
      if (!task) break;
      try {
        await this.telephony.assignCallback(task.id, actor.id, { sub: actor.id, role: actor.role, email: null, code: '' });
        took += 1;
      } catch (error) {
        if (!(error instanceof HttpException) || ![HttpStatus.NOT_FOUND, HttpStatus.CONFLICT, HttpStatus.FORBIDDEN].includes(error.getStatus())) throw error;
        break;
      }
    }

    await this.projector.project(item.phone);
    const now = await this.prisma.inboxItem.findUnique({ where: { id: item.id }, select: { ownerStaffId: true } });
    if (now?.ownerStaffId && now.ownerStaffId !== actor.id) throw this.notYours();
    if (took === 0 && now?.ownerStaffId !== actor.id) {
      throw codedError(HttpStatus.CONFLICT, 'NOTHING_TO_TAKE', 'There is no chat or missed call to take for this number.');
    }
    return { taken: true };
  }

  private notYours(): HttpException {
    return codedError(HttpStatus.CONFLICT, 'NOT_YOURS', 'Another agent has this one.');
  }
}
