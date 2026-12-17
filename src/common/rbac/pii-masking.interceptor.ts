import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  Optional,
  StreamableFile,
} from '@nestjs/common';
import { Stream } from 'stream';
import { Observable } from 'rxjs';
import { mergeMap } from 'rxjs/operators';
import { Request } from 'express';
import { JwtPayload } from '../auth/jwt-payload.interface';
import { AuditService } from '../audit/audit.service';
import { JOINER_LETTER_ANSWER, JOINER_PAY_ANSWER, OWN_PAY_ANSWER, PHOTO_LINK_ANSWER, seesMoney, stripManagerMoney } from './money-visibility';

/** Identity details Finance never sees (phone-like keys are matched by `isPhoneLikeKey`). */
const PII_KEYS = new Set([
  'kycReference',
  'kycDetails',
]);

/**
 * A key that holds a phone number (H1, security check 12 Nov): matched by name,
 * case-insensitive, so a field added later is masked without a list to update —
 * phone, mobile, WhatsApp, contact or alternate number, caller, signed phone,
 * last 4 digits and so on, with or without a Number/No/Last4/Masked ending.
 * Keys that only describe a phone (phoneVerified, phoneVerifiedAt, phoneHash,
 * whatsappOptIn, hasSmartphone with a true/false value…) are not numbers and are
 * left alone; `callRoutingPhone` is removed from every answer separately.
 */
const PHONE_KEY =
  /(phone|mobile|whatsapp|msisdn|virtualnumber|contactnumber|contactno|alternatenumber|altnumber|callernumber|calleenumber|fromnumber|tonumber|dialednumber|diallednumber|landline|telephone)(numbers?|nos?|num|e164|last4|last4digits|suffix|masked|full|raw|digits)?s?$/;

export function isPhoneLikeKey(key: string): boolean {
  const normalised = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (normalised === 'callroutingphone') return false;
  return PHONE_KEY.test(normalised);
}

/** Digits in a value. Agents see the last 4: a value with 4 or fewer (a stored last-4) is already that. */
function digitCount(value: string | number): number {
  return String(value).replace(/\D/g, '').length;
}

/** A value that can carry (part of) a phone number: text or a number with at least one digit. */
function phoneLikeValue(value: unknown): value is string | number {
  return (typeof value === 'string' || typeof value === 'number') && /\d/.test(String(value));
}

/**
 * Phone numbers are default-deny: any signed-in role that is not the CEO (full numbers) or Finance
 * (none at all) sees only the last 4 digits — agents, Team Leads, Managers and any role added later.
 */

/** Roles that receive full phone numbers; every such answer is audit-logged. */
/**
 * Owner decision, 17 Dec 2026: call agents, field agents, Team Leads and Managers see whole numbers everywhere in their
 * consoles, like the CEO ("remove the stars, I want to see the whole number"). Finance still sees none; the Quality
 * Auditor and any role added later still get the last 4 digits (default-deny). Every answer is audited (logFullPhoneView).
 */
const FULL_PHONE_ROLES = new Set(['ceo', 'call_agent', 'field_agent', 'team_lead', 'manager', 'hr', 'finance', 'quality_auditor']);

/**
 * Set on a request whose answer hands a field agent the one number he is about to dial from the phone's
 * own dial pad (owner decision 8 Dec 2026, AGENTS.md §7). Nothing else is in that answer, and every
 * showing is audited by the route itself (last 4 digits only).
 */
export const DIALPAD_NUMBER_ANSWER = '__labouraDialpadNumberAnswer';
/**
 * Set on the one answer that shows a call agent the full number of a caller whose call was handed to him: the
 * incoming / missed call card (owner decision, 17 Dec 2026: "show the full number and add a Call button"). Only that
 * card's own fields are in the answer, and every showing is audited by the service (last 4 digits only).
 */
export const CALLER_NUMBER_ANSWER = '__labouraCallerNumberAnswer';

export const FULL_PHONE_VIEW_ACTION = 'pii.full_phone_viewed';
export const FULL_PHONE_VIEW_ENTITY = 'full_phone_view';
/** Upper bound on record references kept in one audit row. */
const MAX_LOGGED_RECORDS = 5000;
const FULL_PHONE_LOGGED = Symbol('fullPhoneViewLogged');

/** Last 4 digits only, for example `******1234`. */
export function maskPhoneLast4(value: unknown): string {
  const digits = String(value).replace(/\D/g, '');
  return `******${digits.slice(-4)}`;
}

function isAgentPhoneKey(key: string): boolean {
  return isPhoneLikeKey(key);
}

/**
 * Finance: no phone number at all and no identity details (Master Guide, People
 * and roles: "Money records, with personal details masked"; AGENTS.md §7:
 * "Finance sees none"). Every phone-like field, and every number in a list under
 * a phone-like key, becomes `********`.
 */
export function maskPii<T>(data: T, seen = new WeakSet<object>(), opts: { phones: boolean } = { phones: true }): T {
  if (data === null || data === undefined) {
    return data;
  }

  if (typeof data === 'object') {
    if (data instanceof Date) {
      return data;
    }
    if (seen.has(data)) {
      return data;
    }
    seen.add(data);
  }

  if (Array.isArray(data)) {
    return data.map((item) => maskPii(item, seen, opts)) as unknown as T;
  }

  if (typeof data === 'object') {
    const masked: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data)) {
      if (key === 'callRoutingPhone') {
        continue;
      }
      if (PII_KEYS.has(key) && value !== null && value !== undefined) {
        masked[key] = value === '[changed]' ? value : '********';
      } else if (opts.phones && isPhoneLikeKey(key) && phoneLikeValue(value)) {
        masked[key] = value === '[changed]' ? value : '********';
      } else if (opts.phones && isPhoneLikeKey(key) && Array.isArray(value)) {
        masked[key] = value.map((item) => (phoneLikeValue(item) ? '********' : maskPii(item, seen, opts)));
      } else if (typeof value === 'object' && value !== null) {
        masked[key] = maskPii(value, seen, opts);
      } else {
        masked[key] = value;
      }
    }
    return masked as unknown as T;
  }

  return data;
}

/** Last-4 phone masking for call agents, field agents and team leads. */
export function maskAgentPhones<T>(data: T, seen = new WeakSet<object>()): T {
  if (data === null || data === undefined) {
    return data;
  }

  if (typeof data === 'object') {
    if (data instanceof Date) {
      return data;
    }
    if (seen.has(data)) {
      return data;
    }
    seen.add(data);
  }

  if (Array.isArray(data)) {
    return data.map((item) => maskAgentPhones(item, seen)) as unknown as T;
  }

  if (typeof data === 'object') {
    const masked: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data)) {
      if (key === 'callRoutingPhone') {
        continue;
      }
      if (isAgentPhoneKey(key) && phoneLikeValue(value) && digitCount(value) > 4) {
        masked[key] = maskPhoneLast4(value);
      } else if (isAgentPhoneKey(key) && Array.isArray(value)) {
        masked[key] = value.map((item) => (phoneLikeValue(item) && digitCount(item) > 4 ? maskPhoneLast4(item) : maskAgentPhones(item, seen)));
      } else if (typeof value === 'object' && value !== null) {
        masked[key] = maskAgentPhones(value, seen);
      } else {
        masked[key] = value;
      }
    }
    return masked as unknown as T;
  }

  return data;
}

function omitCallRoutingPhone(data: unknown, seen = new WeakSet<object>()): void {
  if (data === null || data === undefined || typeof data !== 'object') {
    return;
  }
  if (data instanceof Date || seen.has(data)) {
    return;
  }
  seen.add(data);
  if (Array.isArray(data)) {
    for (const item of data) {
      omitCallRoutingPhone(item, seen);
    }
    return;
  }
  const record = data as Record<string, unknown>;
  if ('callRoutingPhone' in record) {
    delete record.callRoutingPhone;
  }
  for (const value of Object.values(record)) {
    omitCallRoutingPhone(value, seen);
  }
}

/**
 * Account secrets that never leave the server, for any role including the CEO
 * and for public routes (security check 12 Nov, P1): a password hash, the TOTP
 * secret and its last used step, and every token hash (invite, used invite,
 * reset and so on). A service should never select them; this is the backstop.
 */
const SECRET_KEYS = new Set(['passwordhash', 'totpsecret', 'totplaststep']);

export function isSecretKey(key: string): boolean {
  const k = key.toLowerCase();
  return SECRET_KEYS.has(k) || k.endsWith('tokenhash');
}

/**
 * Removes secret keys everywhere in a response, in place. Walks arrays and
 * objects; streams, files, Dates and Buffers are left alone.
 */
export function stripSecrets(data: unknown, seen = new WeakSet<object>()): void {
  if (data === null || data === undefined || typeof data !== 'object' || seen.has(data)) {
    return;
  }
  if (
    data instanceof Date ||
    ArrayBuffer.isView(data) ||
    data instanceof ArrayBuffer ||
    data instanceof StreamableFile ||
    data instanceof Stream
  ) {
    return;
  }
  seen.add(data);
  if (Array.isArray(data)) {
    for (const item of data) {
      stripSecrets(item, seen);
    }
    return;
  }
  const record = data as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (isSecretKey(key)) {
      delete record[key];
    } else {
      stripSecrets(record[key], seen);
    }
  }
}

export interface FullPhoneRecordRef {
  id?: string;
  code?: string;
  fields: string[];
}

function isFullPhoneKey(key: string): boolean {
  return isAgentPhoneKey(key) && key.toLowerCase() !== 'virtualnumber';
}

function isFullPhoneValue(value: unknown): boolean {
  if (typeof value !== 'string' && typeof value !== 'number') {
    return false;
  }
  const text = String(value);
  if (text.includes('*') || text === '[changed]') {
    return false;
  }
  return text.replace(/\D/g, '').length >= 7;
}

/**
 * Lists the records in a response that carry a full phone number, by id and
 * code only. Phone numbers themselves never go into the audit log.
 */
export function collectFullPhoneRecords(
  data: unknown,
  found: FullPhoneRecordRef[] = [],
  seen = new WeakSet<object>(),
): FullPhoneRecordRef[] {
  if (data === null || data === undefined || typeof data !== 'object') {
    return found;
  }
  if (data instanceof Date || seen.has(data)) {
    return found;
  }
  seen.add(data);
  if (Array.isArray(data)) {
    for (const item of data) {
      collectFullPhoneRecords(item, found, seen);
    }
    return found;
  }
  const record = data as Record<string, unknown>;
  const fields = Object.entries(record)
    .filter(([key, value]) => isFullPhoneKey(key) && isFullPhoneValue(value))
    .map(([key]) => key);
  if (fields.length > 0) {
    const ref: FullPhoneRecordRef = { fields };
    if (typeof record.id === 'string') ref.id = record.id;
    if (typeof record.code === 'string') ref.code = record.code;
    found.push(ref);
  }
  for (const value of Object.values(record)) {
    if (value && typeof value === 'object') {
      collectFullPhoneRecords(value, found, seen);
    }
  }
  return found;
}

/** The one role that is not money-blind but reads joiner pay (the flag above); the CEO sees money anyway. */
const JOINER_PAY_ROLE = 'hr';

@Injectable()
export class PiiMaskingInterceptor implements NestInterceptor {
  constructor(@Optional() private readonly auditService?: AuditService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<
      Request & { user?: JwtPayload; [FULL_PHONE_LOGGED]?: boolean }
    >();
    const role = request.user?.role;

    return next.handle().pipe(
      mergeMap(async (data: unknown) => {
        stripSecrets(data);
        let out: unknown;
        if (role === 'finance') {
          // Owner decision, 17 Dec 2026 ("in whole software, the number should be shown"): Finance sees whole phone
          // numbers like everyone else; KYC references stay hidden from Finance.
          out = maskPii(data, new WeakSet<object>(), { phones: false });
          await this.logFullPhoneView(request, out);
        } else if (role === 'field_agent' && (request as unknown as Record<string, unknown>)[DIALPAD_NUMBER_ANSWER]) {
          omitCallRoutingPhone(data);
          out = data;
        } else if (role === 'call_agent' && (request as unknown as Record<string, unknown>)[CALLER_NUMBER_ANSWER]) {
          omitCallRoutingPhone(data);
          out = data;
        } else if (role && !FULL_PHONE_ROLES.has(role)) {
          // Default-deny: every role not in FULL_PHONE_ROLES (and Finance, above) gets masked numbers,
          // including a role this file has never heard of.
          out = maskAgentPhones(data);
        } else {
          omitCallRoutingPhone(data);
          out = data;
          if (role && FULL_PHONE_ROLES.has(role)) {
            await this.logFullPhoneView(request, data);
          }
        }
        const flags = request as unknown as Record<string, unknown>;
        if (!seesMoney(role) && !flags[OWN_PAY_ANSWER] && !flags[PHOTO_LINK_ANSWER] && !((flags[JOINER_PAY_ANSWER] || flags[JOINER_LETTER_ANSWER]) && role === JOINER_PAY_ROLE)) {
          out = stripManagerMoney(out);
        }
        return out;
      }),
    );
  }

  /**
   * One audit row per request that hands the CEO full phone numbers, listing
   * which records they came from. The interceptor can run twice on one
   * request (globally and on a controller), so the request is marked.
   */
  private async logFullPhoneView(
    request: Request & { user?: JwtPayload; [FULL_PHONE_LOGGED]?: boolean },
    data: unknown,
  ): Promise<void> {
    if (!this.auditService || !request.user || request[FULL_PHONE_LOGGED]) {
      return;
    }
    const records = collectFullPhoneRecords(data);
    if (records.length === 0) {
      return;
    }
    request[FULL_PHONE_LOGGED] = true;
    const routePath = (request.route as { path?: string } | undefined)?.path ?? request.path;
    await this.auditService.log({
      actorId: request.user.sub,
      action: FULL_PHONE_VIEW_ACTION,
      entityType: FULL_PHONE_VIEW_ENTITY,
      entityCode: request.user.code ?? request.user.sub,
      after: {
        method: request.method,
        route: routePath,
        recordCount: records.length,
        records: records.slice(0, MAX_LOGGED_RECORDS),
        truncated: records.length > MAX_LOGGED_RECORDS,
      },
      changedFields: [],
    });
  }
}
