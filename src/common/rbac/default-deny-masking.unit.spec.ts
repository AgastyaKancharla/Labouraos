import { CallHandler, ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import { PiiMaskingInterceptor } from './pii-masking.interceptor';
import { ALL_STAFF_ROLES, RBAC_MATRIX } from './rbac.types';
import { seesMoney } from './money-visibility';

/**
 * Default-deny (security, 9 Dec 2026): phone numbers and money are masked for every role that is not
 * explicitly allowed, so a role added later (or one nobody has heard of) can never receive them by omission.
 * Full numbers: the CEO only. Money: the roles the code knows (except Manager, who is money-blind).
 */
const FULL = '+919876543210';

async function run(role: string | undefined, body: unknown): Promise<Record<string, unknown>> {
  const interceptor = new PiiMaskingInterceptor();
  const req: Record<string, unknown> = role === undefined ? {} : { user: { role, sub: 'x' } };
  const context = { switchToHttp: () => ({ getRequest: () => req }) } as unknown as ExecutionContext;
  const next: CallHandler = { handle: () => of(JSON.parse(JSON.stringify(body))) };
  return (await lastValueFrom(await interceptor.intercept(context, next))) as Record<string, unknown>;
}

const KNOWN_ROLES = Array.from(new Set<string>([...ALL_STAFF_ROLES, ...Object.keys(RBAC_MATRIX)]));
const UNKNOWN_ROLES = ['intern', 'auditor', 'CEO', 'Ceo ', 'ceo ', 'admin', 'superuser', 'viewer', 'customer', 'future_role'];

describe('default-deny phone and money masking', () => {
  const body = { phone: FULL, whatsappPhone: FULL, feePaise: 49900, name: 'A' };

  it('knows the six staff roles and the Quality Auditor', () => {
    expect(KNOWN_ROLES.sort()).toEqual(['call_agent', 'ceo', 'field_agent', 'finance', 'manager', 'quality_auditor', 'team_lead']);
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

  it('every role in the matrix except the CEO is masked, and only the money-known roles see money', async () => {
    for (const role of Object.keys(RBAC_MATRIX).filter((r) => r !== 'ceo')) {
      const out = await run(role, body);
      expect([role, JSON.stringify(out).includes('9876543210')]).toEqual([role, false]);
    }
    for (const role of Object.keys(RBAC_MATRIX)) {
      expect([role, seesMoney(role)]).toEqual([role, ['manager', 'quality_auditor'].includes(role) ? false : true]);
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

  it.each(KNOWN_ROLES.filter((r) => r !== 'ceo'))('known role %p never gets a full phone number', async (role) => {
    const out = await run(role, body);
    expect(JSON.stringify(out)).not.toContain('9876543210');
  });

  it('only the CEO gets the full number', async () => {
    const out = await run('ceo', body);
    expect(out.phone).toBe(FULL);
    expect(out.feePaise).toBe(49900);
  });

  it('existing roles keep what they saw: agents and Team Leads keep money fields, Manager does not', async () => {
    for (const role of ['call_agent', 'field_agent', 'team_lead', 'finance', 'ceo']) {
      expect(seesMoney(role)).toBe(true);
    }
    expect(seesMoney('manager')).toBe(false);
    expect(seesMoney(undefined)).toBe(true);
  });
});
