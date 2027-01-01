import type { Match } from '@/api/meetings';
import type { PeopleCount } from '@/api/interest';
import { t2 } from '../i18n';
import { formatTimeIst } from '../i18n/format';
import type { V2Params, V2Route } from '../nav';
import { ic, type Tone } from '../ui';
import { whenIst } from './journeyParts';
import { fixedNext, stateOf } from './matchParts';

/**
 * The one thing a business does next (owner, 27 Dec 2026: he could not tell the pages apart). Home shows exactly one such
 * card, chosen from the top: what waits for an answer, then what stops the business, then the people to look at.
 */
export interface NextStep {
  key: string;
  title: string;
  line: string | null;
  button: string | null;
  to: V2Route;
  params?: V2Params;
  icon: string;
  tone: Tone;
}

export interface NextFacts {
  matches: readonly Match[];
  /** An interview Laboura's team fixed is over and waits for the business's answer. */
  resultDue: boolean;
  /** The work of each vacancy that is not live. */
  drafts: readonly string[];
  live: readonly { id: string; trade: string }[];
  counts: readonly PeopleCount[] | null;
  now: number;
}

const IST_MS = 5.5 * 60 * 60 * 1000;
const dayOf = (ms: number) => Math.floor((ms + IST_MS) / 86_400_000);
const firstName = (m: Match) => m.person?.name.split(' ')[0] || t2('A person');

export const RESULT_DUE = (): NextStep => ({ key: 'answer', title: t2('How did the interview go?'), line: t2('Tell us: Selected or Not selected.'), button: 'Give your answer', to: 'B5Hiring', icon: ic.cal, tone: 'orange' });

export function homeNext({ matches, resultDue, drafts, live, counts, now }: NextFacts): NextStep {
  const interviews = { to: 'B5Hiring' as const, icon: ic.cal };
  const find = (...states: string[]) => matches.find((m) => states.includes(stateOf(m)));
  const fixed = fixedNext([...matches]);
  const fixedAt = fixed?.meeting?.startsAt ? Date.parse(fixed.meeting.startsAt) : null;

  if (resultDue || find('answer_due')) return RESULT_DUE();
  if (fixed && fixedAt !== null && dayOf(fixedAt) === dayOf(now)) return { key: 'today', title: t2('Interview today, {time}', { time: formatTimeIst(fixed.meeting!.startsAt!) }), line: firstName(fixed), button: 'See the details', tone: 'green', ...interviews };
  const both = find('none');
  if (both) return { key: 'both', title: t2('{name} also said yes', { name: firstName(both) }), line: t2('Pick a time for the interview.'), button: 'Pick a time', tone: 'orange', ...interviews };
  const times = find('needs_times');
  if (times) return { key: 'times', title: t2('Pick new times for {name}', { name: firstName(times) }), line: t2('You do not pay again.'), button: 'Pick a time', tone: 'orange', ...interviews };
  if (find('waiting_payment')) return { key: 'pay', title: t2('Finish your payment'), line: t2('Then the person is told about the interview.'), button: 'See how to pay', tone: 'orange', to: 'B5Hiring', icon: ic.rupee };
  if (find('not_taken', 'declined', 'no_show', 'cancelled')) return { key: 'again', title: t2('The interview did not happen'), line: t2('You can pick a new time or another person.'), button: 'See the next step', tone: 'orange', ...interviews };
  if (drafts.length > 0) {
    return {
      key: 'draft', title: drafts.length === 1 && drafts[0] ? t2('Your {work} vacancy is not live yet', { work: t2(drafts[0]) }) : t2('Your vacancies are not live yet'),
      line: t2('No one can see it. Make it live to find people.'), button: 'Make it live', to: 'B8Setup', params: { open: '1' }, icon: ic.lock, tone: 'orange',
    };
  }
  if (live.length === 0) return { key: 'add', title: t2('Tell us who you need'), line: t2('Add a vacancy. Then you see the people who suit it.'), button: 'Add a vacancy', to: 'B8Setup', params: { add: '1' }, icon: ic.briefcase, tone: 'blue' };

  // The vacancy most people want, else the one most people suit.
  const ranked = [...(counts ?? [])].sort((a, b) => b.theyInterested - a.theyInterested || b.suit - a.suit);
  const top = ranked[0];
  const trade = live.find((v) => v.id === top?.vacancyId)?.trade ?? '';
  const people = { button: 'See people', to: 'B3People' as const, params: top ? { vacancyId: top.vacancyId } : undefined, icon: ic.users, tone: 'blue' as const };
  if (top && top.theyInterested > 0) return { key: 'want', title: t2(top.theyInterested === 1 ? '1 person wants your {work} job' : '{n} people want your {work} job', { n: top.theyInterested, work: t2(trade) }), line: t2('Look at them and tap Interested. It is free.'), ...people };
  if (top && top.suit > 0) return { key: 'suit', title: t2(top.suit === 1 ? '1 person suits your {work} vacancy' : '{n} people suit your {work} vacancy', { n: top.suit, work: t2(trade) }), line: t2('Look at them and tap Interested. It is free.'), ...people };
  if (fixed) return { key: 'fixed', title: t2('Your interview is fixed'), line: [whenIst(fixed.meeting!.startsAt!), firstName(fixed)].join(' · '), button: 'See the details', tone: 'green', ...interviews };
  // Nobody counted them (an older server, or the count did not come): the way to the people, without a number.
  if (counts === null) return { key: 'people', title: t2('See the people who suit you'), line: t2('Look at them and tap Interested. It is free.'), ...people };
  return { key: 'looking', title: t2('We are looking for people for you'), line: t2('New people show under People.'), button: null, to: 'B3People', icon: ic.search, tone: 'blue' };
}
