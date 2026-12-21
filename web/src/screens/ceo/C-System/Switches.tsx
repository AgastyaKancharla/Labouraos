import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { StatusPill } from '../../../components/Badge';
import { TextField } from '../../../components/fields';
import { switchesEn as w } from '../../../i18n/switches';
import { api } from '../../../lib/api/client';
import { formatDateTimeIST } from '../../../lib/format/date';
import { ActionButton } from '../_kit/actions';

/** One switch as the server lists it (GET /runtime-switches). */
export interface SwitchRow {
  key: string;
  label: string;
  description: string;
  allowed: string[];
  allowsCodes: boolean;
  default: string;
  value: string;
  forcedOff: boolean;
  changedAt: string | null;
  changedBy: string | null;
}

const WORDS: Record<string, string> = { on: w.on, off: w.off, shadow: w.shadow };
const word = (value: string) => WORDS[value] ?? value;

/** Runtime switches (owner, 21 Dec 2026): plain words per switch, one toggle each, a reason box, the last change. CEO only. */
export function SwitchesCard() {
  const list = useQuery({
    queryKey: ['runtime-switches', 'list'],
    queryFn: () => api.get<{ switches: SwitchRow[] }>('/runtime-switches'),
    refetchInterval: 30_000,
  });
  if (list.error) {
    return (
      <Card title={w.title}>
        <ErrorState error={list.error} onRetry={() => void list.refetch()} compact />
      </Card>
    );
  }
  return (
    <Card title={w.title}>
      <div className="ceo-note">{w.subtitle}</div>
      <div data-testid="switches">
        {(list.data?.switches ?? []).map((row) => (
          <SwitchLine key={row.key} row={row} />
        ))}
      </div>
    </Card>
  );
}

function SwitchLine({ row }: { row: SwitchRow }) {
  const [codes, setCodes] = useState('');
  const set = (value: string) => async ({ reason }: { reason: string }) => {
    await api.put(`/runtime-switches/${row.key}`, { value, reason });
  };
  const reason = { label: w.reasonLabel, required: true, validate: (t: string) => (t.trim().length < 3 ? w.reasonHint : null) };
  const isCodes = row.value !== 'off' && row.value !== 'on' && row.value !== 'shadow';
  const onValue = row.allowed.includes('shadow') ? 'shadow' : 'on';
  const current = isCodes ? row.value.split(',').join(', ') : word(row.value);
  const tone = row.value === 'off' ? 'muted' : 'good';
  return (
    <div className="kv" data-testid={`switch-${row.key}`} style={{ alignItems: 'start', padding: '8px 0' }}>
      <span>
        <strong>{row.label}</strong>
        <div className="ceo-sub">{row.description}</div>
        <div className="ceo-sub">
          {row.changedAt
            ? row.changedBy
              ? w.changedBy.replace('{who}', row.changedBy).replace('{when}', formatDateTimeIST(row.changedAt))
              : w.changedAt.replace('{when}', formatDateTimeIST(row.changedAt))
            : w.neverChanged}
          {' · '}
          {w.default.replace('{value}', word(row.default))}
        </div>
      </span>
      <span>
        <StatusPill tone={tone}>{current}</StatusPill>
        {row.forcedOff && <div className="ceo-sub">{w.forcedOff}</div>}
        <div>
          {row.value === 'off' || isCodes ? (
            <ActionButton
              label={w.turnOn}
              variant="primary"
              title={`${w.turnOn}: ${row.label}`}
              reason={reason}
              run={set(onValue)}
              success={w.saved}
            />
          ) : null}
          {row.value !== 'off' && (
            <ActionButton label={w.turnOff} title={`${w.turnOff}: ${row.label}`} reason={reason} run={set('off')} success={w.saved} />
          )}
        </div>
        {row.allowsCodes && (
          <div>
            <TextField label={w.codesLabel} value={codes} onChange={setCodes} />
            <ActionButton
              label={w.codesButton}
              title={`${w.codesButton}: ${row.label}`}
              reason={reason}
              disabled={!codes.trim()}
              run={({ reason: why }) => api.put(`/runtime-switches/${row.key}`, { value: codes.replace(/\s+/g, ''), reason: why })}
              success={w.saved}
            />
          </div>
        )}
      </span>
    </div>
  );
}
