import type { BotDetails } from './api';
import type { QuickReply } from './QuickReplies';

const START: Record<string, string> = { soon: 'Today or tomorrow', this_week: 'This week', later: 'Later' };

/**
 * Owner, 22 Dec 2026: "templates to send with all the details". The first two quick replies of a chat whose person answered the
 * details bot: (1) his own answers, filled in, and what we still need to know; (2) all the details to confirm, with blanks (___)
 * the agent types over with what the person answered. A pick only puts it in the composer (the agent
 * checks it and presses Send). An answer he did not give leaves its line out. Empty when the bot has nothing to fill in.
 */
export function detailsReplies(d: BotDetails | null | undefined): QuickReply[] {
  if (!d || d.ended === 'under_age' || (d.lookingFor !== 'staff' && d.lookingFor !== 'job')) return [];
  const staff = d.lookingFor === 'staff';
  const rows: Array<[string, string | null | undefined]> = staff
    ? [['Business', d.workOrBusiness], ['Staff needed', d.staffNeeded], ['Area', d.area]]
    : [
        ['Job', d.workOrBusiness],
        ['Age', d.age],
        ['Staying in', d.stayArea],
        ['Work area', d.workArea ?? d.area],
        ['Can start', d.startWhen ? START[d.startWhen] : d.startText],
      ];
  const lines = rows.filter(([, value]) => value?.trim()).map(([label, value]) => `${label}: ${value!.trim()}`);
  if (lines.length === 0) return [];
  const hi = d.name?.trim() ? `Hi ${d.name.trim()},` : 'Hi,';
  const text = [
    `${hi} ${staff ? 'we will help you find staff for your business.' : 'we will help you find a job.'}`,
    ...lines,
    staff
      ? 'Please tell us: the salary, fresher or experienced, and if you give food and stay.'
      : 'Please tell us: your experience and the salary you expect.',
  ].join('\n');
  const confirm = [
    `${hi} please check that these details are correct:`,
    ...lines,
    ...(staff ? ['Salary: ___', 'Fresher or experienced: ___', 'Food and stay: ___'] : ['Experience: ___', 'Expected salary: ___']),
    'Is this correct? Please reply Yes, or tell us what to change.',
  ].join('\n');
  const reply = (shortcut: string, title: string, words: string): QuickReply => ({ id: shortcut, shortcut, title, text: words, sortOrder: 0, active: true, updatedAt: '' });
  return [reply('details', staff ? 'Business details' : 'Job seeker details', text), reply('confirm', 'Confirm details', confirm)];
}

/** Blanks the agent has not filled in yet: the message is not ready to go. */
export const BLANK = '___';
