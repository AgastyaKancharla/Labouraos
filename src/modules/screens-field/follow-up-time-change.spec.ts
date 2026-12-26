import { FieldWorkExtrasService } from './field-work-extras.service';

/**
 * 4 Dec 2026: a request to change an interview's time is a follow-up task closed by Change time /
 * Cancel interview on the interview; by hand the server takes only "no_change_needed", so the
 * Field screen must offer only that answer (and show the request's words).
 */
describe('Laboura Field follow-up: a time-change request', () => {
  const base = {
    id: 't-1', code: 'FT-00001', status: 'pending', dueAt: new Date('2026-12-04T05:00:00.000Z'), assignedStaffId: 'fa-1',
    subjectType: 'job_seeker', subjectId: 'js-1', relatedType: 'interview', relatedId: 'iv-1', answer: null, completedAt: null,
  };
  const make = (task: Record<string, unknown>) => {
    const prisma = {
      followUpTask: { findUnique: jest.fn().mockResolvedValue(task) },
      business: { findUnique: jest.fn().mockResolvedValue(null) },
      jobSeeker: { findUnique: jest.fn().mockResolvedValue({ id: 'js-1', code: 'JS-00001', name: 'Sample Person', phone: '+910000001234' }) },
    };
    return new FieldWorkExtrasService(prisma as never, {} as never, {} as never, {} as never, {} as never, {} as never);
  };

  it('offers only "no_change_needed" and carries the request text', async () => {
    const view = await make({ ...base, kind: 'interview_time_change', notes: 'Any day after 2 PM' }).followUp({ sub: 'fa-1' } as never, 't-1');
    expect(view).toEqual(expect.objectContaining({ kind: 'interview_time_change', kindLabel: 'Change the interview time', answers: ['no_change_needed'], note: 'Any day after 2 PM', relatedId: 'iv-1' }));
  });

  it('a "both said Interested" task (Laboura app) offers its two answers and shows the vacancy code and trade', async () => {
    const view = await make({ ...base, kind: 'mutual_interest', relatedType: 'vacancy', relatedId: 'vac-1', notes: 'VC-00001, Cook' }).followUp({ sub: 'fa-1' } as never, 't-1');
    expect(view).toEqual(expect.objectContaining({ kindLabel: 'Both said Interested: call both and fix the interview', answers: ['interview_booked', 'not_going_ahead'], note: 'VC-00001, Cook' }));
  });

  it('other follow-ups keep their answers and never show a note', async () => {
    const view = await make({ ...base, kind: 'not_selected_day_30', notes: 'private' }).followUp({ sub: 'fa-1' } as never, 't-1');
    expect(view.answers).toEqual(['working_at_introduced_business', 'working_elsewhere', 'not_working']);
    expect(view.note).toBeNull();
  });
});
