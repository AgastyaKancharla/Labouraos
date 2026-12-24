/**
 * A small in-memory stand-in for PrismaService, enough for the app chat's unit tests to run without a
 * database. It understands the filters the app chat uses: equality (null included), in, not, gt/gte/lt/lte,
 * OR, AND, `select` (top level), `orderBy` on one field, `take`, and the one open conversation per account
 * and profile (the partial unique index of migration 20270119000100_app_chat): a second open one is P2002.
 */
import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';

type Row = Record<string, unknown>;
type Where = Record<string, unknown>;

const OPS = new Set(['in', 'notIn', 'not', 'gt', 'gte', 'lt', 'lte', 'equals']);

function plain(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !(v instanceof Date) && !Array.isArray(v);
}

function same(a: unknown, b: unknown): boolean {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  return a === b;
}

function cmp(a: unknown, b: unknown): number {
  const x = a instanceof Date ? a.getTime() : (a as number | string);
  const y = b instanceof Date ? b.getTime() : (b as number | string);
  return x < y ? -1 : x > y ? 1 : 0;
}

function ops(value: unknown, filter: Record<string, unknown>): boolean {
  for (const [op, arg] of Object.entries(filter)) {
    if (op === 'equals' && !same(value, arg)) return false;
    if (op === 'in' && !(arg as unknown[]).some((x) => same(x, value))) return false;
    if (op === 'notIn' && (value == null || (arg as unknown[]).some((x) => same(x, value)))) return false;
    if (op === 'not') {
      if (arg === null) {
        if (value == null) return false;
      } else if (plain(arg)) {
        if (value == null || ops(value, arg)) return false;
      } else if (value == null || same(value, arg)) {
        return false;
      }
    }
    if (op === 'gt' && (value == null || cmp(value, arg) <= 0)) return false;
    if (op === 'gte' && (value == null || cmp(value, arg) < 0)) return false;
    if (op === 'lt' && (value == null || cmp(value, arg) >= 0)) return false;
    if (op === 'lte' && (value == null || cmp(value, arg) > 0)) return false;
  }
  return true;
}

export function matches(row: Row, where: Where | undefined): boolean {
  if (!where) return true;
  for (const [key, cond] of Object.entries(where)) {
    if (cond === undefined) continue;
    if (key === 'OR') {
      if (!(cond as Where[]).some((w) => matches(row, w))) return false;
      continue;
    }
    if (key === 'AND') {
      const list = Array.isArray(cond) ? (cond as Where[]) : [cond as Where];
      if (!list.every((w) => matches(row, w))) return false;
      continue;
    }
    if (key === 'NOT') {
      const list = Array.isArray(cond) ? (cond as Where[]) : [cond as Where];
      if (list.some((w) => matches(row, w))) return false;
      continue;
    }
    if (plain(cond) && Object.keys(cond).every((k) => OPS.has(k))) {
      if (!ops(row[key], cond)) return false;
      continue;
    }
    if (cond === null ? row[key] != null : !same(row[key], cond)) return false;
  }
  return true;
}

function pick(row: Row, select: unknown): Row {
  if (!plain(select)) return { ...row };
  return Object.fromEntries(Object.keys(select).filter((k) => select[k]).map((k) => [k, row[k]]));
}

function order(rows: Row[], orderBy: unknown): Row[] {
  const list = Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : [];
  if (list.length === 0) return rows;
  return [...rows].sort((a, b) => {
    for (const o of list as Record<string, 'asc' | 'desc'>[]) {
      const [field, dir] = Object.entries(o)[0];
      const c = cmp(a[field], b[field]);
      if (c !== 0) return dir === 'desc' ? -c : c;
    }
    return 0;
  });
}

/** Prisma.DbNull / JsonNull written into a Json column read back as null. */
function stored(data: Row): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(data)) out[k] = v === Prisma.DbNull || v === Prisma.JsonNull ? null : v;
  return out;
}

const DEFAULTS: Record<string, () => Row> = {
  appChatConversation: () => ({
    profileCode: null, language: 'en', status: 'bot', handoffTopic: null, handoffAt: null, waitingSince: null,
    assignedStaffId: null, assignedAt: null, lastCustomerAt: null, lastAgentAt: null, closedAt: null, closedByStaffId: null,
  }),
  appChatMessage: () => ({ staffId: null, body: null, textKey: null, params: null, englishText: null, buttons: null, tappedButtonId: null }),
};

export class AppChatFakePrisma {
  tables: Record<string, Row[]> = {
    appChatConversation: [],
    appChatMessage: [],
    staff: [],
    jobSeeker: [],
    business: [],
    referral: [],
    customerProfile: [],
    customerAccount: [],
    payment: [],
  };

  private clash(model: string, row: Row, ignore?: Row): boolean {
    if (model !== 'appChatConversation' || row.status === 'closed') return false;
    return this.tables.appChatConversation.some(
      (r) => r !== ignore && r.status !== 'closed' && r.customerAccountId === row.customerAccountId && r.profileId === row.profileId,
    );
  }

  private delegate(model: string) {
    const table = () => this.tables[model];
    return {
      findMany: async (args: { where?: Where; orderBy?: unknown; take?: number; select?: unknown } = {}) => {
        let rows = order(table().filter((r) => matches(r, args.where)), args.orderBy);
        if (args.take !== undefined) rows = rows.slice(0, args.take);
        return rows.map((r) => pick(r, args.select));
      },
      findFirst: async (args: { where?: Where; orderBy?: unknown; select?: unknown } = {}) => {
        const row = order(table().filter((r) => matches(r, args.where)), args.orderBy)[0];
        return row ? pick(row, args.select) : null;
      },
      findUnique: async (args: { where: Where; select?: unknown }) => {
        const row = table().find((r) => matches(r, args.where));
        return row ? pick(row, args.select) : null;
      },
      findUniqueOrThrow: async (args: { where: Where; select?: unknown }) => {
        const row = table().find((r) => matches(r, args.where));
        if (!row) throw new Error(`${model} not found`);
        return pick(row, args.select);
      },
      count: async (args: { where?: Where } = {}) => table().filter((r) => matches(r, args.where)).length,
      create: async (args: { data: Row; select?: unknown }) => {
        const now = new Date();
        const row: Row = { id: randomUUID(), createdAt: now, updatedAt: now, ...(DEFAULTS[model]?.() ?? {}), ...stored(args.data) };
        if (this.clash(model, row)) throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
        table().push(row);
        return pick(row, args.select);
      },
      update: async (args: { where: Where; data: Row }) => {
        const row = table().find((r) => matches(r, args.where));
        if (!row) throw new Error(`${model} not found`);
        Object.assign(row, stored(args.data), { updatedAt: new Date() });
        return { ...row };
      },
      updateMany: async (args: { where?: Where; data: Row }) => {
        const rows = table().filter((r) => matches(r, args.where));
        for (const row of rows) {
          if (this.clash(model, { ...row, ...args.data }, row)) throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
          Object.assign(row, stored(args.data), { updatedAt: new Date() });
        }
        return { count: rows.length };
      },
      deleteMany: async (args: { where?: Where } = {}) => {
        const gone = table().filter((r) => matches(r, args.where));
        this.tables[model] = table().filter((r) => !gone.includes(r));
        if (model === 'appChatConversation') {
          const ids = new Set(gone.map((r) => r.id));
          this.tables.appChatMessage = this.tables.appChatMessage.filter((m) => !ids.has(m.conversationId));
        }
        return { count: gone.length };
      },
    };
  }

  get appChatConversation() { return this.delegate('appChatConversation'); }
  get appChatMessage() { return this.delegate('appChatMessage'); }
  get staff() { return this.delegate('staff'); }
  get jobSeeker() { return this.delegate('jobSeeker'); }
  get business() { return this.delegate('business'); }
  get referral() { return this.delegate('referral'); }
  get customerProfile() { return this.delegate('customerProfile'); }
  get customerAccount() { return this.delegate('customerAccount'); }
  get payment() { return this.delegate('payment'); }
}
