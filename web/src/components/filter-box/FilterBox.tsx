import { useEffect, useRef, useState } from 'react';
import { FindList } from '../fields/FindList';
import { SearchSelect } from '../fields/SearchSelect';
import { suggest, toggled, type FilterGroup } from './suggest';
import './filter-box.css';

/**
 * One clean filter for the big lists (owner, 29 Dec 2026): one search box that finds a person or business AND the filter
 * choices (trade, salary, area, language…), one Filters button that opens every filter in one place, and a small chip
 * with × for each choice that is on.
 */
export function FilterBox({
  groups,
  search,
  onSearch,
  searchLabel,
  placeholder,
  sort,
  onClear,
}: {
  groups: FilterGroup[];
  search: string;
  onSearch: (text: string) => void;
  searchLabel: string;
  placeholder: string;
  sort?: { value: string; onChange: (v: string) => void; options: ReadonlyArray<readonly [string, string]> };
  onClear: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [typing, setTyping] = useState(false);
  const [current, setCurrent] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!typing) return;
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setTyping(false);
    };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [typing]);

  const found = typing ? suggest(groups, search) : [];
  const chips = groups
    .filter((g) => !g.required)
    .flatMap((g) => g.value.map((v) => ({ group: g, value: v, label: g.options.find((o) => o.value === v)?.label ?? v })));
  const group = groups.find((g) => g.key === current) ?? groups[0];

  const pick = (g: FilterGroup, value: string) => {
    if (!g.value.includes(value)) g.onChange(toggled(g, value));
    // The words were for the filter, not for a name.
    onSearch('');
    setTyping(false);
    input.current?.focus();
  };

  return (
    <div className="fb" role="group" aria-label="Filters">
      <div className="fb-row">
        <div className="fb-search" ref={box} onKeyDown={(e) => {
          if (e.key !== 'Escape' || found.length === 0) return;
          e.preventDefault();
          setTyping(false);
        }}>
          <input
            ref={input}
            type="search"
            aria-label={searchLabel}
            placeholder={placeholder}
            maxLength={80}
            autoComplete="off"
            value={search}
            onFocus={() => setTyping(true)}
            onChange={(e) => {
              onSearch(e.target.value);
              setTyping(true);
            }}
          />
          {found.length > 0 && (
            <ul className="fb-found" aria-label="Matching filters">
              {found.map(({ group: g, option: o }) => (
                <li key={`${g.key}:${o.value}`}>
                  <button type="button" onClick={() => pick(g, o.value)}>
                    <span className="fb-kind">{g.label}</span>
                    <b>{o.label}</b>
                    {o.count !== undefined && <span className="fb-n">{o.count}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {groups.length > 0 && (
          <button type="button" className={`fb-open${open ? ' on' : ''}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d="M2 4h12M4.5 8h7M7 12h2" />
            </svg>
            Filters
            {chips.length > 0 && <span className="fb-badge">{chips.length}</span>}
          </button>
        )}
        {sort && (
          <label className="fb-sort">
            <span>Sort</span>
            <SearchSelect value={sort.value} onChange={(e) => sort.onChange(e.target.value)}>
              {sort.options.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </SearchSelect>
          </label>
        )}
      </div>

      {(chips.length > 0 || search) && (
        <div className="fb-chips">
          {chips.map((c) => (
            <button key={`${c.group.key}:${c.value}`} type="button" className="fb-chip" aria-label={`Remove ${c.group.label}: ${c.label}`} onClick={() => c.group.onChange(c.group.value.filter((v) => v !== c.value))}>
              <span>{c.group.label}</span> {c.label} <i aria-hidden="true">×</i>
            </button>
          ))}
          <button type="button" className="fb-clear" onClick={onClear}>
            Clear all
          </button>
        </div>
      )}

      {open && group && (
        <div className="fb-panel">
          <ul className="fb-names" aria-label="Filter by">
            {groups.map((g) => (
              <li key={g.key}>
                <button type="button" aria-current={g.key === group.key ? 'true' : undefined} onClick={() => setCurrent(g.key)}>
                  {g.label}
                  {!g.required && g.value.length > 0 && <span className="fb-badge">{g.value.length}</span>}
                </button>
              </li>
            ))}
          </ul>
          <div className="fb-options" role="group" aria-label={group.label}>
            <FindList key={group.key} items={group.options} text={(o) => o.label} name={group.label}>
              {(shown) =>
                shown.map((o, i) => (
                  <div key={o.value}>
                    {o.group && o.group !== shown[i - 1]?.group && <div className="fb-head">{o.group}</div>}
                    <label>
                      <input type="checkbox" checked={group.value.includes(o.value)} onChange={() => group.onChange(toggled(group, o.value))} />
                      <span>{o.label}</span>
                      {o.count !== undefined && <span className="fb-n">{o.count}</span>}
                    </label>
                  </div>
                ))
              }
            </FindList>
            {group.options.length === 0 && <p className="fb-none">Nothing to choose yet</p>}
          </div>
        </div>
      )}
    </div>
  );
}
