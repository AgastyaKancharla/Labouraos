import { describe, expect, it } from 'vitest';
import { en } from '../../../i18n/en';
import { NOW, workItem } from './fixtures';
import { reasonTag } from './format';

const t = ((key: string, v?: Record<string, unknown>) =>
  String((en as Record<string, string>)[key] ?? key).replace(/\{(\w+)\}/g, (_, k: string) => String(v?.[k] ?? ''))) as never;

describe('offer-reply row (1 Dec: a reply due on another day said only "by 9:54 PM")', () => {
  it('today: the time alone; another day: the day too', () => {
    const today = workItem({ kind: 'offer_reply', detail: { replyDueAt: '2026-11-11T12:30:00Z' } });
    const later = workItem({ kind: 'offer_reply', detail: { replyDueAt: '2026-11-13T16:24:00Z' } });
    expect(reasonTag(today, t, NOW).text).toBe('Offer reply by 6 PM');
    expect(reasonTag(later, t, NOW).text).toBe('Offer reply by 13 Nov 9:54 PM');
  });
});
