import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { pinSignInOn } from '../customer-auth/customer-signin-mode';
import { PrismaService } from '../prisma/prisma.service';
import { AUTOMATIC_HITS_SWITCH } from './automatic-hits';
import { RuntimeSwitchClock } from './runtime-switch.clock';
import {
  APP_INTERVIEWS_SWITCH,
  APP_SIGNUP_CODE_SWITCH,
  RUNTIME_SWITCHES,
  SWITCH_BY_KEY,
  envKillName,
  invalidValueReason,
  isInternalKey,
} from './runtime-switch.keys';

const CACHE_MS = 15_000;
/** Switches that may be on only while the Laboura app proves a new number with a code. */
const NEEDS_PROVEN_NUMBER = [APP_INTERVIEWS_SWITCH];

/** A comma list of staff codes as a list, each once. */
const codesOf = (value: string) => [...new Set(value.split(',').map((c) => c.trim()).filter(Boolean))];

export interface SwitchActor {
  id: string;
  role: string;
}

/** The switch behind the selfie and ID check step (registration-steps.policy.ts); kept here so this file does not import that module. */
const ID_CHECK_SWITCH = 'registration_selfie_id';

/**
 * Runtime switches (owner, 21 Dec 2026): the CEO turns new features on and off from the app, with no deploy.
 * value(key) = environment kill (RUNTIME_SWITCH_<KEY>=off) else the database row else the default; 15-second cache that a
 * change clears on this server. Every change is audited with before, after and the reason.
 */
@Injectable()
export class RuntimeSwitchService {
  private readonly cache = new Map<string, { value: string | null; at: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: RuntimeSwitchClock,
  ) {}

  /** The current value of a listed switch. Unknown keys read as 'off'. */
  async value(key: string): Promise<string> {
    const def = SWITCH_BY_KEY.get(key);
    if (!def) return 'off';
    if (process.env[envKillName(key)]?.trim().toLowerCase() === 'off') return 'off';
    return (await this.stored(key)) ?? def.default;
  }

  async isOn(key: string): Promise<boolean> {
    return (await this.value(key)) !== 'off';
  }

  /** Is the new Inbox screen shown to this staff code? ('on' = everyone; a comma list = those codes only). */
  async inboxScreenFor(staffCode: string): Promise<boolean> {
    const value = await this.value('inbox_screen');
    if (value === 'off') return false;
    if (value === 'on') return true;
    const wanted = staffCode.trim().toLowerCase();
    return value.split(',').some((code) => code.trim().toLowerCase() === wanted);
  }

  /** Internal values (job cursors); keys must start with "_". Not cached across servers, not audited. */
  async getInternal(key: string): Promise<string | null> {
    this.requireInternal(key);
    const row = await this.prisma.runtimeSwitch.findUnique({ where: { key } });
    return row?.value ?? null;
  }

  async setInternal(key: string, value: string): Promise<void> {
    this.requireInternal(key);
    await this.prisma.runtimeSwitch.upsert({
      where: { key },
      create: { key, value, updatedByStaffId: null },
      update: { value, updatedByStaffId: null },
    });
  }

  /** Every listed switch with its value, default, and who changed it and when (CEO and Manager screen). */
  async list() {
    const rows = await this.prisma.runtimeSwitch.findMany({ where: { key: { in: RUNTIME_SWITCHES.map((s) => s.key) } } });
    const byKey = new Map(rows.map((r) => [r.key, r]));
    const staffIds = [...new Set(rows.map((r) => r.updatedByStaffId).filter((id): id is string => !!id))];
    const staff = staffIds.length
      ? await this.prisma.staff.findMany({ where: { id: { in: staffIds } }, select: { id: true, name: true } })
      : [];
    const names = new Map(staff.map((s) => [s.id, s.name]));
    const out = [];
    for (const def of RUNTIME_SWITCHES) {
      const row = byKey.get(def.key);
      out.push({
        key: def.key,
        label: def.label,
        description: def.description,
        allowed: def.allowed,
        allowsCodes: def.allowsCodes === true,
        default: def.default,
        changeableBy: def.changeableBy,
        value: await this.value(def.key),
        forcedOff: process.env[envKillName(def.key)]?.trim().toLowerCase() === 'off',
        changedAt: row ? row.updatedAt.toISOString() : null,
        changedBy: row?.updatedByStaffId ? (names.get(row.updatedByStaffId) ?? null) : null,
      });
    }
    return out;
  }

  /** What this signed-in person needs to know: the outcome gate, his Inbox screen, flood mode. */
  async mine(staffCode: string) {
    return {
      outcomeGate: await this.isOn('outcome_gate'),
      inboxScreen: await this.inboxScreenFor(staffCode),
      floodMode: await this.isOn('flood_mode'),
      /** Owner, 26 Dec 2026: false while the automatic hit rule is paused; screens that warn "this is a hit" say so. */
      automaticHits: await this.isOn(AUTOMATIC_HITS_SWITCH),
      /** Owner, 27 Dec 2026: false while call-centre links ask only for consent (switch registration_selfie_id off); the CEO's "Waiting on ID check" tiles read it. */
      idCheck: await this.isOn(ID_CHECK_SWITCH),
    };
  }

  async set(actor: SwitchActor, key: string, value: unknown, reason: unknown) {
    const def = SWITCH_BY_KEY.get(key);
    if (!def || isInternalKey(key)) throw new NotFoundException('No such switch');
    if (!def.changeableBy.includes(actor.role as 'ceo' | 'manager')) {
      throw new ForbiddenException('You cannot change this switch');
    }
    if (typeof value !== 'string' || !value.trim()) throw new BadRequestException('A value is required');
    const next = value.trim();
    const bad = invalidValueReason(def, next);
    if (bad) throw new BadRequestException(bad);
    if (key === 'all_chats_to' && next !== 'off') await this.requireCallAgents(next);
    await this.requireProvenNumbers(key, next);
    const why = typeof reason === 'string' ? reason.trim() : '';
    if (why.length < 3 || why.length > 200) throw new BadRequestException('Say why in 3 to 200 characters');

    const before = await this.stored(key, true);
    await this.prisma.runtimeSwitch.upsert({
      where: { key },
      create: { key, value: next, updatedByStaffId: actor.id },
      update: { value: next, updatedByStaffId: actor.id },
    });
    this.cache.delete(key);
    await this.audit.log({
      actorId: actor.id,
      action: 'runtime_switch.changed',
      entityType: 'runtime_switch',
      entityCode: key,
      before: { value: before ?? def.default },
      after: { value: next },
      reason: why,
      changedFields: ['value'],
    });
    return { key, value: next };
  }

  /**
   * "All WhatsApp chats to" (owner, 22 Dec 2026): the call agents every chat goes to and when that was last set, or null
   * when it is off. A named agent who is no longer active is left out; with nobody left it counts as off.
   */
  async allChatsTo(): Promise<{ staffIds: string[]; since: Date; setBy: string | null } | null> {
    const value = await this.value('all_chats_to');
    if (value === 'off') return null;
    const [row, staff] = await Promise.all([
      this.prisma.runtimeSwitch.findUnique({ where: { key: 'all_chats_to' }, select: { updatedAt: true, updatedByStaffId: true } }),
      this.prisma.staff.findMany({
        where: { code: { in: codesOf(value), mode: 'insensitive' }, role: 'call_agent', status: 'active' },
        select: { id: true },
        orderBy: { code: 'asc' },
      }),
    ]);
    return row && staff.length > 0 ? { staffIds: staff.map((s) => s.id), since: row.updatedAt, setBy: row.updatedByStaffId } : null;
  }

  /**
   * Paid interviews in the Laboura app only while the app checks a number with a code (26 Dec 2026): with a PIN alone
   * anyone can sign up on somebody else's number, match and be sent to a real shop. Codes at every sign-in (`otp` mode) are
   * that check already.
   */
  private async requireProvenNumbers(key: string, next: string) {
    if (!pinSignInOn()) return;
    if (NEEDS_PROVEN_NUMBER.includes(key) && next === 'on' && !(await this.isOn(APP_SIGNUP_CODE_SWITCH))) {
      throw new ConflictException('First turn on "WhatsApp code when signing up in the Laboura app". Without it anyone can sign up with somebody else\'s number.');
    }
    if (key === APP_SIGNUP_CODE_SWITCH && next === 'off') {
      for (const other of NEEDS_PROVEN_NUMBER) {
        if (await this.isOn(other)) throw new ConflictException(`First turn off "${SWITCH_BY_KEY.get(other)!.label}". It needs numbers checked with a code.`);
      }
    }
  }

  private async requireCallAgents(value: string) {
    const codes = codesOf(value);
    const found = await this.prisma.staff.findMany({
      where: { code: { in: codes, mode: 'insensitive' }, role: 'call_agent', status: 'active' },
      select: { code: true },
    });
    const known = new Set(found.map((s) => s.code.toLowerCase()));
    const missing = codes.filter((c) => !known.has(c.toLowerCase()));
    if (missing.length > 0) throw new BadRequestException(`Not an active call agent: ${missing.join(', ')}`);
  }

  private requireInternal(key: string) {
    if (!isInternalKey(key)) throw new BadRequestException('Internal keys start with an underscore');
  }

  private async stored(key: string, fresh = false): Promise<string | null> {
    const nowMs = this.clock.now().getTime();
    const hit = this.cache.get(key);
    if (!fresh && hit && nowMs - hit.at < CACHE_MS) return hit.value;
    const row = await this.prisma.runtimeSwitch.findUnique({ where: { key } });
    const value = row?.value ?? null;
    this.cache.set(key, { value, at: nowMs });
    return value;
  }
}
