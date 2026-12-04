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

describe('offer-reply row (4 Dec: the interview comes before the 48-hour deadline)', () => {
  it('asks for his reply before the interview; the deadline stays as it is', () => {
    const first = workItem({ kind: 'offer_reply', detail: { replyDueAt: '2026-11-13T05:35:00Z', slotStartsAt: '2026-11-11T12:30:00Z' } });
    const after = workItem({ kind: 'offer_reply', detail: { replyDueAt: '2026-11-13T05:35:00Z', slotStartsAt: '2026-11-14T05:00:00Z' } });
    expect(reasonTag(first, t, NOW).text).toBe('Offer reply before the interview 6 PM');
    expect(reasonTag(after, t, NOW).text).toBe('Offer reply by 13 Nov 11:05 AM');
  });
});
