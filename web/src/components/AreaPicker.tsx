import { useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import './area-picker.css';
import { FILTER_SEARCHABLE_FROM } from './fields/TextField';
import { api } from '../lib/api/client';

/**
 * Owner, 21 Dec 2026: "filter with areas what we have registered". One picker for every job seeker and business list:
 * it shows the area names that exist in the data with how many each has ("JP Nagar (42)"), and you can tick one or
 * several. The server (src/modules/area/area-filter.ts) matches a job seeker by his home area OR a preferred work
 * area, and a business by the shop's own area; the counts are for the people the signed-in role may see.
 */
export interface AreaCount {
  name: string;
  count: number;
}

/** The area choices (with counts) from an `.../areas` endpoint; `path` is e.g. `/ceo/job-seekers/areas`. */
export function useAreaFacets(path: string, params: Record<string, string | undefined> = {}, enabled = true) {
  return useQuery({
    enabled,
    queryKey: ['area-facets', path, params],
    queryFn: () => api.get<{ areas: AreaCount[] }>(path, { query: params }),
    staleTime: 30_000,
  });
}

/** The value that goes in `?areas=`: the ticked names, comma separated; '' when none. */
export function areasParam(value: readonly string[]): string {
  return value.join(',');
}

export interface AreaPickerLabels {
  label: string;
  all: string;
  find: string;
  clear: string;
  none: string;
  more: (n: number) => string;
}

export const AREA_LABELS: AreaPickerLabels = {
  label: 'Area',
  all: 'All areas',
  find: 'Find an area',
  clear: 'Clear',
  none: 'No areas yet',
  more: (n) => `+${n} more`,
};

export function AreaPicker({
  areas,
  value,
  onChange,
  labels = AREA_LABELS,
  className = 'field',
}: {
  areas: readonly AreaCount[] | undefined;
  value: readonly string[];
  onChange: (next: string[]) => void;
  labels?: AreaPickerLabels;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [find, setFind] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  // A ticked area that has no one left in this view stays on the list, so it can be unticked.
  const known = new Map((areas ?? []).map((a) => [a.name.toLowerCase(), a]));
  const rows: AreaCount[] = [...(areas ?? []), ...value.filter((v) => !known.has(v.toLowerCase())).map((name) => ({ name, count: 0 }))];
  const shown = rows.filter((a) => a.name.toLowerCase().includes(find.trim().toLowerCase()));
  const ticked = (name: string) => value.some((v) => v.toLowerCase() === name.toLowerCase());
  const toggle = (name: string) => onChange(ticked(name) ? value.filter((v) => v.toLowerCase() !== name.toLowerCase()) : [...value, name]);
  const summary = value.length === 0 ? labels.all : value.length === 1 ? value[0] : `${value[0]} ${labels.more(value.length - 1)}`;

  return (
    <div className={`${className} area-picker`} ref={root}>
      <span id={`${id}-label`}>{labels.label}</span>
      <button type="button" className="area-picker-button" aria-haspopup="true" aria-expanded={open} aria-labelledby={`${id}-label ${id}-value`} onClick={() => setOpen((o) => !o)}>
        <span id={`${id}-value`}>{summary}</span>
        <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="area-picker-panel" role="group" aria-label={labels.label}>
          {rows.length > FILTER_SEARCHABLE_FROM && <input type="search" value={find} placeholder={labels.find} aria-label={labels.find} onChange={(e) => setFind(e.target.value)} />}
          <ul>
            {shown.map((a) => (
              <li key={a.name}>
                <label>
                  <input type="checkbox" checked={ticked(a.name)} onChange={() => toggle(a.name)} />
                  <span>{a.name}</span>
                  <b>({a.count})</b>
                </label>
              </li>
            ))}
            {rows.length === 0 && <li className="area-picker-empty">{labels.none}</li>}
          </ul>
          {value.length > 0 && (
            <button type="button" className="area-picker-clear" onClick={() => onChange([])}>
              {labels.clear}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
