import { describe, expect, it } from 'vitest';
import { detailsReplies } from './detailsReply';
import type { BotDetails } from './api';

const base: BotDetails = { lookingFor: 'staff', name: 'Sunil Kumar', workOrBusiness: 'Sattvik cafe', staffNeeded: '1 cook south indian', area: 'Hebbal', finished: true };

describe('the filled-in details message (22 Dec 2026)', () => {
  it('a business: its name, staff and area, then what we ask', () => {
    expect(detailsReplies(base)[0]).toMatchObject({
      title: 'Business details',
      text: "Hi Sunil Kumar, thank you for writing to us. Here's what I've noted:\nBusiness: Sattvik cafe\nStaff needed: 1 cook south indian\nArea: Hebbal\n\nTo find someone who really fits, may I know the salary you have in mind, whether a fresher is okay, and if you give food and stay?",
    });
  });

  it('a job seeker: only the answers he gave', () => {
    const [r] = detailsReplies({ ...base, lookingFor: 'job', name: null, workOrBusiness: 'Cook', staffNeeded: null, area: null, age: '28', stayArea: 'Hebbal', workArea: null, startWhen: 'soon' });
    expect(r?.title).toBe('Job seeker details');
    expect(r?.text).toBe("Hi, thank you for writing to us. Here's what I've noted:\nJob: Cook\nAge: 28\nStaying in: Hebbal\nCan start: Today or tomorrow\n\nTo look for a job that suits you, may I know your experience and the salary you expect?");
  });

  it('then all the details to confirm, with blanks for what the bot did not ask', () => {
    expect(detailsReplies(base)[1]).toMatchObject({
      title: 'Confirm details',
      text: "Thank you, Sunil Kumar. Did I get everything right?\nBusiness: Sattvik cafe\nStaff needed: 1 cook south indian\nArea: Hebbal\nSalary: ___\nFresher or experienced: ___\nFood and stay: ___\n\nIf anything is different, just tell me and I'll correct it.",
    });
  });

  it('nothing to fill in, unsure, or under age: no such message', () => {
    expect(detailsReplies(null)).toEqual([]);
    expect(detailsReplies({ ...base, lookingFor: 'unsure' })).toEqual([]);
    expect(detailsReplies({ ...base, workOrBusiness: null, staffNeeded: null, area: null })).toEqual([]);
    expect(detailsReplies({ ...base, lookingFor: 'job', ended: 'under_age' })).toEqual([]);
  });
});
