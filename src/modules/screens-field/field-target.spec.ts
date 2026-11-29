import { fieldTarget } from './field-work-extras.service';

describe('Where a Field bell notification opens (fieldTarget)', () => {
  it('29 Nov: the Team Lead\'s "reminds you: call JS-…" opens that job seeker', () => {
    expect(fieldTarget({ kind: 'agent_reminder', subjectType: 'team_lead_reminder', subjectId: 'js-uuid-1:2026-11-29:1795930000000' })).toEqual({ type: 'job_seeker', id: 'js-uuid-1' });
  });

  it('a reminder with only a note (no job seeker) opens nothing', () => {
    expect(fieldTarget({ kind: 'agent_reminder', subjectType: 'team_lead_reminder', subjectId: 'note:2026-11-29:1795930000000' })).toBeNull();
  });

  it('kinds it does not know still open nothing', () => {
    expect(fieldTarget({ kind: 'something_else', subjectType: 'x', subjectId: 'y' })).toBeNull();
  });
});
