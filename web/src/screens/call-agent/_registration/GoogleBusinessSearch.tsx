import { useEffect, useRef, useState } from 'react';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { useGooglePlaces } from '../../../lib/api/serverFeatures';
import { useDismiss } from '../../../lib/useDismiss';

/** POST /maps-link/places/autocomplete */
interface Suggestions {
  enabled: boolean;
  suggestions: { placeId: string; name: string; secondary: string }[];
  unavailable?: boolean;
}

/** POST /maps-link/places/details */
interface Chosen {
  placeId: string;
  latitude: number;
  longitude: number;
  address: { shopNumber: string | null; street: string | null; area: string | null; pincode: string | null; landmark?: string | null; displayName: string | null };
  mapsLink: string;
}

/** What a picked business gives the form. */
export interface GooglePick {
  name: string;
  latitude: number;
  longitude: number;
  mapsLink: string;
  address: { shopNumber: string; street: string; landmark: string; area: string; pincode: string };
}

export const SEARCH_DEBOUNCE_MS = 350;

/**
 * "Find the business on Google" at the top of the shop section (owner, 20 Dec 2026): type the shop name, pick it,
 * and the name, address, PIN code and map pin fill in. Shown only while the server has a Google key (`/health`
 * `googlePlaces`). It never blocks a registration: nothing found or any error shows a small note and the agent types.
 */
export function GoogleBusinessSearch({
  onPick,
  kind = 'business',
  labelKey,
  testId,
}: {
  onPick: (pick: GooglePick) => void;
  /** `area` (owner, 21 Dec 2026): the job seeker's area boxes ask Google for localities and neighbourhoods, not shops. */
  kind?: 'business' | 'area';
  /** Prefix of the label, placeholder and help texts (`google.area` / `google.pref`); the business form uses `google`. */
  labelKey?: 'google.area' | 'google.pref';
  testId?: string;
}) {
  const t = useT();
  const on = useGooglePlaces();
  const [text, setText] = useState('');
  const inputId = `google-${kind}-text-${labelKey ?? 'main'}`;
  const [list, setList] = useState<Suggestions['suggestions']>([]);
  const [state, setState] = useState<'idle' | 'searching' | 'none' | 'error' | 'filled'>('idle');
  // One search session: one token for the typing and the pick, a new one after a pick (Google bills a session once).
  const token = useRef<string>(crypto.randomUUID());
  const latest = useRef(0);

  useEffect(() => {
    if (!on) return;
    const typed = text.trim();
    if (typed.length < 3) return;
    const run = ++latest.current;
    const timer = setTimeout(() => {
      setState('searching');
      api
        .post<Suggestions>('/maps-link/places/autocomplete', { text: typed, sessionToken: token.current, ...(kind === 'area' ? { kind } : {}) })
        .then((r) => {
          if (run !== latest.current) return;
          setList(r.suggestions);
          setState(r.unavailable ? 'error' : r.suggestions.length === 0 ? 'none' : 'idle');
        })
        .catch(() => {
          if (run !== latest.current) return;
          setList([]);
          setState('error');
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, on, kind]);

  const box = useRef<HTMLDivElement>(null);
  useDismiss(on && list.length > 0 && text.trim().length >= 3, () => {
    setList([]);
    setState('idle');
  }, box);

  if (!on) return null;
  // Under 3 letters nothing is searched: no suggestions and no note (except the green "filled" one).
  const short = text.trim().length < 3;
  const shown = short ? [] : list;
  const note = short && state !== 'filled' ? 'idle' : state;

  const pick = (s: Suggestions['suggestions'][number]) => {
    latest.current += 1;
    setList([]);
    api
      .post<Chosen>('/maps-link/places/details', { placeId: s.placeId, sessionToken: token.current })
      .then((c) => {
        onPick({
          name: s.name,
          latitude: c.latitude,
          longitude: c.longitude,
          mapsLink: c.mapsLink,
          address: { shopNumber: c.address.shopNumber ?? '', street: c.address.street ?? '', landmark: c.address.landmark ?? '', area: c.address.area ?? '', pincode: c.address.pincode ?? '' },
        });
        token.current = crypto.randomUUID();
        setText('');
        setState('filled');
      })
      .catch(() => setState('error'));
  };

  return (
    <div ref={box} className="fld reg-full" data-testid={testId ?? 'google-business-search'}>
      <label className="reg-label" htmlFor={inputId}>
        {t(labelKey === 'google.pref' ? 'google.pref.label' : kind === 'area' ? 'google.area.label' : 'google.label')}
      </label>
      <input id={inputId} type="search" autoComplete="off" value={text} placeholder={t(kind === 'area' ? 'google.area.placeholder' : 'google.placeholder')} onChange={(e) => setText(e.target.value)} />
      <span className="sub">{t(labelKey === 'google.pref' ? 'google.pref.help' : kind === 'area' ? 'google.area.help' : 'google.help')}</span>
      {shown.length > 0 && (
        <ul className="reg-suggest" role="listbox" aria-label={t('google.suggestions')}>
          {shown.map((s) => (
            <li key={s.placeId} role="option" aria-selected={false}>
              <button type="button" onClick={() => pick(s)}>
                <strong>{s.name}</strong> <span className="sub">{s.secondary}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {note === 'searching' && <span className="sub">{t('google.searching')}</span>}
      {note === 'none' && <span className="sub">{t('google.none')}</span>}
      {note === 'error' && <span className="sub">{t('google.unavailable')}</span>}
      {note === 'filled' && (
        <span className="ok-note" role="status">
          {t('google.filled')}
        </span>
      )}
    </div>
  );
}
