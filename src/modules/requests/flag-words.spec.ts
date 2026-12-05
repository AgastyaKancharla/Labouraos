import { flagAboutCode, flagPlainText, resolveFlagAbout } from './flag-words';

const at = new Date('2026-12-05T17:40:00Z'); // 11:10 PM in India

describe('flags in plain words (TL / Manager test, 5 Dec 2026)', () => {
  it('finds who a flag is about from its details', () => {
    expect(flagAboutCode({ jobSeekerCode: 'JS-T0006', note: 'x' })).toEqual({ type: 'job_seeker', code: 'JS-T0006' });
    expect(flagAboutCode({ referralCode: 'RF-00002' })).toEqual({ type: 'referral', code: 'RF-00002' });
    expect(flagAboutCode({ businessCode: 'BZ-00009' })).toEqual({ type: 'business', code: 'BZ-00009' });
    expect(flagAboutCode({ window: 'odd_hours' })).toBeNull();
  });

  it('a "Fake" registration flag names the job seeker with the code and says what the Team Lead wrote', () => {
    const text = flagPlainText('registration_suspect', { jobSeekerCode: 'JS-T0006', note: 'name looks invented' }, { type: 'job_seeker', code: 'JS-T0006', name: 'TEST Naresh' }, at);
    expect(text).toBe("The Team Lead marked JS-T0006 · TEST Naresh's registration as possibly fake: name looks invented");
  });

  it('a name check says what differs, with no raw code word', () => {
    const about = { type: 'job_seeker' as const, code: 'JS-T0002', name: 'TEST Sita' };
    const few = flagPlainText('name_check', { reason: 'too_few_words', likelySpelling: true }, about, at) as string;
    expect(few).toContain('JS-T0002 · TEST Sita');
    expect(few).toContain('fewer than two words in common');
    expect(few).toContain('spelling difference');
    expect(few).not.toContain('too_few_words');
    expect(flagPlainText('name_check', { reason: 'different', stillVerified: true }, about, at)).toContain('verified earlier');
  });

  it('a login at an odd hour says when and which hours count as odd', () => {
    expect(flagPlainText('odd_hour_login', { window: 'odd_hours' }, null, at)).toBe('Signed in at 11:10 PM, outside the normal hours (between 10 PM and 6 AM).');
  });

  it('other flags are left to the screen', () => {
    expect(flagPlainText('visit_short', {}, null, at)).toBeNull();
  });
});

describe('flag "about" from the subject (an Aadhaar name check has no code in its details)', () => {
  it('looks the person up by subjectType and subjectId, and by code when the details name one', async () => {
    const people = [
      { id: 'j2', code: 'JS-T0002', name: 'TEST Sita' },
      { id: 'j6', code: 'JS-T0006', name: 'TEST Naresh' },
    ];
    const about = await resolveFlagAbout(
      [
        { id: 'f1', subjectType: 'job_seeker', subjectId: 'j2', details: { reason: 'too_few_words' } },
        { id: 'f2', subjectType: 'job_seeker', subjectId: 'j6', details: { jobSeekerCode: 'JS-T0006' } },
        { id: 'f3', subjectType: 'staff', subjectId: 's1', details: {} },
      ],
      async (type) => (type === 'job_seeker' ? people : []),
    );
    expect(about.get('f1')).toEqual({ type: 'job_seeker', code: 'JS-T0002', name: 'TEST Sita' });
    expect(about.get('f2')).toEqual({ type: 'job_seeker', code: 'JS-T0006', name: 'TEST Naresh' });
    expect(about.has('f3')).toBe(false);
  });
});
