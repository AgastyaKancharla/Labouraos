import { joiningDateText, shiftStartText } from './joining-text';
import { renderWording } from '../customer-notification/customer-notification.wording';
import { WHATSAPP_TEMPLATES } from '../message/whatsapp-templates';

/** Owner decision 5 Dec 2026: the joining message at fee payment reads as a future date. */
describe('joining message text (owner decision 5 Dec 2026)', () => {
  const joining = new Date('2026-12-08T00:00:00.000Z'); // a stored joining date (the day, at UTC midnight)

  it('weekday, date and year in IST, plus the shift start when known', () => {
    expect(joiningDateText(joining)).toBe('Tue 8 Dec 2026');
    expect(joiningDateText(joining, '09:00')).toBe('Tue 8 Dec 2026, 9:00 AM');
    expect(joiningDateText(joining, '18:30')).toBe('Tue 8 Dec 2026, 6:30 PM');
    expect(joiningDateText(joining, 'Morning')).toBe('Tue 8 Dec 2026');
    // An instant late on the 7th in UTC is already the 8th in IST.
    expect(joiningDateText(new Date('2026-12-07T20:00:00.000Z'))).toBe('Tue 8 Dec 2026');
  });

  it('shift times', () => {
    expect(shiftStartText('00:15')).toBe('12:15 AM');
    expect(shiftStartText('12:00')).toBe('12:00 PM');
    expect(shiftStartText('7:05')).toBe('7:05 AM');
    expect(shiftStartText('25:00')).toBeNull();
    expect(shiftStartText(null)).toBeNull();
  });

  it('the approved WhatsApp/SMS template is about a future date and never says "joined"', () => {
    const t = WHATSAPP_TEMPLATES.joining_confirmed;
    expect(t.text).toMatch(/your joining at \{\{businessName\}\} is confirmed for \{\{joiningDate\}\}/);
    expect(t.text).not.toMatch(/\bjoined\b/i);
    const filled = t.text.replace('{{candidateName}}', 'Ravi').replace('{{businessName}}', 'Reddy Mess').replace('{{joiningDate}}', joiningDateText(joining, '09:00'));
    expect(filled).toBe('Hi Ravi, your joining at Reddy Mess is confirmed for Tue 8 Dec 2026, 9:00 AM. Please reach on time, and call Laboura if anything changes.');
  });

  it('the app notification carries the confirmed day and never says "joined"', () => {
    const w = renderWording('joining_confirmed', 'en', { joiningDay: 'Tue 8 Dec 2026, 9:00 AM' });
    expect(w.body).toBe('The joining is confirmed for Tue 8 Dec 2026, 9:00 AM. Laboura calls on the joining day to check.');
    expect(`${w.title} ${w.body}`).not.toMatch(/\bjoined\b/i);
    expect(() => renderWording('joining_confirmed', 'en', {})).toThrow(/joiningDay/);
  });
});
