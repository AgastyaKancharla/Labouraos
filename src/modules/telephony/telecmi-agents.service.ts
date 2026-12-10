import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { decryptCallRoutingPhone } from '../staff/call-routing-key';
import { setTeleCmiScreenAgents, teleCmiAgentMap } from './telecmi';

const REFRESH_MS = 30_000;
/** What TeleCMI hands out: a user id like `5003_33339475` (letters, digits, `_`, `-`, `.`). */
const AGENT_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{2,59}$/;
/** An Indian mobile or office number, 10 digits, the way the app stores calling phones. */
const PHONE = /^[6-9]\d{9}$/;

export interface TeleCmiAgentRow {
  id: string;
  callingPhone: string;
  agentId: string;
  /** `screen` rows are edited here; `server` rows come from the TELECMI_AGENTS setting and are read only. */
  source: 'screen' | 'server';
  /** Staff with this calling phone set (so the CEO sees who the line is for), or null. */
  staff: { id: string; name: string; role: string } | null;
  updatedAt: string | null;
}

function tenDigits(value: unknown): string {
  return String(value ?? '').replace(/\D/g, '').slice(-10);
}

/**
 * Calling agents on screen (10 Dec 2026, "Calling agents" under the CEO menu).
 *
 * Until now every new agent's TeleCMI user sat in the TELECMI_AGENTS server setting, so adding or replacing one meant
 * editing a secret and restarting the server. Now the CEO adds, replaces and removes them here. The rows are copied into
 * memory (setTeleCmiScreenAgents) at start, every 30 seconds, and straight after each change, in the web and the worker
 * process alike. A row here wins over the same phone in the server setting, which stays as the fallback.
 */
@Injectable()
export class TeleCmiAgentsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TeleCmiAgentsService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.refresh();
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.refresh(), REFRESH_MS);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    setTeleCmiScreenAgents(new Map());
  }

  /** Reload the rows into memory. A failure keeps what is already loaded. */
  async refresh(): Promise<void> {
    try {
      const rows = await this.prisma.teleCmiAgent.findMany({ select: { callingPhone: true, agentId: true } });
      setTeleCmiScreenAgents(new Map(rows.map((r) => [r.callingPhone, r.agentId])));
    } catch (error) {
      this.logger.warn(`Could not load the calling agents: ${(error as Error).message}`);
    }
  }

  /** Every agent the system knows: the screen's, then the server setting's that the screen does not override. */
  async list(): Promise<{ rows: TeleCmiAgentRow[]; serverSettingRows: number }> {
    const screen = await this.prisma.teleCmiAgent.findMany({ orderBy: { createdAt: 'asc' } });
    const fromServer = teleCmiAgentMap(process.env.TELECMI_AGENTS);
    const screenPhones = new Set(screen.map((r) => r.callingPhone));
    const phones = [...screen.map((r) => r.callingPhone), ...[...fromServer.keys()].filter((p) => !screenPhones.has(p))];
    const people = await this.staffByCallingPhone(new Set(phones));
    const rows: TeleCmiAgentRow[] = [
      ...screen.map((r) => ({ id: r.id, callingPhone: r.callingPhone, agentId: r.agentId, source: 'screen' as const, staff: people.get(r.callingPhone) ?? null, updatedAt: r.updatedAt.toISOString() })),
      ...[...fromServer].filter(([p]) => !screenPhones.has(p)).map(([callingPhone, agentId]) => ({ id: `server:${callingPhone}`, callingPhone, agentId, source: 'server' as const, staff: people.get(callingPhone) ?? null, updatedAt: null })),
    ];
    return { rows, serverSettingRows: fromServer.size };
  }

  /** Add an agent, or replace the TeleCMI user (or phone) of an existing one. One phone, one user, both ways. */
  async save(actor: { id: string }, body: { callingPhone?: unknown; agentId?: unknown }, id?: string): Promise<TeleCmiAgentRow> {
    const callingPhone = tenDigits(body?.callingPhone);
    if (!PHONE.test(callingPhone)) throw new BadRequestException('The calling phone is 10 digits, starting with 6, 7, 8 or 9');
    const agentId = typeof body?.agentId === 'string' ? body.agentId.trim() : '';
    if (!AGENT_ID.test(agentId)) throw new BadRequestException('The TeleCMI user id is letters, digits, dots, dashes or underscores, like 5003_33339475');

    const existing = id ? await this.prisma.teleCmiAgent.findUnique({ where: { id } }) : await this.prisma.teleCmiAgent.findUnique({ where: { callingPhone } });
    if (id && !existing) throw new NotFoundException('That calling agent is not on the list');
    const clash = await this.prisma.teleCmiAgent.findFirst({ where: { agentId, ...(existing ? { id: { not: existing.id } } : {}) } });
    if (clash) throw new ConflictException(`The TeleCMI user ${agentId} is already used by the phone ending ${clash.callingPhone.slice(-4)}. Remove that one first.`);
    if (existing && existing.callingPhone !== callingPhone) {
      const phoneTaken = await this.prisma.teleCmiAgent.findUnique({ where: { callingPhone } });
      if (phoneTaken) throw new ConflictException(`The phone ending ${callingPhone.slice(-4)} already has an agent. Edit that row instead.`);
    }

    let saved;
    try {
      saved = existing
        ? await this.prisma.teleCmiAgent.update({ where: { id: existing.id }, data: { callingPhone, agentId, updatedByStaffId: actor.id } })
        : await this.prisma.teleCmiAgent.create({ data: { callingPhone, agentId, createdByStaffId: actor.id, updatedByStaffId: actor.id } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('That phone or TeleCMI user is already on the list');
      throw error;
    }
    await this.audit.log({
      actorId: actor.id,
      action: existing ? 'telecmi_agent.changed' : 'telecmi_agent.added',
      entityType: 'TeleCmiAgent',
      entityCode: `…${callingPhone.slice(-4)}`,
      before: existing ? { agentId: existing.agentId, phoneLast4: existing.callingPhone.slice(-4) } : undefined,
      after: { agentId, phoneLast4: callingPhone.slice(-4) },
    });
    await this.refresh();
    const people = await this.staffByCallingPhone(new Set([callingPhone]));
    return { id: saved.id, callingPhone, agentId, source: 'screen', staff: people.get(callingPhone) ?? null, updatedAt: saved.updatedAt.toISOString() };
  }

  async remove(actor: { id: string }, id: string): Promise<{ removed: true }> {
    const row = await this.prisma.teleCmiAgent.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('That calling agent is not on the list (rows from the server setting cannot be removed here)');
    await this.prisma.teleCmiAgent.delete({ where: { id } });
    await this.audit.log({
      actorId: actor.id,
      action: 'telecmi_agent.removed',
      entityType: 'TeleCmiAgent',
      entityCode: `…${row.callingPhone.slice(-4)}`,
      before: { agentId: row.agentId, phoneLast4: row.callingPhone.slice(-4) },
    });
    await this.refresh();
    return { removed: true };
  }

  /** Active staff whose calling phone is one of these (the phone is stored encrypted, so they are compared one by one). */
  private async staffByCallingPhone(phones: Set<string>): Promise<Map<string, { id: string; name: string; role: string }>> {
    const out = new Map<string, { id: string; name: string; role: string }>();
    if (phones.size === 0) return out;
    const staff = await this.prisma.staff.findMany({
      where: { status: 'active', callRoutingPhone: { not: null } },
      select: { id: true, name: true, role: true, callRoutingPhone: true },
    });
    for (const s of staff) {
      try {
        const phone = tenDigits(decryptCallRoutingPhone(s.callRoutingPhone!));
        if (phones.has(phone) && !out.has(phone)) out.set(phone, { id: s.id, name: s.name, role: s.role });
      } catch {
        // an unreadable value belongs to no one here
      }
    }
    return out;
  }
}
