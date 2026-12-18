import { funnelCohort } from './job-seeker-funnel';

describe('who counts as registered (owner, 18 Dec 2026: "Registered in December, job seeker 0")', () => {
  const range = { from: new Date('2026-11-30T18:30:00.000Z'), to: new Date('2026-12-31T18:29:59.999Z') };
  it('with numbers checked, only a verified number counts (as before)', () => {
    expect(funnelCohort(range, { NO_CODE_PROOF: 'on' } as NodeJS.ProcessEnv)).toMatchObject({ phoneVerified: true });
    expect(funnelCohort(range, {} as NodeJS.ProcessEnv)).toMatchObject({ phoneVerified: true });
  });
  it('with NUMBER_CHECK=off no number is ever verified, so every saved job seeker counts', () => {
    expect(funnelCohort(range, { NO_CODE_PROOF: 'on', NUMBER_CHECK: 'off' } as NodeJS.ProcessEnv)).not.toHaveProperty('phoneVerified');
  });
});
