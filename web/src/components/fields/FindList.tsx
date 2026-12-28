import { useState, type ReactNode } from 'react';
import { useT } from '../../i18n/I18nProvider';
import { FILTER_SEARCHABLE_FROM } from './TextField';

/** A search box over a list of ticks (owner, 28 Dec 2026): a long list narrows as you type; its drop-down scrolls. */
export function FindList<T>({ items, text, name, children }: { items: readonly T[]; text: (item: T) => string; name: string; children: (shown: readonly T[]) => ReactNode }) {
  const t = useT();
  const [find, setFind] = useState('');
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = items.filter((item) => words.every((w) => text(item).toLowerCase().includes(w)));
  return (
    <>
      {items.length > FILTER_SEARCHABLE_FROM && (
        <input type="search" className="lb-find" value={find} placeholder={t('form.select.search')} aria-label={t('form.select.searchIn', { name })} autoComplete="off" onChange={(e) => setFind(e.target.value)} />
      )}
      {children(shown)}
      {words.length > 0 && shown.length === 0 && <div className="lb-find__none">{t('form.select.noMatchFor', { text: find.trim() })}</div>}
    </>
  );
}
