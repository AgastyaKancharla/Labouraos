import { FlagEscalationService } from './flag-escalation.service';

describe('flag "about" from the subject (Aadhaar name check has no code in its details)', () => {
  it('looks the person up by subjectType and subjectId, and by code when the details name one', async () => {
    const prisma = {
      jobSeeker: { findMany: jest.fn().mockResolvedValue([{ id: 'j2', code: 'JS-T0002', name: 'TEST Sita' }, { id: 'j6', code: 'JS-T0006', name: 'TEST Naresh' }]) },
      referral: { findMany: jest.fn().mockResolvedValue([]) },
      business: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new FlagEscalationService(prisma as never, {} as never, {} as never, {} as never, {} as never, {} as never);
    const about = await (service as unknown as { aboutOf: (r: unknown[]) => Promise<Map<string, unknown>> }).aboutOf([
      { id: 'f1', kind: 'name_check', subjectType: 'job_seeker', subjectId: 'j2', details: { reason: 'too_few_words' } },
      { id: 'f2', kind: 'registration_suspect', subjectType: 'job_seeker', subjectId: 'j6', details: { jobSeekerCode: 'JS-T0006' } },
      { id: 'f3', kind: 'odd_hour_login', subjectType: 'staff', subjectId: 's1', details: {} },
    ]);
    expect(about.get('f1')).toEqual({ type: 'job_seeker', code: 'JS-T0002', name: 'TEST Sita' });
    expect(about.get('f2')).toEqual({ type: 'job_seeker', code: 'JS-T0006', name: 'TEST Naresh' });
    expect(about.has('f3')).toBe(false);
  });
});
