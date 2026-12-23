import { renderWording } from './customer-notification.wording';

describe('times in customer notification text (owner, 23 Dec 2026: 12-hour clock, AM/PM, India time)', () => {
  it('writes a date and time on the 12-hour clock with upper-case AM/PM', () => {
    const afternoon = renderWording('visit_booked', 'en', { agentFirstName: 'Ravi', when: new Date('2026-12-04T08:30:00Z') });
    expect(afternoon.body).toBe('Ravi from Laboura will visit you on 4 Dec, 2:00 PM.');
    const night = renderWording('visit_booked', 'en', { agentFirstName: 'Ravi', when: new Date('2026-12-04T18:35:00Z') });
    expect(night.body).toBe('Ravi from Laboura will visit you on 5 Dec, 12:05 AM.');
  });
});
