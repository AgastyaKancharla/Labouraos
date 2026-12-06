import type { JourneyEntry } from '@/api/types';
import type { MessageKey } from '@/i18n';
import type { Accent } from '@/theme';
import type { IconName } from '@/components/Icon';

type T = (key: MessageKey, params?: Record<string, string | number>) => string;

/** The colour and icon of each kind of step (orange jobs, green good news, red a hit). */
export function journeyLook(e: JourneyEntry): { accent: Accent; icon: IconName } {
  if (e.hit) return { accent: 'orange', icon: 'clock' };
  switch (e.kind) {
    case 'shared':
      return { accent: 'cyan', icon: 'share' };
    case 'offer':
      return { accent: 'gold', icon: 'briefcase' };
    case 'interview_booked':
      return { accent: 'royal', icon: 'calendar' };
    case 'interview_done':
      return e.result === 'selected' ? { accent: 'good', icon: 'star' } : { accent: 'navy', icon: 'check' };
    case 'joined':
      return { accent: 'good', icon: 'star' };
    default:
      return { accent: 'navy', icon: 'info' };
  }
}

/**
 * One line for a step of his journey, in his language. Never a business name
 * before the interview is booked (no-bypass): a profile share and an offer
 * say the job and the area only.
 */
export function journeyTitle(e: JourneyEntry, t: T): string {
  const job = e.trade ?? t('jobs.aJob');
  const where = e.area ? t('jobs.inArea', { area: e.area }) : '';
  switch (e.kind) {
    case 'shared':
      return t('jobs.shared', { job, where });
    case 'offer':
      return t('jobs.offer', { job, where });
    case 'offer_declined':
      return t('jobs.offerDeclined', { job });
    case 'offer_no_reply':
      return t('jobs.offerNoReply', { job });
    case 'interview_booked':
      return t('jobs.booked', { business: e.businessName ?? job });
    case 'interview_done':
      return e.result === 'selected'
        ? t('jobs.selected', { business: e.businessName ?? job })
        : e.result === 'not_selected'
          ? t('jobs.notSelected', { business: e.businessName ?? job })
          : t('jobs.went', { business: e.businessName ?? job });
    case 'interview_missed':
      return t('jobs.missed', { business: e.businessName ?? job });
    case 'interview_cancelled':
      return t('jobs.cancelled', { business: e.businessName ?? job });
    case 'interview_rescheduled':
      return t('jobs.rescheduled', { business: e.businessName ?? job });
    case 'joined':
      return t('jobs.joined', { business: e.businessName ?? job });
  }
}
