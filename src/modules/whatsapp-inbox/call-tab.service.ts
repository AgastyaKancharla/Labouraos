import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceService } from '../attendance/attendance.service';
import { teleCmiAgentMap } from '../telephony/telecmi';
import { decryptCallRoutingPhone } from '../staff/call-routing-key';
import { LeadCallActor, LeadCallService } from './lead-call.service';
import { WhatsAppInboxClock } from './whatsapp-inbox.clock';

/** The 10 digits of a stored calling phone (same rule as the TELECMI_AGENTS map). */
const tenDigits = (phone: string): string => phone.replace(/\D/g, '').slice(-10);

/** The TeleCMI agent id is `<extension>_<app id>`; the phone's transfer takes the extension. */
export function extensionOfAgent(agentId: string): string | null {
  const ext = agentId.split('_')[0];
  return /^[A-Za-z0-9]{1,12}$/.test(ext) ? ext : null;
}

/**
 * 7 Dec: what the Call tab (dial pad, recent calls, the team to transfer to) needs on top of the calls API.
 * Own calls only; no phone number leaves the server.
 */
@Injectable()
export class CallTabService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly leadCalls: LeadCallService,
    private readonly attendance: AttendanceService,
    private readonly clock: WhatsAppInboxClock,
  ) {}

  dial(actor: LeadCallActor, phone: string) {
    return this.leadCalls.dial(actor, phone, this.clock.now());
  }

  /** The signed-in person's last calls (outgoing and answered incoming), newest first, with who it was. */
  async recent(actor: LeadCallActor) {
    const since = new Date(this.clock.now().getTime() - 14 * 24 * 60 * 60_000);
    const rows = await this.prisma.callRecord.findMany({
      where: { staffId: actor.id, createdAt: { gte: since }, providerStatus: { not: 'failed' } },
      orderBy: { createdAt: 'desc' },
      take: 40,
      select: {
        id: true, code: true, direction: true, providerStatus: true, answered: true, durationSec: true,
        startedAt: true, createdAt: true, subjectType: true, subjectId: true, agentOutcome: true,
      },
    });
    const ids = (type: string) => [...new Set(rows.filter((r) => r.subjectType === type && r.subjectId).map((r) => r.subjectId as string))];
    const pick = async (model: 'jobSeeker' | 'business' | 'referral', type: string) => {
      const found = ids(type);
      if (found.length === 0) return new Map<string, { name: string; code: string }>();
      const people = await (this.prisma[model] as unknown as { findMany(args: unknown): Promise<{ id: string; name: string; code: string }[]> }).findMany({
        where: { id: { in: found } },
        select: { id: true, name: true, code: true },
      });
      return new Map(people.map((p) => [p.id, { name: p.name, code: p.code }]));
    };
    const [seekers, businesses, partners] = await Promise.all([
      pick('jobSeeker', 'job_seeker'),
      pick('business', 'business'),
      pick('referral', 'referral'),
    ]);
    const lookup: Record<string, Map<string, { name: string; code: string }>> = { job_seeker: seekers, business: businesses, referral: partners };
    return rows.map((r) => {
      const who = r.subjectType && r.subjectId ? lookup[r.subjectType]?.get(r.subjectId) ?? null : null;
      return {
        id: r.id,
        code: r.code,
        direction: r.direction === 'inbound' ? 'inbound' : 'outbound',
        status: r.providerStatus,
        answered: r.answered,
        durationSec: r.durationSec,
        at: (r.startedAt ?? r.createdAt).toISOString(),
        subjectType: r.subjectType,
        subjectId: r.subjectId,
        name: who?.name ?? null,
        personCode: who?.code ?? null,
        outcome: r.agentOutcome,
      };
    });
  }

  /**
   * The office staff a call can be handed to: everyone with a calling phone that has a TeleCMI user (so they have a browser
   * phone), not the asker. `extension` is what the phone dials for a hand-over; `free` is Available now.
   */
  async team(actor: LeadCallActor) {
    const agents = teleCmiAgentMap();
    const staff = await this.prisma.staff.findMany({
      where: { id: { not: actor.id }, status: 'active', role: { in: ['call_agent', 'team_lead', 'manager', 'ceo'] }, callRoutingPhone: { not: null } },
      select: { id: true, name: true, role: true, callRoutingPhone: true },
      orderBy: { name: 'asc' },
    });
    const out: { id: string; name: string; role: string; extension: string; free: boolean }[] = [];
    for (const s of staff) {
      let phone: string;
      try {
        phone = tenDigits(decryptCallRoutingPhone(s.callRoutingPhone!));
      } catch {
        continue;
      }
      const agentId = agents.get(phone);
      const extension = agentId ? extensionOfAgent(agentId) : null;
      if (!extension) continue;
      out.push({ id: s.id, name: s.name, role: s.role, extension, free: await this.attendance.isAvailable(s.id) });
    }
    return out;
  }
}
