import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useT } from '../../../i18n/I18nProvider';
import { formatTimeIST } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { dayLabel } from './helpers';
import { highlightParts, SEARCH_DEBOUNCE_MS, SEARCH_MIN_LENGTH, useChatSearch, useDebounced } from './replySearch';
import './replySearch.css';

/**
 * Search inside one chat (owner, 18 Dec 2026): the box under the chat header. Typing (after 300 ms,
 * 2 letters or more) lists this chat's matching messages, newest first, with the time and the words
 * highlighted. Up and down move, Enter or a click opens the message in the thread, Esc closes.
 */
export function ChatSearch({ conversationId, onPick, onClose }: { conversationId: string; onPick: (messageId: string) => void; onClose: () => void }) {
  const t = useT();
  const now = useNow(60_000);
  const listId = useId();
  const boxRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const term = useDebounced(text.trim().replace(/\s+/g, ' '), SEARCH_DEBOUNCE_MS);
  const search = useChatSearch(conversationId, term);
  const tooShort = Array.from(term).length < SEARCH_MIN_LENGTH;
  const rows = !tooShort ? search.data?.rows ?? [] : [];
  const labels = { today: t('wa.today'), yesterday: t('wa.yesterday') };

  useEffect(() => {
    boxRef.current?.focus();
  }, []);
  // A new answer starts at its first (newest) result.
  useEffect(() => setActive(0), [search.data]);

  const pick = (index: number) => {
    const row = rows[index];
    if (row) onPick(row.id);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown' && rows.length) {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, rows.length - 1));
    } else if (e.key === 'ArrowUp' && rows.length) {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      pick(active);
    }
  };

  const optionId = (i: number) => `${listId}-o${i}`;
  let status: string | null = null;
  if (text.trim() && Array.from(text.trim()).length < SEARCH_MIN_LENGTH) status = t('wa.search.min');
  else if (!tooShort && search.isFetching && !search.data) status = t('wa.search.searching');
  else if (!tooShort && search.data && rows.length === 0) status = t('wa.search.none');

  return (
    <section className="wa-chat-search" aria-label={t('wa.search.label')}>
      <div className="wa-chat-search-bar">
        <input
          ref={boxRef}
          type="search"
          className="wa-search"
          aria-label={t('wa.search.label')}
          placeholder={t('wa.search.placeholder')}
          value={text}
          maxLength={100}
          aria-controls={listId}
          aria-activedescendant={rows.length ? optionId(active) : undefined}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <button type="button" className="wa-icon-btn" aria-label={t('wa.search.close')} onClick={onClose}>✕</button>
      </div>
      {status && <p className="sub wa-chat-search-status" role="status">{status}</p>}
      {search.error && !tooShort ? <p className="sub wa-failed" role="alert">{t('error.server')}</p> : null}
      {rows.length > 0 && (
        <>
          <p className="sub wa-chat-search-status" role="status">{t('wa.search.count', { n: rows.length })}{search.data?.more ? ` · ${t('wa.search.more')}` : ''}</p>
          <ul className="wa-chat-search-results" id={listId} role="listbox" aria-label={t('wa.search.results')}>
            {rows.map((r, i) => (
              <li
                key={r.id}
                id={optionId(i)}
                role="option"
                aria-selected={i === active}
                className={`wa-chat-search-row${i === active ? ' on' : ''}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(i)}
              >
                <span className="wa-time">{dayLabel(r.at, now, labels)} {formatTimeIST(r.at)}</span>
                <span className="wa-chat-search-snippet">
                  {r.direction === 'out' ? <span className="wa-chat-search-you">{t('wa.quote.you')}: </span> : null}
                  {highlightParts(r.snippet, term).map((p, k) => (p.match ? <mark key={k}>{p.text}</mark> : <span key={k}>{p.text}</span>))}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
