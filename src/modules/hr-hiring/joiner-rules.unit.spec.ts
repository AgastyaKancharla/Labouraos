import { ALWAYS_CEO_ONLY_ROLES, BOSS_ROLE_FOR, CEO_ONLY_JOINER_ROLES, HR_CREATABLE_ROLES, PAID_JOINER_ROLES, assertPayPair, isJoinerRole, istMonth, joinerNeedsPay, joinerRolesFor, mayMakeJoinerRole } from './joiner-rules';

describe('joiner rules', () => {
  it('accepts probation pay at or below the confirmed pay', () => {
    expect(assertPayPair(1200000, 1800000)).toEqual({ probationPaise: 1200000, confirmedPaise: 1800000 });
    expect(assertPayPair(1500000, 1500000)).toEqual({ probationPaise: 1500000, confirmedPaise: 1500000 });
  });
  it('refuses a probation pay above the confirmed pay, odd paise and non-numbers', () => {
    expect(() => assertPayPair(1800000, 1200000)).toThrow();
    expect(() => assertPayPair(1200050, 1800000)).toThrow();
    expect(() => assertPayPair('1200000', 1800000)).toThrow();
    expect(() => assertPayPair(0, 1800000)).toThrow();
    expect(() => assertPayPair(1200000.5, 1800000)).toThrow();
  });
  it('takes the month from the joining day', () => {
    expect(istMonth(new Date('2026-12-14T00:00:00.000Z'))).toBe('2026-12');
  });

  it('HR creates every role except the CEO and HR accounts (owner decision 12 Dec 2026)', () => {
    expect([...HR_CREATABLE_ROLES].sort()).toEqual(['call_agent', 'field_agent', 'finance', 'manager', 'quality_auditor', 'team_lead']);
    for (const role of ALWAYS_CEO_ONLY_ROLES) expect(isJoinerRole(role)).toBe(false);
    expect(isJoinerRole('owner')).toBe(false);
    expect(isJoinerRole('')).toBe(false);
  });

  it('every creatable role has a boss role (Team Lead for agents, Manager for Team Leads and auditors, the CEO for Manager and Finance)', () => {
    for (const role of HR_CREATABLE_ROLES) expect(BOSS_ROLE_FOR[role]).toBeDefined();
    expect(BOSS_ROLE_FOR.call_agent).toBe('team_lead');
    expect(BOSS_ROLE_FOR.field_agent).toBe('team_lead');
    expect(BOSS_ROLE_FOR.team_lead).toBe('manager');
    expect(BOSS_ROLE_FOR.quality_auditor).toBe('manager');
    expect(BOSS_ROLE_FOR.manager).toBe('ceo');
    expect(BOSS_ROLE_FOR.finance).toBe('ceo');
  });

  it('only salary-sheet roles need pay; the quality auditor has none', () => {
    expect(joinerNeedsPay('quality_auditor')).toBe(false);
    for (const role of PAID_JOINER_ROLES) expect(joinerNeedsPay(role)).toBe(true);
    expect(joinerNeedsPay('hr')).toBe(false);
  });

  it('HR makes the six roles only; the CEO makes those and an HR login; nobody else makes any (owner policy: HR and CEO logins are the CEO\'s)', () => {
    expect([...CEO_ONLY_JOINER_ROLES]).toEqual(['hr']);
    for (const role of HR_CREATABLE_ROLES) {
      expect(mayMakeJoinerRole(role, 'hr')).toBe(true);
      expect(mayMakeJoinerRole(role, 'ceo')).toBe(true);
    }
    expect(mayMakeJoinerRole('hr', 'hr')).toBe(false);
    expect(mayMakeJoinerRole('hr', 'ceo')).toBe(true);
    expect(mayMakeJoinerRole('ceo', 'hr')).toBe(false);
    expect(mayMakeJoinerRole('ceo', 'ceo')).toBe(false);
    expect(joinerRolesFor('manager')).toEqual([]);
    expect(joinerRolesFor('finance')).toEqual([]);
    expect(BOSS_ROLE_FOR.hr).toBe('ceo');
  });
});
