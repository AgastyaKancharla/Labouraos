import type { AttendanceDayRow, MyRequest } from '../../../attendance/api';
import { dateRange, dayLabel, hhmm, span } from '../../../attendance/format';
import type { Translate } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { formatLateMinutes } from '../../../lib/format/late';

/** Tag colour classes of the CA14 designs (.tg green, .ta amber, .tc cyan, .tr crit, .tb blue, .tn grey, .tt tomato). */
export type TagTone = 'tg' | 'ta' | 'tc' | 'tr' | 'tb' | 'tn' | 'tt';

export interface Chip {
  key: MessageKey;
  vars?: Record<string, string | number>;
  tone: TagTone;
}

/** "Counts as" for one day: the day type, plus late / short / make-up where they apply. */
export function dayChips(day: AttendanceDayRow): Chip[] {
  const extras: Chip[] = [];
  // A weekly day off or holiday worked is never late (a row saved before that rule still carries minutes).
  if (day.lateMinutes > 0 && day.dayType !== 'leave' && day.dayType !== 'absent' && day.dayType !== 'off') extras.push({ key: 'att.day.late', vars: { late: formatLateMinutes(day.lateMinutes) }, tone: 'ta' });
  if (day.shortfallSeconds > 0 && day.dayType !== 'open') extras.push({ key: 'att.day.short', vars: { time: span(day.shortfallSeconds) }, tone: 'ta' });
  if (day.makeUpSeconds > 0) extras.push({ key: 'att.day.makeUp', vars: { time: span(day.makeUpSeconds) }, tone: 'tg' });
  if (day.change) extras.push({ key: 'att.day.changed', tone: 'tn' });
  switch (day.dayType) {
    case 'open':
      return [{ key: 'att.day.today', tone: 'tb' }, ...extras.filter((c) => c.key === 'att.day.late')];
    case 'full': {
      // As in the design: a late or short full day reads "Late · 40m short"; a clean one "Full day · +40m make-up".
      const warned = extras.filter((c) => c.tone === 'ta');
      return warned.length ? [...warned, ...extras.filter((c) => c.tone !== 'ta')] : [{ key: 'att.day.full', tone: 'tg' }, ...extras];
    }
    case 'half':
      return [{ key: 'att.day.half', tone: 'tr' }, ...extras];
    case 'absent':
      return [{ key: 'att.day.absent', tone: 'tt' }];
    case 'leave':
      if (day.leaveUnpaid) return [{ key: 'att.day.unpaid', tone: 'tn' }];
      return [{ key: day.leaveKind === 'emergency' ? 'att.day.emergency' : day.leaveKind === 'menstrual' ? 'att.day.menstrual' : day.leaveKind === 'paid_other' ? 'att.day.paid_other' : 'att.day.casual', tone: 'tc' }];
    case 'off':
      return [{ key: 'att.day.off', tone: 'tn' }, ...extras];
    default:
      return [{ key: 'att.day.open', tone: 'tn' }, ...extras];
  }
}

/** Where a request is, or who decided it ("Waiting for your Team Lead", "Approved by Ravi"). */
export function requestChip(r: MyRequest): Chip {
  if (r.status === 'pending') {
    if (r.where === 'with_manager') return { key: 'att.req.withManager', tone: 'ta' };
    if (r.where === 'with_ceo') return { key: 'att.req.withCeo', tone: 'ta' };
    return { key: 'att.req.withTeamLead', tone: 'ta' };
  }
  const by = r.decided?.by?.name?.split(/\s+/)[0] ?? '';
  if (r.status === 'approved') {
    if (r.kind === 'leave' && r.approvedDays && r.days && r.approvedDays < r.days) return { key: 'att.req.approvedPart', vars: { approved: r.approvedDays, days: r.days }, tone: 'tg' };
    return by ? { key: 'att.req.approvedBy', vars: { name: by }, tone: 'tg' } : { key: 'att.req.approved', tone: 'tg' };
  }
  // 3 Dec test round: the leave's day was cancelled because the person came to work.
  if (r.status === 'cancelled') return { key: 'att.req.cancelled', tone: 'tn' };
  return by ? { key: 'att.req.rejectedBy', vars: { name: by }, tone: 'tt' } : { key: 'att.req.rejected', tone: 'tt' };
}

/** "Emergency leave · Fri 13 Nov", "Correction · Fri 6 Nov, 9:30–9:52". */
export function requestTitle(t: Translate, r: MyRequest): string {
  if (r.kind === 'correction') {
    return t('att.req.correction', { date: r.date ? dayLabel(r.date) : '', from: r.startAt ? hhmm(r.startAt) : '', to: r.endAt ? hhmm(r.endAt) : '' });
  }
  const dates = r.fromDate ? dateRange(r.fromDate, r.toDate) : '';
  const key = r.leaveKind === 'emergency' ? 'att.req.emergency' : r.leaveKind === 'menstrual' ? 'att.req.menstrual' : r.leaveKind === 'paid_other' ? 'att.req.paid_other' : 'att.req.casual';
  return t(key, { dates });
}

/**
 * Days the person was expected to work so far: worked, half, absent or today
 * (not leave or days off). A day with a half day of leave is half a day
 * (owner decision 12 Nov), also when it was not logged in.
 */
export function expectedDays(days: AttendanceDayRow[], todayKey?: string): number {
  return days.reduce((sum, d) => {
    // A half day of leave not reached yet (and not logged in) is not expected yet.
    if (d.leaveHalf && d.leaveKind) return sum + (d.loginAt || !todayKey || d.date < todayKey ? 0.5 : 0);
    return sum + (d.dayType === 'full' || d.dayType === 'half' || d.dayType === 'absent' || d.dayType === 'open' ? 1 : 0);
  }, 0);
}
