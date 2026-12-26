import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PricingService } from '../pricing/pricing.service';
import { LeadAgent, loadLeadAgents, pickLeadAgent } from '../whatsapp-inbox/lead-assignment';

/** Picks call agents for app chats handed to a person, one after another inside one round. */
export interface AppChatRound {
  /** A call agent for a chat in this language, or null when nobody is logged in. */
  pick(language: string): string | null;
}

/**
 * Who gets an app chat handed to a person (owner, 21 Dec 2026): the call agents logged in now
 * (`loadLeadAgents`, the same "logged in" as WhatsApp chats), in turn (`pickLeadAgent`'s fair share:
 * whoever was given one longest ago goes next, app chats included), preferring an agent whose
 * `Staff.spokenLanguages` has the chat's language, else anyone logged in. Never an owner's own account.
 * Nobody logged in: null (the chat waits, unassigned, for the next round).
 */
@Injectable()
export class AppChatAgentPicker {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
  ) {}

  async round(now: Date): Promise<AppChatRound> {
    const agents = await loadLeadAgents(this.prisma, now, await this.pricing.current());
    const working = agents.filter((a) => a.onShift && !a.onLeave && !a.ownerAccount);
    if (working.length === 0) return { pick: () => null };
    const ids = working.map((a) => a.id);
    const [languages, lastChats] = await Promise.all([
      this.prisma.staff.findMany({ where: { id: { in: ids } }, select: { id: true, spokenLanguages: true } }),
      this.prisma.appChatConversation.findMany({
        where: { assignedStaffId: { in: ids }, assignedAt: { not: null } },
        orderBy: { assignedAt: 'desc' },
        take: 500,
        select: { assignedStaffId: true, assignedAt: true },
      }),
    ]);
    const speaks = new Map(languages.map((s) => [s.id, new Set(s.spokenLanguages.map((l) => l.trim().toLowerCase()))]));
    // In turn across WhatsApp chats, partner leads and app chats: the latest of the three counts.
    const latest = new Map<string, Date>();
    for (const row of lastChats) {
      if (!row.assignedStaffId || !row.assignedAt) continue;
      const before = latest.get(row.assignedStaffId);
      if (!before || row.assignedAt > before) latest.set(row.assignedStaffId, row.assignedAt);
    }
    const pool: LeadAgent[] = working.map((a) => {
      const chat = latest.get(a.id);
      const last = a.lastAssignedAt && chat ? (a.lastAssignedAt > chat ? a.lastAssignedAt : chat) : (a.lastAssignedAt ?? chat ?? null);
      return { id: a.id, code: a.code, teamLeadId: a.teamLeadId, onShift: true, openItems: a.openItems, lastAssignedAt: last, onLeave: false, ownerAccount: false };
    });
    return {
      pick: (language: string) => {
        const wanted = language.trim().toLowerCase();
        const preferred = pool.filter((a) => speaks.get(a.id)?.has(wanted));
        const chosen = pickLeadAgent(preferred, []) ?? pickLeadAgent(pool, []);
        if (!chosen) return null;
        // The next chat of this round goes to the next agent in turn.
        const agent = pool.find((a) => a.id === chosen.staffId);
        if (agent) agent.lastAssignedAt = now;
        return chosen.staffId;
      },
    };
  }
}
