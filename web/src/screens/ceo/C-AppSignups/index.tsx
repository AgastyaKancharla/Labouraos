import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { StatusPill } from '../../../components/Badge';
import { Card } from '../../../components/Card';
import { DayBars } from '../../../components/charts/DayBars';
import { DataTable, type Column } from '../../../components/DataTable';
import { ErrorState } from '../../../components/ErrorState';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { Tabs } from '../../../components/Tabs';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { formatDateIST, formatDateTimeIST } from '../../../lib/format/date';
import { useScreenPath } from '../../../portals/PortalContext';
import { KIND_LABEL } from '../../shared/appSignups';
import { PLACES, WAITS_FOR_US, workText, type AppNumbers, type AppPerson, type AppPlace, type NotInApp, type OutsidePerson } from './numbers';
import { TeamFollowUp } from './TeamFollowUp';
import './numbers.css';

type View = 'numbers' | 'outside' | 'team';
const RANGES = [1, 7, 30, 90] as const;
const RECORD_SCREEN = { job_seeker: 'C-JobSeeker', business: 'C-Business', referral: 'C-Partner' } as const;

const rupees = (paise: number) => `₹${Math.round(paise / 100).toLocaleString('en-IN')}`;

function Phone({ phone }: { phone: string | null }) {
  return phone ? <a href={`tel:+91${phone.replace(/\D/g, '')}`}>{phone}</a> : <>—</>;
}

/**
 * C-AppSignups — "Laboura app" (owner, 26 Dec 2026): everything about the app on one page. Phones that opened it day by
 * day, how many joined, where people stopped with their names and numbers, what they do in the app, and who the team
 * registered but is not in the app yet. The team's follow-up of sign-ups (the older page) is the last tab.
 */
export default function LabouraApp() {
  const to = useScreenPath();
  const [view, setView] = useState<View>('numbers');
  const [days, setDays] = useState<(typeof RANGES)[number]>(7);
  const numbers = useQuery({
    queryKey: ['app-numbers', days],
    queryFn: () => api.get<AppNumbers>(`/signup-tracker/app-numbers?days=${days}`),
    refetchInterval: 60_000,
  });
  const outside = numbers.data?.totals.notInApp;
  return (
    <div className="lb-page">
      <TopBar back={{ to: to('Main'), label: 'Command Center' }} title="Laboura app" subtitle="Who opened the app, who joined, where they stopped, and what they do in it." />
      <Tabs<View>
        label="Laboura app"
        value={view}
        onChange={setView}
        items={[
          { key: 'numbers', label: 'Numbers and people' },
          { key: 'outside', label: 'Not in the app yet', count: outside ? outside.jobSeekers + outside.businesses : undefined },
          { key: 'team', label: 'Team follow-up' },
        ]}
      >
        {view === 'numbers' ? <Numbers q={numbers} days={days} setDays={setDays} onOutside={() => setView('outside')} /> : view === 'outside' ? <Outside /> : <TeamFollowUp />}
      </Tabs>
    </div>
  );
}

interface NumbersProps {
  q: { data?: AppNumbers; isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown };
  days: number;
  setDays: (days: (typeof RANGES)[number]) => void;
  onOutside: () => void;
}

function Numbers({ q, days, setDays, onOutside }: NumbersProps) {
  const to = useScreenPath();
  const [place, setPlace] = useState<AppPlace | null>(null);
  const d = q.data;
  const loading = q.isPending;
  const sum = (field: 'opened' | 'joined') => d?.byDay.reduce((n, day) => n + day[field], 0) ?? 0;
  const period = days === 1 ? 'today' : `in ${days} days`;
  const people = place ? d?.people.filter((p) => p.place === place) : d?.people;
  const most = Math.max(1, ...Object.values(d?.funnel ?? { none: 0 }));
  const t = d?.totals;

  const columns: Column<AppPerson>[] = [
    {
      key: 'person', header: 'Person', filter: 'text', filterValue: (r) => `${r.name ?? ''} ${r.code ?? ''} ${r.phone ?? ''}`, csv: (r) => r.name ?? '',
      cell: (r) => (
        <span>
          {r.kind && r.code ? <Link to={to(RECORD_SCREEN[r.kind], { id: r.code })}><strong>{r.name ?? r.code}</strong></Link> : <strong>{r.name ?? 'No name yet'}</strong>}
          <span className="sub" style={{ display: 'block' }}>{[r.code, workText(r.work), r.area].filter(Boolean).join(' · ') || 'Only the number so far'}</span>
        </span>
      ),
    },
    { key: 'code', header: 'Code', csvOnly: true, csv: (r) => r.code ?? '' },
    { key: 'phone', header: 'Mobile', cell: (r) => <Phone phone={r.phone} />, csv: (r) => r.phone ?? '' },
    { key: 'kind', header: 'Who', cell: (r) => (r.kind ? KIND_LABEL[r.kind] : 'Not said yet'), filter: 'select', filterValue: (r) => (r.kind ? KIND_LABEL[r.kind] ?? r.kind : 'Not said yet'), csv: (r) => (r.kind ? KIND_LABEL[r.kind] : '') },
    {
      key: 'place', header: 'Where they are', sortValue: (r) => PLACES.findIndex((p) => p.key === r.place), csv: (r) => placeLabel(r.place),
      cell: (r) => <StatusPill tone={r.place === 'done' ? 'good' : WAITS_FOR_US.has(r.place) ? 'crit' : 'warn'}>{placeLabel(r.place)}</StatusPill>,
    },
    { key: 'joined', header: 'Started', cell: (r) => formatDateIST(r.joinedAt), sortValue: (r) => r.joinedAt, csv: (r) => formatDateIST(r.joinedAt), hideOnPhone: true },
    { key: 'seen', header: 'Last in the app', cell: (r) => formatDateTimeIST(r.lastSeenAt), sortValue: (r) => r.lastSeenAt, csv: (r) => formatDateTimeIST(r.lastSeenAt) },
    { key: 'alerts', header: 'Notifications', cell: (r) => (r.alertsOn ? 'On' : 'Off'), csv: (r) => (r.alertsOn ? 'On' : 'Off'), hideOnPhone: true },
    { key: 'from', header: 'Came through', cell: (r) => (r.fromTeam ? 'Our team, then the app' : 'The app'), csv: (r) => (r.fromTeam ? 'Our team' : 'The app'), hideOnPhone: true },
  ];

  return (
    <div className="app-numbers">
      <div className="app-range" role="group" aria-label="Period">
        {RANGES.map((r) => (
          <button key={r} type="button" className="app-range__day" aria-pressed={days === r} onClick={() => setDays(r)}>
            {r === 1 ? 'Today' : `Last ${r} days`}
          </button>
        ))}
      </div>
      {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
      <StatGrid>
        <StatTile counts="Phones that opened the app for the first time." label={`Opened the app first time, ${period}`} value={sum('opened')} detail={t ? `${t.phones} phones in all` : undefined} tone="royal" loading={loading} />
        <StatTile counts="People who finished signing up in the app." label={`Joined, ${period}`} value={sum('joined')} detail={t ? `${t.accounts} accounts in all` : undefined} tone="good" loading={loading} />
        <StatTile counts="Phones that opened the app today." label="Used the app today" value={t?.usedToday ?? '—'} detail={t ? `${t.usedWeek} this week` : undefined} tone="cyan" loading={loading} />
        <StatTile counts="Phones where the person allowed notifications." label="Phones that get notifications" value={t?.alertsOn ?? '—'} tone="violet" loading={loading} />
        <StatTile counts="People our team registered who have not joined the app." label="We have them, not in the app yet" value={t ? t.notInApp.jobSeekers + t.notInApp.businesses : '—'} detail={t ? `${t.notInApp.jobSeekers} job seekers, ${t.notInApp.businesses} businesses` : undefined} tone="orange" loading={loading} onClick={onOutside} />
      </StatGrid>

      <Card title="Day by day">
        <div className="app-days">
        <DayBars
          label="Phones that opened the app first time, and people who joined, each day"
          days={d?.byDay.map((x) => x.day) ?? []}
          series={[
            { name: 'Opened first time', values: d?.byDay.map((x) => x.opened) ?? [], tone: 'light' },
            { name: 'Joined', values: d?.byDay.map((x) => x.joined) ?? [], tone: 'royal' },
          ]}
          empty="Nobody opened the app in this period."
        />
        </div>
        <p className="sub">A download counts here once the app is opened. Downloads that were never opened show only in the Play Store and App Store.</p>
      </Card>

      <Card title="Where people stopped" aside={place ? <button type="button" className="tag tn" onClick={() => setPlace(null)}>Show everyone</button> : null}>
        <ul className="app-places">
          {PLACES.map((p) => {
            const n = d?.funnel[p.key] ?? 0;
            const list = p.key !== 'opened';
            const body = (
              <>
                <span className="app-places__name">{p.label}<span className="sub">{p.next}</span></span>
                <span className="app-places__bar" aria-hidden="true"><span className={p.key === 'done' ? 'is-done' : WAITS_FOR_US.has(p.key) ? 'is-ours' : ''} style={{ width: `${(n / most) * 100}%` }} /></span>
                <b>{loading ? '…' : n}</b>
              </>
            );
            return (
              <li key={p.key}>
                {list ? <button type="button" aria-pressed={place === p.key} onClick={() => setPlace(place === p.key ? null : p.key)}>{body}</button> : <div>{body}</div>}
              </li>
            );
          })}
        </ul>
      </Card>

      <Card title={place ? placeLabel(place) : 'Everyone who came to the app'}>
        <DataTable
          key={place ?? 'all'}
          columns={columns}
          rows={people}
          rowKey={(r) => r.key}
          caption="People in the app"
          loading={loading}
          emptyTitle="Nobody here in this period."
          initialSort={{ key: 'seen', direction: 'desc' }}
          download={`laboura-app-${place ?? 'people'}`}
        />
      </Card>

      <Card title={`What people did in the app, ${period}`}>
        <StatGrid>
          <StatTile counts="Times a job seeker said yes to a job." label="Job seekers tapped Interested" value={d?.activity.seekersInterested ?? '—'} tone="royal" loading={loading} />
          <StatTile counts="Times a business said yes to a person." label="Businesses tapped Interested" value={d?.activity.businessesInterested ?? '—'} tone="royal" loading={loading} />
          <StatTile counts="Pairs where the person and the business both said yes." label="Both said yes" value={d?.activity.bothInterested ?? '—'} tone="cyan" loading={loading} />
          <StatTile counts="Interviews booked through the app." label="Interviews booked" value={d?.activity.interviewsBooked ?? '—'} tone="navy" loading={loading} />
          <StatTile counts="People selected after an app interview." label="Selected" value={d?.activity.selected ?? '—'} tone="good" loading={loading} />
          <StatTile counts="Money businesses paid for app interviews." label="Paid by businesses" value={d ? rupees(d.activity.businessPaidPaise) : '—'} detail={d ? `${d.activity.businessPayments} payments` : undefined} tone="gold" loading={loading} />
        </StatGrid>
      </Card>
    </div>
  );
}

function placeLabel(place: AppPlace): string {
  return PLACES.find((p) => p.key === place)?.label ?? place;
}

/** People and businesses the team registered who never signed in to the app: the first ones to invite. */
function Outside() {
  const to = useScreenPath();
  const q = useQuery({ queryKey: ['app-numbers', 'outside'], queryFn: () => api.get<NotInApp>('/signup-tracker/not-in-app') });
  const columns: Column<OutsidePerson>[] = [
    { key: 'name', header: 'Name', cell: (r) => <Link to={to(RECORD_SCREEN[r.kind], { id: r.code })}><strong>{r.name}</strong><span className="sub" style={{ display: 'block' }}>{r.code}</span></Link>, filter: 'text', filterValue: (r) => `${r.name} ${r.code} ${r.phone}`, csv: (r) => r.name },
    { key: 'code', header: 'Code', csvOnly: true, csv: (r) => r.code },
    { key: 'phone', header: 'Mobile', cell: (r) => <Phone phone={r.phone} />, csv: (r) => r.phone },
    { key: 'kind', header: 'Who', cell: (r) => KIND_LABEL[r.kind], filter: 'select', filterValue: (r) => KIND_LABEL[r.kind] ?? r.kind, csv: (r) => KIND_LABEL[r.kind] },
    { key: 'work', header: 'Work', cell: (r) => workText(r.work) ?? '—', csv: (r) => workText(r.work) ?? '', hideOnPhone: true },
    { key: 'area', header: 'Area', cell: (r) => r.area ?? '—', csv: (r) => r.area ?? '', hideOnPhone: true },
    { key: 'since', header: 'With us since', cell: (r) => formatDateIST(r.since), sortValue: (r) => r.since, csv: (r) => formatDateIST(r.since) },
  ];
  return (
    <Card title="We have them, but they are not in the app yet">
      <p className="sub">When one of them signs in with the same mobile number, the app opens the profile our team already made.</p>
      <DataTable columns={columns} rows={q.data?.rows} rowKey={(r) => r.key} caption="Not in the app yet" loading={q.isPending} error={q.error} onRetry={() => void q.refetch()} emptyTitle="Everyone is in the app." download="not-in-the-app-yet" />
    </Card>
  );
}
