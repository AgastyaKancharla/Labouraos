/**
 * What B11 and B12 hold: a new vacancy (the saved draft of the app) or the changes to one that is there (`?vacancy=`), kept
 * only in memory so that an unfinished new one is never written over.
 */
import { useSyncExternalStore } from 'react';
import type { VacancyView } from '@/api/v3b';
import { shared } from '../../data/core';
import { EMPTY } from '../../state/drafts';
import { useSignUpDraft, type VacancyDraft } from '../../state';

/** `off`: days off in a week (1, 2 or 0); null = not said. `start`: 'now' or a day "YYYY-MM-DD". */
export interface More {
  off: number | null;
  start: string;
}
const more = shared<More>({ off: null, start: '' });
const edit = shared<{ id: string; draft: VacancyDraft }>({ id: '', draft: EMPTY.vacancy });

export const draftOf = (v: VacancyView): VacancyDraft => ({
  ...EMPTY.vacancy,
  work: v.trade,
  people: v.openings,
  payMin: v.salaryMinPaise ? Math.round(v.salaryMinPaise / 100) : null,
  payMax: v.salaryMaxPaise ? Math.round(v.salaryMaxPaise / 100) : null,
  years: v.experienceYears ?? 0,
  from: v.shiftStart ?? '',
  to: v.shiftEnd ?? '',
  gives: v.extras ?? [],
  note: v.description ?? '',
});

/** Once for each vacancy opened for changes. */
export function startEdit(v: VacancyView): void {
  if (edit.get().id !== v.id) {
    edit.set({ id: v.id, draft: draftOf(v) });
    more.set({ off: null, start: v.startDate?.slice(0, 10) ?? '' });
  }
}
export function endForm(): void {
  edit.reset();
  more.reset();
}

export function useVacancyDraft(editId: string) {
  const own = useSignUpDraft('vacancy');
  const changed = useSyncExternalStore(edit.subscribe, edit.get, edit.get);
  const extra = useSyncExternalStore(more.subscribe, more.get, more.get);
  const editing = editId !== '';
  return {
    draft: editing ? changed.draft : own.draft,
    patch: editing ? (change: Partial<VacancyDraft>) => edit.set({ draft: { ...edit.get().draft, ...change } }) : own.patch,
    ready: editing ? changed.id === editId : own.ready,
    more: extra,
    setMore: (change: Partial<More>) => more.set(change),
  };
}
