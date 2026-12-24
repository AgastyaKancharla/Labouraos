import { RegistrationStepsPolicy } from './registration-steps.policy';

const FREE = { registrationOnly: true };
const PAY = { issuedTo: 'payment_link' };
const FULL = { issuedTo: 'field_agent' };
const REQUIRED = ['job_matching', 'profile_sharing', 'call_recording', 'aadhaar_verification', 'job_updates'];

function make(value: 'on' | 'off' | 'throws' | 'absent', data: { links?: Array<{ subjectId: string; metadata: unknown }>; seekers?: string[]; consents?: Array<{ subjectId: string; purpose: string }>; stops?: string[] } = {}) {
  const prisma = {
    publicLink: { findMany: jest.fn(async () => data.links ?? []) },
    jobSeeker: { findMany: jest.fn(async () => (data.seekers ?? []).map((id) => ({ id }))) },
    consent: { findMany: jest.fn(async () => data.consents ?? []) },
    identityVerification: { findMany: jest.fn(async () => (data.stops ?? []).map((jobSeekerId) => ({ jobSeekerId }))) },
  };
  const switches = value === 'absent' ? undefined : { isOn: jest.fn(async () => { if (value === 'throws') throw new Error('db down'); return value === 'on'; }) };
  return new RegistrationStepsPolicy(prisma as never, switches as never);
}

const all = (id: string) => REQUIRED.map((purpose) => ({ subjectId: id, purpose }));

describe('RegistrationStepsPolicy (owner, 21 Dec 2026)', () => {
  it('no switch service, or an unreadable switch: the old steps are required (the safe side)', async () => {
    expect(await make('absent').requiredForLink(FREE)).toBe(true);
    expect(await make('throws').requiredForLink(FREE)).toBe(true);
    expect(await make('throws').consentOnlyMatchableIds()).toEqual([]);
  });

  it('switch on: everything asks for the selfie and ID check', async () => {
    const policy = make('on');
    expect(await policy.requiredForLink(FREE)).toBe(true);
    expect(await policy.requiredForAgreementLink({ onboardingOnly: true })).toBe(true);
    expect((await policy.requiredForSeekers(['a'])).get('a')).toBe(true);
  });

  it('switch off: only call-centre links skip them; field, app and older links keep them', async () => {
    const policy = make('off');
    expect(await policy.requiredForLink(FREE)).toBe(false);
    expect(await policy.requiredForLink(PAY)).toBe(false);
    expect(await policy.requiredForLink(FULL)).toBe(true);
    expect(await policy.requiredForLink({ issuedTo: 'customer:xyz' })).toBe(true);
    expect(await policy.requiredForLink(null)).toBe(true);
    expect(await policy.requiredForAgreementLink({ onboardingOnly: true })).toBe(false);
    expect(await policy.requiredForAgreementLink({})).toBe(true);
  });

  it('a seeker is judged by his latest registration link; no link at all means required', async () => {
    const policy = make('off', { links: [{ subjectId: 'a', metadata: FREE }, { subjectId: 'a', metadata: FULL }, { subjectId: 'b', metadata: FULL }] });
    const map = await policy.requiredForSeekers(['a', 'b', 'c']);
    expect(map.get('a')).toBe(false); // newest first: the free link
    expect(map.get('b')).toBe(true);
    expect(map.get('c')).toBe(true);
    expect(await policy.requiredForSeeker('a')).toBe(false);
  });

  it('a link the software made by itself (reminder, nudge) does not decide: a person with only those stays "required"', async () => {
    const policy = make('off', { links: [{ subjectId: 'a', metadata: { registrationOnly: true, issuedTo: 'id_check_reminder' } }, { subjectId: 'b', metadata: { registrationOnly: true, issuedTo: 'whatsapp_nudge' } }, { subjectId: 'b', metadata: FULL }] });
    const map = await policy.requiredForSeekers(['a', 'b']);
    expect(map.get('a')).toBe(true);
    expect(map.get('b')).toBe(true); // his human-sent link was the field agent's
  });

  describe('consentOnlyMatchableIds: who can be matched before he pays', () => {
    it('a consented person with every required consent on a call-centre link, no under-18 stop', async () => {
      const policy = make('off', { seekers: ['a'], consents: all('a'), links: [{ subjectId: 'a', metadata: FREE }] });
      expect(await policy.consentOnlyMatchableIds()).toEqual(['a']);
    });
    it('not with a missing consent, an under-18 stop, a field link or no link', async () => {
      const policy = make('off', {
        seekers: ['missing', 'stopped', 'field', 'nolink'],
        consents: [...all('stopped'), ...all('field'), ...all('nolink'), { subjectId: 'missing', purpose: 'job_matching' }],
        links: [{ subjectId: 'missing', metadata: FREE }, { subjectId: 'stopped', metadata: FREE }, { subjectId: 'field', metadata: FULL }],
        stops: ['stopped'],
      });
      expect(await policy.consentOnlyMatchableIds()).toEqual([]);
    });
    it('nobody while the switch is on', async () => {
      const policy = make('on', { seekers: ['a'], consents: all('a'), links: [{ subjectId: 'a', metadata: FREE }] });
      expect(await policy.consentOnlyMatchableIds()).toEqual([]);
    });
    it('an empty narrowing list asks nothing', async () => {
      expect(await make('off').consentOnlyMatchableIds([])).toEqual([]);
    });
  });
});
