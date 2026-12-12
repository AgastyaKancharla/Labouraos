import { BadRequestException, ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { istDay } from './finance-rules';
import { isMonthKey } from './payroll-rules';
import {
  EsiParams,
  LwfParams,
  NO_STATUTORY,
  PROPOSED_DEFAULTS,
  PfParams,
  PtParams,
  STATUTORY_KINDS,
  STATUTORY_LABELS,
  StatutoryConfig,
  StatutoryKind,
  StatutoryParamsByKind,
  isStatutoryKind,
  parseStatutoryParams,
} from './statutory-rules';

interface Actor {
  id: string;
  role: string;
}

/** Shown beside the petrol switch: whether petrol counts in PF and ESI wages is a question for the CA (owner decision 11 Dec 2026). */
export const PETROL_WAGES_NOTE = 'CA to confirm';

/** The company's registration numbers (company data, never a person's). */
export const REGISTRATION_FIELDS = ['pfCode', 'esiCode', 'ptRegistrationNo', 'lwfNo', 'tan', 'shopsEstablishmentNo'] as const;
export type RegistrationField = (typeof REGISTRATION_FIELDS)[number];
const SWITCH_FIELDS: Record<StatutoryKind, 'pfEnabled' | 'esiEnabled' | 'ptEnabled' | 'lwfEnabled'> = {
  pf: 'pfEnabled',
  esi: 'esiEnabled',
  pt: 'ptEnabled',
  lwf: 'lwfEnabled',
};
const REGISTRATION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 /.-]{0,39}$/;

export interface CompanyStatutoryView {
  pfEnabled: boolean;
  esiEnabled: boolean;
  ptEnabled: boolean;
  lwfEnabled: boolean;
  pfCode: string | null;
  esiCode: string | null;
  ptRegistrationNo: string | null;
  lwfNo: string | null;
  tan: string | null;
  shopsEstablishmentNo: string | null;
}

const NOTHING_SET: CompanyStatutoryView = {
  pfEnabled: false,
  esiEnabled: false,
  ptEnabled: false,
  lwfEnabled: false,
  pfCode: null,
  esiCode: null,
  ptRegistrationNo: null,
  lwfNo: null,
  tan: null,
  shopsEstablishmentNo: null,
};

/**
 * Statutory settings (HR wave 1): the company's switches and registration numbers, and the
 * rate sets with an effective month. Only the CEO writes (the CA confirms each set first);
 * the CEO and Finance read. Every switch is OFF until the CEO turns it on, so payroll deducts
 * nothing by default. All writes are audited with the fields that changed (no personal data:
 * these are company numbers).
 */
@Injectable()
export class StatutoryService {
  private readonly logger = new Logger(StatutoryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async company(): Promise<CompanyStatutoryView> {
    const row = await this.prisma.companyStatutory.findUnique({ where: { id: 'company' } });
    if (!row) return { ...NOTHING_SET };
    return {
      pfEnabled: row.pfEnabled,
      esiEnabled: row.esiEnabled,
      ptEnabled: row.ptEnabled,
      lwfEnabled: row.lwfEnabled,
      pfCode: row.pfCode,
      esiCode: row.esiCode,
      ptRegistrationNo: row.ptRegistrationNo,
      lwfNo: row.lwfNo,
      tan: row.tan,
      shopsEstablishmentNo: row.shopsEstablishmentNo,
    };
  }

  /**
   * Whether the petrol allowance counts in PF and ESI wages (CEO's switch, off until set; null = off).
   * A sheet keeps the value it was prepared with (`PayrollRun.petrolInStatutoryWages`).
   */
  async petrolInWages(): Promise<boolean> {
    const row = await this.prisma.companyStatutory.findUnique({ where: { id: 'company' }, select: { petrolInPfEsiWages: true } });
    return row?.petrolInPfEsiWages === true;
  }

  /** The rate set in force for a kind in a month: the latest row from a month on or before it. */
  private async inForce(kind: StatutoryKind, month: string) {
    return this.prisma.statutoryRate.findFirst({
      where: { kind, effectiveFromMonth: { lte: month } },
      orderBy: [{ effectiveFromMonth: 'desc' }, { createdAt: 'desc' }],
    });
  }

  /**
   * What payroll deducts in a month: a kind is on only if its switch is on AND a rate set is in
   * force for that month. Anything else is null, which deducts nothing.
   */
  async configFor(month: string): Promise<StatutoryConfig> {
    const company = await this.company();
    if (!STATUTORY_KINDS.some((k) => company[SWITCH_FIELDS[k]])) return { ...NO_STATUTORY };
    const config: StatutoryConfig = { pf: null, esi: null, pt: null, lwf: null };
    for (const kind of STATUTORY_KINDS) {
      if (!company[SWITCH_FIELDS[kind]]) continue;
      const row = await this.inForce(kind, month);
      if (!row) continue;
      try {
        const params = parseStatutoryParams(kind, row.params);
        if (kind === 'pf') config.pf = params as PfParams;
        else if (kind === 'esi') config.esi = params as EsiParams;
        else if (kind === 'pt') config.pt = params as PtParams;
        else config.lwf = params as LwfParams;
      } catch (e) {
        // A stored set that no longer passes the checks deducts nothing rather than guessing.
        this.logger.error(`Statutory ${kind} set ${row.id} is invalid and is ignored: ${(e as Error).message}`);
      }
    }
    return config;
  }

  /** The Settings screen: switches, registration numbers, the set in force and the history of each kind. */
  async view(now: Date) {
    const company = await this.company();
    const month = istDay(now).slice(0, 7);
    const rows = await this.prisma.statutoryRate.findMany({ orderBy: [{ effectiveFromMonth: 'desc' }, { createdAt: 'desc' }], take: 200 });
    const names = new Map(
      (await this.prisma.staff.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.setByStaffId))] } }, select: { id: true, name: true } })).map((s) => [s.id, s.name]),
    );
    return {
      month,
      company,
      petrolInPfEsiWages: await this.petrolInWages(),
      petrolNote: PETROL_WAGES_NOTE,
      kinds: STATUTORY_KINDS.map((kind) => {
        const mine = rows.filter((r) => r.kind === kind);
        const current = mine.find((r) => r.effectiveFromMonth <= month) ?? null;
        const shape = (r: (typeof rows)[number]) => ({ id: r.id, effectiveFromMonth: r.effectiveFromMonth, params: r.params, note: r.note, setBy: names.get(r.setByStaffId) ?? null, setAt: r.createdAt.toISOString() });
        return {
          kind,
          label: STATUTORY_LABELS[kind],
          enabled: company[SWITCH_FIELDS[kind]],
          // On = switched on and a set is in force; "switched on, no set" deducts nothing.
          deducting: company[SWITCH_FIELDS[kind]] && current !== null,
          current: current ? shape(current) : null,
          history: mine.map(shape),
          proposedDefaults: PROPOSED_DEFAULTS[kind],
        };
      }),
      note: 'Every deduction is ₹0 until the CA has confirmed its numbers, the CEO has saved them and switched it on. The proposed numbers are only a starting point from the HR plan.',
    };
  }

  private requireCeo(actor: Actor, what: string) {
    if (actor.role !== 'ceo') throw new ForbiddenException(`Only the CEO ${what}`);
  }

  /** The CEO saves a rate set from a month (a new row; history is kept). The numbers come from the CA. */
  async setRate(input: { kind?: unknown; effectiveFromMonth?: unknown; params?: unknown; note?: unknown }, actor: Actor) {
    this.requireCeo(actor, 'sets statutory rates');
    if (!isStatutoryKind(input.kind)) throw new BadRequestException('kind is pf, esi, pt or lwf');
    const kind = input.kind;
    if (!isMonthKey(input.effectiveFromMonth)) throw new BadRequestException('effectiveFromMonth must look like 2027-01');
    const effectiveFromMonth = input.effectiveFromMonth;
    let params: StatutoryParamsByKind[StatutoryKind];
    try {
      params = parseStatutoryParams(kind, input.params);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    const note = typeof input.note === 'string' && input.note.trim() ? input.note.trim().slice(0, 300) : null;
    const before = await this.inForce(kind, effectiveFromMonth);
    const row = await this.prisma.statutoryRate.create({
      data: { kind, effectiveFromMonth, params: params as unknown as Prisma.InputJsonValue, note, setByStaffId: actor.id },
    });
    await this.audit.log({
      actorId: actor.id,
      action: 'statutory.rate_set',
      entityType: 'StatutoryRate',
      entityCode: `${kind}:${effectiveFromMonth}`,
      before: before ? { effectiveFromMonth: before.effectiveFromMonth, params: before.params as Record<string, unknown> } : null,
      after: { kind, effectiveFromMonth, params: params as unknown as Record<string, unknown> },
      changedFields: ['params', 'effectiveFromMonth'],
      reason: note ?? undefined,
    });
    return { id: row.id, kind, effectiveFromMonth };
  }

  /**
   * The CEO switches deductions on or off. Switching one on needs a rate set already in force for
   * the current month (never "on" with no numbers), and a reason. Months already prepared are
   * frozen: a switch only changes sheets prepared after it.
   */
  async setSwitches(input: Partial<Record<StatutoryKind, unknown>> & { reason?: unknown }, actor: Actor, now: Date) {
    this.requireCeo(actor, 'switches statutory deductions on or off');
    const reason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 300) : '';
    if (reason.length < 3) throw new BadRequestException('Write the reason (for example "CA confirmed PF from January")');
    const wanted: Partial<Record<StatutoryKind, boolean>> = {};
    for (const kind of STATUTORY_KINDS) {
      const v = input[kind];
      if (v === undefined) continue;
      if (typeof v !== 'boolean') throw new BadRequestException(`${kind} must be true or false`);
      wanted[kind] = v;
    }
    if (!Object.keys(wanted).length) throw new BadRequestException('Send at least one of pf, esi, pt, lwf');
    const before = await this.company();
    const month = istDay(now).slice(0, 7);
    for (const kind of STATUTORY_KINDS) {
      if (wanted[kind] === true && !before[SWITCH_FIELDS[kind]] && !(await this.inForce(kind, month))) {
        throw new BadRequestException(`Save the ${STATUTORY_LABELS[kind]} numbers first: nothing can be switched on without them`);
      }
    }
    const next: CompanyStatutoryView = { ...before };
    for (const kind of STATUTORY_KINDS) if (wanted[kind] !== undefined) next[SWITCH_FIELDS[kind]] = wanted[kind] as boolean;
    await this.writeCompany(next, actor.id);
    const changed = STATUTORY_KINDS.filter((k) => before[SWITCH_FIELDS[k]] !== next[SWITCH_FIELDS[k]]);
    if (changed.length) {
      await this.audit.log({
        actorId: actor.id,
        action: 'statutory.switch_changed',
        entityType: 'CompanyStatutory',
        entityCode: 'company',
        before: { pf: before.pfEnabled, esi: before.esiEnabled, pt: before.ptEnabled, lwf: before.lwfEnabled },
        after: { pf: next.pfEnabled, esi: next.esiEnabled, pt: next.ptEnabled, lwf: next.lwfEnabled },
        changedFields: changed.map((k) => SWITCH_FIELDS[k]),
        reason,
      });
    }
    return this.view(now);
  }

  /**
   * The CEO switches the petrol allowance into PF and ESI wages, or out of them (the CA confirms first). Months already
   * prepared are frozen: the switch only changes sheets prepared after it. Needs a reason; audited with the field name.
   */
  async setPetrolInWages(input: { included?: unknown; reason?: unknown }, actor: Actor, now: Date) {
    this.requireCeo(actor, 'decides whether petrol counts in PF and ESI wages');
    if (typeof input.included !== 'boolean') throw new BadRequestException('included must be true or false');
    const reason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 300) : '';
    if (reason.length < 3) throw new BadRequestException('Write the reason (for example "CA confirmed petrol counts in PF wages")');
    const before = await this.petrolInWages();
    if (before !== input.included) {
      await this.prisma.companyStatutory.upsert({
        where: { id: 'company' },
        create: { id: 'company', petrolInPfEsiWages: input.included, updatedByStaffId: actor.id },
        update: { petrolInPfEsiWages: input.included, updatedByStaffId: actor.id },
      });
      await this.audit.log({
        actorId: actor.id,
        action: 'statutory.petrol_in_wages_changed',
        entityType: 'CompanyStatutory',
        entityCode: 'company',
        before: { petrolInPfEsiWages: before },
        after: { petrolInPfEsiWages: input.included },
        changedFields: ['petrolInPfEsiWages'],
        reason,
      });
    }
    return this.view(now);
  }

  /** The CEO fills the company's registration numbers (null or '' clears one). */
  async setRegistrations(input: Partial<Record<RegistrationField, unknown>>, actor: Actor, now: Date) {
    this.requireCeo(actor, 'sets the registration numbers');
    const before = await this.company();
    const next: CompanyStatutoryView = { ...before };
    const changed: RegistrationField[] = [];
    for (const field of REGISTRATION_FIELDS) {
      const v = input[field];
      if (v === undefined) continue;
      let value: string | null;
      if (v === null || (typeof v === 'string' && v.trim() === '')) value = null;
      else if (typeof v === 'string' && REGISTRATION_PATTERN.test(v.trim())) value = v.trim();
      else throw new BadRequestException(`${field} is letters, digits, spaces, dots, dashes and slashes, up to 40 characters`);
      if (value !== before[field]) {
        next[field] = value;
        changed.push(field);
      }
    }
    if (changed.length) {
      await this.writeCompany(next, actor.id);
      await this.audit.log({ actorId: actor.id, action: 'statutory.registration_set', entityType: 'CompanyStatutory', entityCode: 'company', changedFields: [...changed] });
    }
    return this.view(now);
  }

  private async writeCompany(v: CompanyStatutoryView, actorId: string) {
    await this.prisma.companyStatutory.upsert({
      where: { id: 'company' },
      create: {
        id: 'company',
        pfEnabled: v.pfEnabled,
        esiEnabled: v.esiEnabled,
        ptEnabled: v.ptEnabled,
        lwfEnabled: v.lwfEnabled,
        pfCode: v.pfCode,
        esiCode: v.esiCode,
        ptRegistrationNo: v.ptRegistrationNo,
        lwfNo: v.lwfNo,
        tan: v.tan,
        shopsEstablishmentNo: v.shopsEstablishmentNo,
        updatedByStaffId: actorId,
      },
      update: {
        pfEnabled: v.pfEnabled,
        esiEnabled: v.esiEnabled,
        ptEnabled: v.ptEnabled,
        lwfEnabled: v.lwfEnabled,
        pfCode: v.pfCode,
        esiCode: v.esiCode,
        ptRegistrationNo: v.ptRegistrationNo,
        lwfNo: v.lwfNo,
        tan: v.tan,
        shopsEstablishmentNo: v.shopsEstablishmentNo,
        updatedByStaffId: actorId,
      },
    });
  }
}
