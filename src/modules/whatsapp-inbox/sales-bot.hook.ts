import { Injectable } from '@nestjs/common';
import type { WhatsAppConversation } from '@prisma/client';
import type { BotInboundMessage } from './whatsapp-bot.service';

export interface SalesBotHandler {
  /** True when the sales bot has this chat and will answer the message itself, a few seconds later. Never throws. */
  onInbound(conversation: WhatsAppConversation, message: BotInboundMessage, now: Date): Promise<boolean>;
  /** The 2-minute sweep: answers that were missed, follow-ups, and people who have paid. */
  sweep(now: Date): Promise<Record<string, number>>;
}

/**
 * Where the sales bot (modules/sales-bot, owner, 28 Dec 2026) plugs into the inbox. The bot needs the job seeker and
 * business modules, which must not be imported here; so it registers itself, and without it nothing changes.
 */
@Injectable()
export class SalesBotHook {
  private handler: SalesBotHandler | null = null;

  register(handler: SalesBotHandler): void {
    this.handler = handler;
  }

  async onInbound(conversation: WhatsAppConversation, message: BotInboundMessage, now: Date): Promise<boolean> {
    return this.handler ? this.handler.onInbound(conversation, message, now) : false;
  }

  async sweep(now: Date): Promise<Record<string, number> | null> {
    return this.handler ? this.handler.sweep(now) : null;
  }
}
