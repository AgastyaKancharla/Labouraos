import { useState } from 'react';
import { AppSignupBadge, useAppLabels } from '../../shared/AppSignupBadge';
import { useNavigate } from 'react-router-dom';
import { Card } from '../../../components/Card';
import type { Column } from '../../../components/DataTable';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { OTHER_COUNTS } from '../../../i18n/tileWords';
import { StatusPill, type StatusTone } from '../../../components/Badge';
import { TopBar } from '../../../components/TopBar';
import { ButtonLink } from '../../../components/Button';
import { formatINR } from '../../../lib/format/money';
import { homeBack, useInitialParam, useInitialPeriod, useRecordsPortal } from '../_kit/records';
import { AgentLeftCell, AssignButton, SectionSwitch, sectionQuery, useSection } from '../_kit/assign';
import { DateFilter, FilterPanel, HBar, Kv, OpenLink, PagedTable, SearchField, SelectFilter, humanize, rangeQuery, useCeoList, useDebounced, type ListPeriod } from '../_kit/kit';

/** Referral partners — design C-Referrals.dc.html. */
interface Row {
  /** "My team" only: the agent who owned it has left (4 Dec 2026). */
  ownerLeft?: boolean;
  id: string;
  code: string;
  name: string;
  type: string;
  role: string | null;
  area: string | null;
  referred: number;
  registered: number;
  /** 5 Dec: paid the ₹499. */
  paid?: number;
  joined: number;
  earnedPaise: number;
  payout: { state: 'failed' | 'due' | 'paid' | 'none'; count: number };
  checks: string;
}
interface Extra {
  best: { id: string; name: string; joined: number }[];
  fraud: { matchesStaff: number; sharedAccount: number; nameMismatch: number };
}
interface Summary {
  partners: number;
  individual: number;
  business: number;
  referredInRange: number;
  joinedInRange: number;
  payoutsDuePaise: number;
  payoutsDueCount: number;
  payoutsFailed: number;
  /** C2-12: the payout from Settings. */
  referralPayoutPaise?: number | null;
}

const CHECKS: Record<string, { label: string; tone: StatusTone }> = {
  upi_verified: { label: 'UPI verified', tone: 'good' },
  upi_pending: { label: 'UPI being checked', tone: 'warn' },
  no_upi: { label: 'No UPI yet', tone: 'muted' },
  id_pending: { label: 'ID pending', tone: 'warn' },
  name_mismatch: { label: 'Name mismatch', tone: 'warn' },
};

function payout(r: Row) {
  if (r.payout.state === 'failed') return <StatusPill tone="danger">Failed</StatusPill>;
  if (r.payout.state === 'due') return <StatusPill tone="warn">{`${r.payout.count} due`}</StatusPill>;
  if (r.payout.state === 'paid') return <StatusPill tone="good">Paid</StatusPill>;
  return '—';
}

export default function Referrals() {
  const { api: base, ceo, sections, link, to } = useRecordsPortal();
  const [section, setSection] = useSection();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [payoutF, setPayout] = useState('');
  const [checks, setChecks] = useState(useInitialParam('checks'));
  const [period, setPeriod] = useState<ListPeriod>(useInitialPeriod());
  const q = useDebounced(search);
  const list = useCeoList<Row, Extra, Summary>(`${base}/referrals`, { search: q, type, payout: ceo ? payoutF : '', checks, ...rangeQuery(period), ...sectionQuery(sections, section) });
  const showAll = () => {
    setType('');
    setPayout('');
    setChecks('');
  };
  const paymentsOut = link('C-Payments-Out');
  const d = list.query.data;
  const s = d?.summary;
  const loading = list.query.isPending;
  const maxJoined = Math.max(1, ...(d?.best ?? []).map((b) => b.joined));

  const appLabels = useAppLabels('referral', (list.query.data?.rows ?? []).map((r) => r.id));
  const columns: Column<Row>[] = [
    // Not assigned: Assign comes first, so it is in reach on a phone without scrolling the table.
    ...(ceo ? [{ key: 'assign', header: '', cell: (r: Row) => <AssignButton kind="referral" id={r.id} name={r.name} label="Assign" /> } satisfies Column<Row>] : []),
    ...(sections && section === 'unassigned'
      ? [{ key: 'assign', header: '', cell: (r: Row) => <AssignButton kind="referral" id={r.id} name={r.name} /> } satisfies Column<Row>]
      : sections
        ? [{ key: 'left', header: '', cell: (r: Row) => <AgentLeftCell left={r.ownerLeft} kind="referral" id={r.id} name={r.name} /> } satisfies Column<Row>]
        : []),
    { key: 'code', header: 'Code', cell: (r) => <span className="code">{r.code}</span>, csv: (r) => r.code },
    {
      key: 'partner',
      header: 'Partner',
      cell: (r) => (
        <div>
          <div style={{ fontWeight: 600 }}>
            {r.name}
            <AppSignupBadge label={appLabels.data?.[r.id]} />
          </div>
          <div className="ceo-cell-sub">{[humanize(r.role), r.area].filter((x) => x && x !== '—').join(' · ')}</div>
        </div>
      ),
      csv: (r) => r.name,
    },
    { key: 'type', header: 'Type', cell: (r) => humanize(r.type), csv: (r) => r.type, hideOnPhone: true },
    { key: 'referred', header: 'Referred', cell: (r) => r.referred, csv: (r) => r.referred },
    { key: 'registered', header: 'Registered', cell: (r) => r.registered, csv: (r) => r.registered, hideOnPhone: true },
    // 5 Dec (B9): paid the ₹499 (older answers leave it out).
    { key: 'paid', header: 'Paid', cell: (r) => r.paid ?? '—', csv: (r) => r.paid ?? '', hideOnPhone: true },
    { key: 'joined', header: 'Joined', cell: (r) => r.joined, csv: (r) => r.joined },
    // Money: the CEO only (a Manager's answer has no earnings or payouts).
    ...(ceo
      ? [
          { key: 'earned', header: 'Earned', cell: (r: Row) => formatINR(r.earnedPaise), csv: (r: Row) => r.earnedPaise / 100, align: 'right' as const },
          { key: 'payout', header: 'Payout', cell: payout, csv: (r: Row) => r.payout.state },
        ]
      : []),
    { key: 'checks', header: 'Checks', cell: (r) => <StatusPill tone={CHECKS[r.checks]?.tone ?? 'muted'}>{CHECKS[r.checks]?.label ?? r.checks}</StatusPill>, csv: (r) => CHECKS[r.checks]?.label, hideOnPhone: true },
    { key: 'go', header: '', cell: (r) => <OpenLink to={to('C-Partner', { id: r.id })} /> },
  ];

  const fraud = d?.fraud;
  const fraudPill = (n: number | undefined) => <StatusPill tone={n ? 'warn' : 'good'}>{n ?? 0}</StatusPill>;
  return (
    <div className="lb-page">
      <TopBar
        back={homeBack(link)}
        title="Referral partners"
        actions={link('CA15-RegisterReferral') ? <ButtonLink to={link('CA15-RegisterReferral')!} variant="primary">+ Register partner</ButtonLink> : undefined}
        subtitle={ceo ? 'Who sends Laboura job seekers, how many join, and what we owe them.' : 'Who sends your teams job seekers, and how many join.'}
      />
      {sections && <SectionSwitch value={section} onChange={setSection} noun="referral partners" />}
      <StatGrid>
        <StatTile counts={OTHER_COUNTS.rpPartners} label="Partners" value={s?.partners ?? '—'} tone="orange" loading={loading} onClick={showAll} active={!type && !payoutF && !checks} />
        <StatTile counts={OTHER_COUNTS.rpKinds} label="Individual / business" value={s ? `${s.individual} / ${s.business}` : '—'} tone="royal" loading={loading} />
        <StatTile counts={OTHER_COUNTS.rpReferred} label={period ? 'People referred in the period' : 'People referred'} value={s?.referredInRange ?? '—'} tone="cyan" loading={loading} />
        <StatTile counts={OTHER_COUNTS.rpJoined} label="Referred people joined" value={s?.joinedInRange ?? '—'} tone="good" loading={loading} />
        {ceo && (
          <StatTile counts={OTHER_COUNTS.rpPayoutsDue} label={`Payouts due · ${s?.payoutsDueCount ?? 0}`} value={s ? formatINR(s.payoutsDuePaise) : '—'} tone="gold" loading={loading} to={paymentsOut ?? undefined} />
        )}
        {ceo && (
          <StatTile counts={OTHER_COUNTS.rpPayoutsFailed}
            label="Payouts failed"
            value={s?.payoutsFailed ?? '—'}
            tone="red"
            loading={loading}
            onClick={() => setPayout((current) => (current === 'failed' ? '' : 'failed'))}
            active={payoutF === 'failed'}
          />
        )}
      </StatGrid>
      <FilterPanel>
        <SearchField value={search} onChange={setSearch} placeholder="Name, phone or RF- code" />
        <SelectFilter
          label="Type"
          value={type}
          onChange={setType}
          options={[
            { value: '', label: 'All' },
            { value: 'individual', label: 'Individual' },
            { value: 'business', label: 'Business' },
          ]}
        />
        {ceo && (
          <SelectFilter
            label="Payout"
            value={payoutF}
            onChange={setPayout}
            options={[
              { value: '', label: 'Any' },
              { value: 'due', label: 'Due' },
              { value: 'failed', label: 'Failed' },
              { value: 'paid', label: 'Paid' },
            ]}
          />
        )}
        <SelectFilter
          label="Checks"
          value={checks}
          onChange={setChecks}
          options={[
            { value: '', label: 'Any' },
            { value: 'id_pending', label: 'ID pending' },
            { value: 'name_mismatch', label: 'Name mismatch' },
          ]}
        />
        <DateFilter label="Referred" value={period} onChange={setPeriod} />
      </FilterPanel>
      <PagedTable
        list={list}
        columns={columns}
        rowKey={(r) => r.id}
        caption="Referral partners"
        download="referral-partners"
        onOpen={(r) => navigate(to('C-Partner', { id: r.id }))}
        note={ceo ? `${s?.referralPayoutPaise != null ? formatINR(s.referralPayoutPaise) : 'The referral payout'} is paid only when a referred person joins a job · business referrals are not paid yet.` : undefined}
      />
      <div className="two-col">
        <Card title="Best partners">
          {(d?.best ?? []).map((b, i) => (
            <HBar key={b.id} label={b.name} value={b.joined} max={maxJoined} right={i === 0 ? `${b.joined} joined` : String(b.joined)} name="Joined" tipValue={String(b.joined)} meaning="People this partner referred who came to work on their first day." />
          ))}
          {d && d.best.length === 0 && <p className="ceo-sub">No referred person has joined yet.</p>}
        </Card>
        {ceo && <Card title="Fraud checks">
          <Kv
            rows={[
              ['UPI matches a staff member', fraudPill(fraud?.matchesStaff)],
              ['Several partners, one account', fraudPill(fraud?.sharedAccount)],
              ['Name ≠ registered name (payout or ID)', fraudPill(fraud?.nameMismatch)],
            ]}
          />
        </Card>}
      </div>
    </div>
  );
}
