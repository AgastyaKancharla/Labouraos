import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { agentsWords as w } from '../../../../i18n/homeTeam';
import { api } from '../../../../lib/api/client';
import { formatDateTimeIST } from '../../../../lib/format/date';
import { LIVE_REFRESH } from '../../../../lib/liveRefresh';
import type { Period } from '../../../../lib/period';
import { count, sumLine } from './format';
import { CheckLine, HomeSection, periodDaysLabel, ScrollBox } from './HomeShell';
import { SwitchedOff } from './SwitchedOff';
import { Loaded } from './Loaded';
import type { HomeSectionProps } from './types';
import { HOME_QUERY_KEY, useHomeQuery } from './useHomeQuery';
import './team.css';

interface Numbers {
  missed: { given: number; called: number; pickedUp: number; notPickedUp: number; notCalledYet: number; connectPercent: number | null };
  live: { rang: number | null; picked: number; missed: number | null };
  registered: { jobSeekers: number; businesses: number };
  paymentsTaken: { jobSeekers: number; businesses: number };
  chats: { given: number; replied: number; replyMedianMinutes: number | null; needReply: number };
}
export interface AgentsAnswer {
  loggedIn: number;
  worked: number;
  liveRingsSince?: string | null;
  rows: (Numbers & { staffId: string; code: string; name: string; loggedIn: boolean; worked: boolean })[];
  total: Numbers;
  /** Switched-off logins with work in these days: no row, counted in the Total. */
  switchedOff?: string[];
}
interface Open {
  staffId?: string;
  cell: string;
  title: string;
}

const AVATARS = ['#0b4fbf', '#0e7c86', '#6b3fd1', '#b45309', '#be185d'];

interface Column {
  label: string;
  cell?: string;
  value: (n: Numbers) => number | null;
  text?: (n: Numbers) => string;
  red?: (n: Numbers) => boolean;
  gap?: boolean;
}
const GROUPS: { label: string; tint: string; columns: Column[] }[] = [
  {
    label: w.groups.missed,
    tint: '#e3edff',
    columns: [
      { label: w.cols.given, cell: 'given', value: (n) => n.missed.given, gap: true },
      { label: w.cols.called, cell: 'called', value: (n) => n.missed.called, red: (n) => n.missed.called === 0 && n.missed.given > 0 },
      { label: w.cols.pickedUp, cell: 'picked_up', value: (n) => n.missed.pickedUp },
      { label: w.cols.notPickedUp, cell: 'not_picked_up', value: (n) => n.missed.notPickedUp },
      { label: w.cols.notCalledYet, cell: 'not_called_yet', value: (n) => n.missed.notCalledYet, red: (n) => n.missed.notCalledYet > 0 },
      { label: w.cols.connect, value: (n) => n.missed.connectPercent, text: (n) => (n.missed.connectPercent === null ? '–' : `${n.missed.connectPercent}%`) },
    ],
  },
  {
    label: w.groups.live,
    tint: '#fff1e0',
    columns: [
      { label: w.cols.rang, cell: 'rang', value: (n) => n.live.rang, gap: true },
      { label: w.cols.picked, cell: 'picked', value: (n) => n.live.picked },
      { label: w.cols.missed, cell: 'ring_missed', value: (n) => n.live.missed, red: (n) => (n.live.missed ?? 0) > 0 },
    ],
  },
  {
    label: w.groups.registered,
    tint: '#e8f6ee',
    columns: [
      { label: w.cols.jobSeekers, cell: 'job_seekers', value: (n) => n.registered.jobSeekers, gap: true },
      { label: w.cols.businesses, cell: 'businesses', value: (n) => n.registered.businesses },
    ],
  },
  {
    label: w.groups.payments,
    tint: '#efe9fd',
    columns: [
      { label: w.cols.jobSeekers, cell: 'pay_job_seekers', value: (n) => n.paymentsTaken.jobSeekers, gap: true },
      { label: w.cols.businesses, cell: 'pay_businesses', value: (n) => n.paymentsTaken.businesses },
    ],
  },
  {
    label: w.groups.chats,
    tint: '#e6f6f7',
    columns: [
      { label: w.cols.newChats, cell: 'chats_given', value: (n) => n.chats.given, gap: true },
      { label: w.cols.replied, cell: 'replied', value: (n) => n.chats.replied, red: (n) => n.chats.replied === 0 && n.chats.given > 0 },
      { label: w.cols.speed, value: (n) => n.chats.replyMedianMinutes, text: (n) => (n.chats.replyMedianMinutes === null ? '–' : `${n.chats.replyMedianMinutes} min`) },
      { label: w.cols.needReply, cell: 'need_reply', value: (n) => n.chats.needReply, red: (n) => n.chats.needReply > 0 },
    ],
  },
];
const COLUMNS = GROUPS.flatMap((g) => g.columns);

function Cells({ numbers, staffId, who, onOpen }: { numbers: Numbers; staffId?: string; who: string; onOpen: (o: Open) => void }) {
  return (
    <>
      {COLUMNS.map((c, i) => {
        const value = c.value(numbers);
        const text = c.text ? c.text(numbers) : value === null ? '–' : count(value);
        const red = c.red?.(numbers) ?? false;
        return (
          <td key={i} className={c.gap ? 'h-gap' : undefined}>
            <span className={red ? 'h-red' : undefined} data-red={red || undefined}>
              {c.cell && value ? (
                <button type="button" className="h-num" aria-label={`${who} · ${c.label} ${text}`} onClick={() => onOpen({ staffId, cell: c.cell as string, title: `${who} · ${c.label}` })}>
                  {red ? <b>{text}</b> : text}
                </button>
              ) : red ? (
                <b>{text}</b>
              ) : (
                text
              )}
            </span>
          </td>
        );
      })}
    </>
  );
}

function List({ open, period, onClose }: { open: Open; period: Period; onClose: () => void }) {
  const query = useQuery({
    queryKey: [HOME_QUERY_KEY, 'agents-list', open.cell, open.staffId ?? '', period.from, period.to],
    queryFn: () => api.get<{ count: number; rows: { code: string | null; name: string | null; last4: string | null; at: string }[] }>('/ceo/home/agents/list', { query: { cell: open.cell, staffId: open.staffId, from: period.from, to: period.to } }),
    ...LIVE_REFRESH,
  });
  return (
    <div className="h-panel" data-testid="agents-list">
      <div className="h-panel__head">
        <span>
          {open.title}
          {query.data ? ` · ${count(query.data.count)}` : ''}
        </span>
        <button type="button" className="h-num" onClick={onClose}>
          {w.close}
        </button>
      </div>
      <Loaded query={query}>
        {(data) => (
          <ScrollBox height={320} label={open.title}>
            {data.rows.map((r, i) => (
              <div className="h-row" key={i}>
                <span>{[r.name, r.code, r.last4 && `••••${r.last4}`].filter(Boolean).join(' · ') || '–'}</span>
                <span className="h-sub">{formatDateTimeIST(r.at)}</span>
              </div>
            ))}
          </ScrollBox>
        )}
      </Loaded>
    </div>
  );
}

export function Section2Agents({ period }: HomeSectionProps) {
  const query = useHomeQuery<AgentsAnswer>('agents', period, true);
  const [open, setOpen] = useState<Open | null>(null);
  return (
    <HomeSection n={2} title={w.title} description={`${periodDaysLabel(period)} · ${w.perAgent}`}>
      <Loaded query={query}>
        {(data) => (
          <div className="h-card">
            <b style={{ fontSize: 16 }}>{w.header(data.loggedIn, data.worked)}</b>
            {data.rows.length === 0 && !data.switchedOff?.length ? (
              <span className="h-sub">{w.none}</span>
            ) : (
              <ScrollBox height={420} label={w.title} testId="agents-scroll">
                <table className="h-t">
                  <thead>
                    <tr>
                      <th />
                      {GROUPS.map((g) => (
                        <th key={g.label} className="h-group" colSpan={g.columns.length} style={{ background: g.tint }}>
                          {g.label}
                        </th>
                      ))}
                    </tr>
                    <tr>
                      <th>{w.agent}</th>
                      {COLUMNS.map((c, i) => (
                        <th key={i} className={c.gap ? 'h-gap' : undefined}>
                          {c.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((r, i) => (
                      <tr key={r.staffId} className={r.loggedIn && !r.worked ? 'h-line h-bad' : 'h-line'} data-testid={`agent-${r.code}`}>
                        <td>
                          <span className="h-av" style={{ background: AVATARS[i % AVATARS.length] }} aria-hidden="true">
                            {r.name.charAt(0)}
                          </span>
                          <b>{r.name}</b>
                          <br />
                          <span className="h-sub">{r.code}</span>
                        </td>
                        <Cells numbers={r} staffId={r.staffId} who={r.name} onOpen={setOpen} />
                      </tr>
                    ))}
                    <tr className="h-total" data-testid="agents-total">
                      <td>{w.total}</td>
                      <Cells numbers={data.total} who={w.total} onOpen={setOpen} />
                    </tr>
                  </tbody>
                </table>
              </ScrollBox>
            )}
            <SwitchedOff names={data.switchedOff} period={period} testId="agents-off" />
            {data.rows.length > 0 && (
              <>
                <CheckLine testId="agents-check">
                  Given {sumLine([data.total.missed.called, data.total.missed.notCalledYet], data.total.missed.given)} (called + not called yet) · She called{' '}
                  {sumLine([data.total.missed.pickedUp, data.total.missed.notPickedUp], data.total.missed.called)} (picked up + not picked up)
                </CheckLine>
                {data.total.live.rang === null ? (
                  <span className="h-sub">{w.ringsNote}</span>
                ) : (
                  data.liveRingsSince && <span className="h-sub">{w.ringsFrom(formatDateTimeIST(data.liveRingsSince))}</span>
                )}
              </>
            )}
            {open && <List open={open} period={period} onClose={() => setOpen(null)} />}
          </div>
        )}
      </Loaded>
    </HomeSection>
  );
}
