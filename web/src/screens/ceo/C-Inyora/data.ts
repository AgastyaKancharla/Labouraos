import { useQuery } from '@tanstack/react-query';
import { api } from '../../../lib/api/client';
import { addDaysToKey, istDateKey } from '../../../lib/format/date';
import { LIVE_REFRESH } from '../../../lib/liveRefresh';
import type { Period } from '../../../lib/period';
import { useNow } from '../../../lib/useNow';
import type { InyoraData, InyoraLine } from '../Main/InyoraTile';

/** What she was waiting to hear when the person stopped answering. The same names as the server's report. */
export type StoppedKey = 'first' | 'side' | 'name' | 'work' | 'experience' | 'area' | 'salary' | 'date_of_birth' | 'business_details' | 'charges';

/** GET /sales-bot/report: every field of the Home tile, and more. */
export interface InyoraReport extends InyoraData {
  messages: { in: number; out: number };
  stoppedAt: { key: StoppedKey; count: number }[];
  flow: { by: 'hour' | 'day'; points: { at: string; newPeople: number; messagesOut: number }[] };
  backlog: { canAnswer: number; tooOld: number; startedLastHour: number };
  spentTodayUsd: number;
  needsTeam: number;
}

export type InyoraPlace = 'paid' | 'free_done' | 'link_open' | 'talking' | 'quiet' | 'with_team' | 'said_no';
export const PLACES: readonly InyoraPlace[] = ['paid', 'free_done', 'link_open', 'talking', 'quiet', 'with_team', 'said_no'];

/** One row of GET /sales-bot/people. No phone number: the chat opens from the row. */
export interface InyoraPersonRow {
  conversationId: string;
  name: string | null;
  code: string | null;
  place: InyoraPlace;
  link: string | null;
  linkDone: boolean;
  lastAt: string | null;
  stoppedAt: StoppedKey | null;
  handoverReason: string | null;
  waitingForTeam: boolean;
  startedAt: string;
}

/** The server's own lines, "all", and two sums: a person's last link is of one kind, so the kinds never count anyone twice. */
export type PeopleLine = 'all' | InyoraLine | 'needs_team' | 'link_sent' | 'link_finished';
const SUMS: Partial<Record<PeopleLine, readonly InyoraLine[]>> = {
  link_sent: ['consent', 'payment', 'agreement'],
  link_finished: ['consent_done', 'payment_done', 'agreement_done'],
};
export const PEOPLE_LINES: readonly PeopleLine[] = [
  'all', 'needs_team', 'registered', 'link_sent', 'link_finished', 'consent', 'consent_done', 'consent_not_done', 'payment', 'payment_done', 'payment_not_done',
  'agreement', 'agreement_done', 'agreement_not_done', ...PLACES,
];

export type Warning = 'amount_differs' | 'payee_not_laboura' | 'no_utr' | 'utr_used_by_other' | 'old_date' | 'not_success';
export interface PaymentCard {
  id: string;
  person: { type: 'job_seeker' | 'business'; id: string; code: string; name: string };
  conversationId: string | null;
  messageId: string | null;
  amountPaise: number | null;
  expectedPaise: number | null;
  utr: string | null;
  utrLast4: string | null;
  payerName: string | null;
  payeeName: string | null;
  paidAtShown: string | null;
  sentAt: string;
  status: 'to_check' | 'received' | 'not_received' | 'needs_finance';
  inBank: boolean;
  warnings: Warning[];
}

const KEY = 'sales-bot';
/** Someone handed over yesterday still needs an answer today, so this list does not follow the days at the top. */
const TEAM_DAYS = 90;

export function useReport(period: Period) {
  return useQuery({
    queryKey: [KEY, 'report', period.from, period.to],
    queryFn: () => api.get<InyoraReport>('/sales-bot/report', { query: { from: period.from, to: period.to } }),
    ...LIVE_REFRESH,
  });
}

export function usePayments() {
  return useQuery({ queryKey: [KEY, 'payments'], queryFn: () => api.get<{ toCheck: PaymentCard[]; decided: PaymentCard[] }>('/sales-bot/payments'), ...LIVE_REFRESH });
}

export function usePeople(line: PeopleLine, period: Pick<Period, 'from' | 'to'>) {
  const today = istDateKey(useNow(60_000));
  const range = line === 'needs_team' ? { from: addDaysToKey(today, 1 - TEAM_DAYS), to: today } : { from: period.from, to: period.to };
  return useQuery({
    queryKey: [KEY, 'people', line, range.from, range.to],
    queryFn: async () => {
      const get = (one?: string) => api.get<{ count: number; people: InyoraPersonRow[] }>('/sales-bot/people', { query: { ...range, ...(one ? { line: one } : {}) } });
      const sum = SUMS[line];
      if (!sum) return get(line === 'all' ? undefined : line);
      const lists = await Promise.all(sum.map((one) => get(one)));
      return {
        count: lists.reduce((n, l) => n + l.count, 0),
        people: lists.flatMap((l) => l.people).sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
      };
    },
    ...LIVE_REFRESH,
  });
}

export const fmt = (n: number) => n.toLocaleString('en-IN');
export const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (all, key: string) => (key in values ? String(values[key]) : all));
