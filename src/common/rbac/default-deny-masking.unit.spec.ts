import { CallHandler, ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import { PiiMaskingInterceptor } from './pii-masking.interceptor';
import { ALL_STAFF_ROLES, RBAC_MATRIX } from './rbac.types';
import { JOINER_LETTER_ANSWER, JOINER_PAY_ANSWER, seesMoney } from './money-visibility';

/**
 * Default-deny (security, 9 Dec 2026): phone numbers and money are masked for every role that is not
 * explicitly allowed, so a role added later (or one nobody has heard of) can never receive them by omission.
 * Full numbers: the CEO only. Money: the roles the code knows (except Manager, who is money-blind).
 */
const FULL = '+919876543210';
/** Owner decision, 17 Dec 2026: these roles see whole numbers everywhere, like the CEO (every answer audited). */
const FULL_ROLES = ['ceo', 'call_agent', 'field_agent', 'team_lead', 'manager'];

async function run(role: string | undefined, body: unknown, flags: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const interceptor = new PiiMaskingInterceptor();
  const req: Record<string, unknown> = role === undefined ? { ...flags } : { user: { role, sub: 'x' }, ...flags };
  const context = { switchToHttp: () => ({ getRequest: () => req }) } as unknown as ExecutionContext;
  const next: CallHandler = { handle: () => of(JSON.parse(JSON.stringify(body))) };
  return (await lastValueFrom(await interceptor.intercept(context, next))) as Record<string, unknown>;
}

const KNOWN_ROLES = Array.from(new Set<string>([...ALL_STAFF_ROLES, ...Object.keys(RBAC_MATRIX)]));
const UNKNOWN_ROLES = ['intern', 'auditor', 'CEO', 'Ceo ', 'ceo ', 'admin', 'superuser', 'viewer', 'customer', 'future_role'];

describe('default-deny phone and money masking', () => {
  const body = { phone: FULL, whatsappPhone: FULL, feePaise: 49900, name: 'A' };

  it('knows the six staff roles, HR and the Quality Auditor', () => {
    expect(KNOWN_ROLES.sort()).toEqual(['call_agent', 'ceo', 'field_agent', 'finance', 'hr', 'manager', 'quality_auditor', 'team_lead']);
  });

  it('HR reads a joiner\'s two pay figures only on a request flagged JOINER_PAY_ANSWER; HR is still money-blind everywhere else (12 Dec 2026)', async () => {
    const joiner = { name: 'A', probationPaise: 1200000, confirmedPaise: 1800000 };
    expect(seesMoney('hr')).toBe(false);
    const plain = await run('hr', joiner);
    expect(plain.probationPaise).toBeUndefined();
    expect(plain.confirmedPaise).toBeUndefined();
    const flagged = await run('hr', joiner, { [JOINER_PAY_ANSWER]: true });
    expect(flagged).toMatchObject({ probationPaise: 1200000, confirmedPaise: 1800000 });
    // The flag opens nothing for any other money-blind role.
    for (const role of ['manager', 'quality_auditor', 'future_role']) {
      const out = await run(role, joiner, { [JOINER_PAY_ANSWER]: true });
      expect(out.probationPaise).toBeUndefined();
    }
  });

  it('HR keeps the amounts on a request flagged JOINER_LETTER_ANSWER (the offer and appointment letter, 15 Dec 2026); the flag opens nothing for any other role and seesMoney(hr) stays false', async () => {
    const letter = { refNo: 'OFFER-1', text: 'Gross pay Rs 15,000 a month', probationPaise: 1500000 };
    expect(seesMoney('hr')).toBe(false);
    const plain = await run('hr', letter);
    expect(plain.probationPaise).toBeUndefined();
    expect(JSON.stringify(plain)).not.toContain('15,000');
    const flagged = await run('hr', letter, { [JOINER_LETTER_ANSWER]: true });
    expect(flagged).toMatchObject({ text: 'Gross pay Rs 15,000 a month', probationPaise: 1500000 });
    for (const role of ['manager', 'quality_auditor', 'future_role']) {
      const out = await run(role, letter, { [JOINER_LETTER_ANSWER]: true });
      expect(out.probationPaise).toBeUndefined();
      expect(JSON.stringify(out)).not.toContain('15,000');
    }
  });

  it('the Quality Auditor is a known role with every resource denied, masked phones and no money', async () => {
    for (const grant of Object.values(RBAC_MATRIX.quality_auditor)) {
      expect([grant.read.allowed, grant.write.allowed]).toEqual([false, false]);
    }
    const out = await run('quality_auditor', body);
    expect(JSON.stringify(out)).not.toContain('9876543210');
    expect(out.phone).toMatch(/3210$/);
    expect(out.feePaise).toBeUndefined();
    expect(seesMoney('quality_auditor')).toBe(false);
  });

  it('every role in the matrix outside FULL_ROLES is masked, and only the money-known roles see money', async () => {
    for (const role of Object.keys(RBAC_MATRIX).filter((r) => !FULL_ROLES.includes(r))) {
      const out = await run(role, body);
      expect([role, JSON.stringify(out).includes('9876543210')]).toEqual([role, false]);
    }
    for (const role of Object.keys(RBAC_MATRIX)) {
      expect([role, seesMoney(role)]).toEqual([role, ['manager', 'quality_auditor', 'hr'].includes(role) ? false : true]);
    }
  });

  it.each(UNKNOWN_ROLES)('unknown role %p gets masked phones and no money', async (role) => {
    const out = await run(role, body);
    expect(JSON.stringify(out)).not.toContain(FULL);
    expect(JSON.stringify(out)).not.toContain('9876543210');
    expect(out.phone).toMatch(/3210$/);
    expect(out.feePaise).toBeUndefined();
    expect(seesMoney(role)).toBe(false);
  });

  it.each(KNOWN_ROLES.filter((r) => !FULL_ROLES.includes(r)))('known role %p never gets a full phone number', async (role) => {
    const out = await run(role, body);
    expect(JSON.stringify(out)).not.toContain('9876543210');
  });

  it.each(FULL_ROLES)('%p gets the full number (owner, 17 Dec 2026)', async (role) => {
    const out = await run(role, body);
    expect(out.phone).toBe(FULL);
  });


  it('HR gets masked phones and no money (it is a known role, but not a money role)', async () => {
    const out = await run('hr', body);
    expect(out.phone).toMatch(/3210$/);
    expect(out.feePaise).toBeUndefined();
    expect(seesMoney('hr')).toBe(false);
  });

  it('existing roles keep what they saw: agents and Team Leads keep money fields, Manager does not', async () => {
    for (const role of ['call_agent', 'field_agent', 'team_lead', 'finance', 'ceo']) {
      expect(seesMoney(role)).toBe(true);
    }
    expect(seesMoney('manager')).toBe(false);
    expect(seesMoney(undefined)).toBe(true);
  });
});

/**
 * Audit feedback to agents (9 Dec 2026): the call-quality answers (call lists with the "Audited" badge, one call with
 * every audit, an agent's own reviews) carry only the last 4 digits of the person's number, for every role but the
 * CEO and for any role nobody has heard of. The routes' own e2e specs prove the real answers; this proves the
 * interceptor holds for the shape they send even if a future field carries a full number.
 */
describe('default-deny masking on the call quality answers', () => {
  const quality = {
    rows: [{ id: 'c1', phoneLast4: '3210', audits: [{ id: 'a1', auditLabel: 'Team Lead audit', score: 90 }] }],
    call: { id: 'c1', phoneLast4: '3210', contactPhone: FULL, with: 'JS-00001 · Suresh' },
    reviews: [{ id: 'a1', callerPhone: FULL, thread: [{ text: 'Thanks' }] }],
    // PR 3b: the audit's chat as the thread routes send it
    chat: { auditId: 'a1', open: true, canPost: true, unread: 1, messages: [{ id: 'm1', kind: 'message', text: 'Thanks', by: { name: 'Anil', role: 'manager' }, mine: false, phone: FULL }] },
  };
  const flat = (value: unknown) => JSON.stringify(value);

  it.each([...UNKNOWN_ROLES, ...KNOWN_ROLES.filter((r) => !FULL_ROLES.includes(r))])('role %p never gets a full number from a call quality answer', async (role) => {
    const out = await run(role, quality);
    expect(flat(out)).not.toContain('9876543210');
    // Finance sees none of a number; every other role keeps the last 4.
    if (role === 'finance') expect(flat(out)).not.toContain('3210');
    else expect(flat(out)).toContain('3210');
  });

  it.each(FULL_ROLES)('%p gets the full number from a call quality answer (owner, 17 Dec 2026)', async (role) => {
    expect(flat(await run(role, quality))).toContain(FULL);
  });
});
