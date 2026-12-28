import { useState } from 'react';
import { useToast } from '../../../components/Toast';
import { useContactSummary } from '../../../components/SamePersonStrip';
import { useT } from '../../../i18n/I18nProvider';
import { formatDayMonthIST } from '../../../lib/format/date';
import { useSearch, type SearchRow } from '../../../lib/search/searchApi';
import { callerKey } from './group';
import { kindOf, type RecentCall, type SubjectType } from './log';

const KEYS: ReadonlyArray<[string, string]> = [
  ['1', ''], ['2', 'ABC'], ['3', 'DEF'], ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'],
  ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ'], ['*', ''], ['0', '+'], ['#', ''],
];

/** Digits are a number to dial; anything with a letter is a name or a JS- / BZ- / RF- code to look up. */
const isText = (v: string) => /[a-z]/i.test(v);
const clean = (v: string) => (isText(v) ? v.slice(0, 60) : v.replace(/[^\d]/g, '').slice(0, 13));

export function Dialler({
  recent,
  busy,
  onDial,
  onCallPerson,
}: {
  recent: RecentCall[];
  busy: boolean;
  onDial: (digits: string) => void;
  onCallPerson: (type: SubjectType, id: string) => void;
}) {
  const t = useT();
  const toast = useToast();
  const [entry, setEntry] = useState('');
  const search = useSearch(entry, null);
  const matches = (search.data?.results ?? []).filter((r) => r.type === 'job_seeker' || r.type === 'business' || r.type === 'referral').slice(0, 3);
  const full = !isText(entry) && entry.length >= 10;

  const press = (k: string) => setEntry((d) => clean(d + k));
  const go = () => {
    if (!isText(entry)) return onDial(entry);
    if (matches.length === 1) return onCallPerson(matches[0]!.type as SubjectType, matches[0]!.id);
    toast.error(t('call.dial.pick'));
  };

  const chips: { key: string; label: string; fill: string }[] = [];
  for (const r of recent) {
    if (chips.length >= 6) break;
    if (kindOf(r) !== 'dialled') continue;
    const key = callerKey(r);
    const digits = (r.phone ?? '').replace(/\D/g, '').slice(-10);
    const fill = r.personCode ?? (digits.length === 10 ? digits : '');
    const label = r.name ?? r.phone;
    if (fill && label && !chips.some((c) => c.key === key)) chips.push({ key, label, fill });
  }

  return (
    <section className="card ct-dial" aria-label={t('call.dial.title')}>
      <div className="ct-display">
        <input
          className="ct-number"
          value={entry}
          placeholder={t('call.dial.placeholder')}
          aria-label={t('call.dial.placeholder')}
          onChange={(e) => setEntry(clean(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') go();
          }}
        />
        {matches.map((m) => (
          <Match key={`${m.type}:${m.id}`} row={m} phone={full && matches.length === 1 ? entry.slice(-10) : null} onCall={onCallPerson} />
        ))}
      </div>
      <div className="ct-keys">
        {KEYS.map(([k, letters]) => (
          <button key={k} type="button" className="ct-key" onClick={() => press(k)} aria-label={`dial ${k}`}>
            <b>{k}</b>
            <span aria-hidden>{letters}</span>
          </button>
        ))}
      </div>
      <div className="ct-actions">
        <button type="button" className="btn bs ct-back" onClick={() => setEntry((d) => d.slice(0, -1))} aria-label={t('call.dial.back')}>
          ⌫
        </button>
        <button type="button" className="btn bg ct-call" onClick={go} disabled={busy}>
          {t('call.dial.call')}
        </button>
      </div>
      <p className="ct-help">{t('call.dial.help')}</p>
      {chips.length > 0 && (
        <div className="ct-recent" role="group" aria-label={t('call.dial.recent')}>
          <b>{t('call.dial.recent')}</b>
          <div className="ct-chips">
            {chips.map((c) => (
              <button key={c.key} type="button" className="ct-chip" onClick={() => setEntry(c.fill)}>
                {c.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function Match({ row, phone, onCall }: { row: SearchRow; phone: string | null; onCall: (type: SubjectType, id: string) => void }) {
  const t = useT();
  const summary = useContactSummary({ phone: phone ?? '' }, Boolean(phone));
  const calls = summary.data?.calls;
  const lastTalk = calls?.latestAt && calls.latestAnswered ? t('call.line.lastTalk', { date: formatDayMonthIST(calls.latestAt) }) : null;
  const where = [lastTalk, row.status?.replace(/_/g, ' '), row.locality].filter(Boolean).join(' · ');
  return (
    <div className="ct-match" data-testid="dial-match">
      <span>
        <b>{row.name}</b> · {row.code} · {t(`call.kind.${row.type as SubjectType}`)}
        {where && <span className="ct-sub">{where}</span>}
      </span>
      <button type="button" className="btn bs lb-btn" aria-label={t('call.match.call', { name: row.name })} onClick={() => onCall(row.type as SubjectType, row.id)}>
        {t('call.people.call')}
      </button>
    </div>
  );
}
