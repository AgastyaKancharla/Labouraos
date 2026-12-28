import { useState } from 'react';
import { AppSignupBadge, useAppLabels } from '../../shared/AppSignupBadge';
import { useNavigate } from 'react-router-dom';
import { Button, ButtonLink } from '../../../components/Button';
import { RemoveProfileButton } from './BannedRemove';
import { AreaPicker, areasParam, useAreaFacets } from '../../../components/AreaPicker';
import type { Column } from '../../../components/DataTable';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { StatusPill, type StatusTone } from '../../../components/Badge';
import { TopBar } from '../../../components/TopBar';
import { useRuntimeSwitches } from '../../shared/useRuntimeSwitches';
import { formatINR } from '../../../lib/format/money';
import { formatMobile } from '../../../lib/format/phone';
import { guaranteePill, seekerStatusOf } from '../_kit/labels';
import { PEOPLE_COUNTS } from '../../../i18n/tileWords';
import { homeBack, useInitialParam, useInitialPeriod, useRecordsPortal } from '../_kit/records';
import { AgentLeftCell, AssignButton, SectionSwitch, sectionQuery, useSection } from '../_kit/assign';
import { DeleteProfileMenu } from '../../../components/DeleteProfile/DeleteProfile';
import {
  DateFilter,
  dateOrDash,
  FilterPanel,
  Hits,
  OpenLink,
  PagedTable,
  SearchField,
  SelectFilter,
  facetOptions,
  rangeQuery,
  useCeoList,
  useDebounced,
  type ListPeriod,
} from '../_kit/kit';
import { contactSpans } from '../_kit/ContactLines';
import type { LastContact } from '../../../lib/lastContact';
import { lastCallLine, lastChatLine } from '../../../lib/lastContact';
import { LocationLine, PanelFacts, type RecordCardSpec } from '../../../components/RecordCards';
import { JobSeekerGraphs } from './JobSeekerGraphs';

/**
 * CEO Job Seekers list — design JobSeekers.dc.html. Sorted by guarantee deadline.
 * Also the Manager's list (useRecordsPortal): their tree only, no money.
 */
export interface JobSeekerRow {
  /** "My team" only: the agent who owned it has left (4 Dec 2026). */
  ownerLeft?: boolean;
  id: string;
  code: string;
  name: string;
  phone: string;
  trade: string | null;
  salaryMinPaise: number;
  salaryMaxPaise: number;
  salaryPeriod: string | null;
  status: string;
  refundBeingPaid?: boolean;
  hits: number;
  maxHits: number;
  kyc: 'verified' | 'pending' | 'failed' | 'none';
  paidAt: string | null;
  guaranteeDaysLeft: number | null;
  registeredAt: string;
  registeredBy: string | null;
  /** Owner, 20 Dec 2026 (cards): where he lives. Older servers leave the PIN out. */
  locality?: string | null;
  pincode?: string | null;
  /** Standard row (23 Dec 2026): the last call and last chat line; older servers leave it out. */
  lastContact?: LastContact | null;
  /** The "Banned" chip's rows only (23 Dec 2026): why and when, and whether the profile was already removed. */
  ban?: { category: string; bannedAt: string; profileRemoved: boolean } | null;
}
/** The ban categories as the owner reads them (the four permanent-ban categories). */
const BAN_WORDS: Record<string, string> = { forged_id: 'Forged ID', fraud: 'Fraud', theft: 'Theft', violence: 'Violence' };
const banWord = (c: string) => BAN_WORDS[c] ?? c.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase());
interface Summary {
  activeInPool: number;
  registeredNotPaid: number;
  waitingOnKyc: number;
  withinFiveDaysOfRefund: number;
  atTwoOfThreeHits: number;
  deactivatedThisMonth: number;
  /** Rev 211: paid, waiting for the ID check (older servers leave it out). */
  paidWaitingForId?: number;
  /** 23 Dec 2026: the "Banned (N)" chip. Older servers leave it out; the Team Lead gets none. */
  banned?: number;
}

const KYC: Record<JobSeekerRow['kyc'], { label: string; tone: StatusTone }> = {
  verified: { label: 'Verified', tone: 'good' },
  pending: { label: 'Pending', tone: 'warn' },
  failed: { label: 'Failed', tone: 'danger' },
  none: { label: 'Not started', tone: 'muted' },
};

function salary(r: { salaryMinPaise: number; salaryMaxPaise: number }) {
  return `${formatINR(r.salaryMinPaise)} – ${formatINR(r.salaryMaxPaise).replace('₹', '')}`;
}

export default function JobSeekersList() {
  const { api: base, ceo, sections, teamLead, link, to } = useRecordsPortal();
  const switches = useRuntimeSwitches();
  const [section, setSection] = useSection();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  // "All" first (owner, testing 16 Nov): a just-registered, unpaid job seeker must not be hidden.
  const [status, setStatus] = useState(useInitialParam('status'));
  const [trade, setTrade] = useState('');
  const [kyc, setKyc] = useState('');
  // Owner, 21 Dec 2026: the areas we have registered, with counts; home area OR a preferred work area.
  const [areas, setAreas] = useState<string[]>([]);
  const [sort, setSort] = useState('soonest');
  const [period, setPeriod] = useState<ListPeriod>(useInitialPeriod());
  // T-Home's "Paid" number: the period is the payment day (dateField=paid), not the registration day.
  const dateField = useInitialParam('dateField') === 'paid' ? 'paid' : '';
  const q = useDebounced(search);
  const list = useCeoList<JobSeekerRow, { trades: string[] }, Summary>(`${base}/job-seekers`, { search: q, status, trade, kyc, areas: areasParam(areas), sort, ...rangeQuery(period), ...(dateField ? { dateField } : {}), ...sectionQuery(sections, section) });
  const areaFacets = useAreaFacets(`${base}/job-seekers/areas`, sectionQuery(sections, section));
  const s = list.query.data?.summary;
  /** The Banned chip (23 Dec 2026): the CEO and the Manager; never the Team Lead. Banned people are in no other view. */
  const showBannedChip = !teamLead && s?.banned !== undefined;
  const bannedOnly = status === 'banned' && showBannedChip;
  const loading = list.query.isPending;
  /** A tile sets the Status filter to its own rows (click it again to show all). */
  const tile = (value: string) => () => setStatus((current) => (current === value ? '' : value));
  const nearRefund = link('C-NearRefund');
  // 21 Dec 2026: the Manager and Team Lead register for an agent too ("Who will handle this?").
  const register = link('CA08-Register');

  const appLabels = useAppLabels('job_seeker', (list.query.data?.rows ?? []).map((r) => r.id));
  const columns: Column<JobSeekerRow>[] = [
    // Not assigned: Assign comes first, so it is in reach on a phone without scrolling the table.
    // 21 Dec 2026: the CEO's Assign button (any agent, any record).
    ...(ceo ? [{ key: 'assign', header: '', cell: (r: JobSeekerRow) => <AssignButton kind="job_seeker" id={r.id} name={r.name} label="Assign" /> } satisfies Column<JobSeekerRow>] : []),
    ...(sections && section === 'unassigned'
      ? [{ key: 'assign', header: '', cell: (r: JobSeekerRow) => <AssignButton kind="job_seeker" id={r.id} name={r.name} /> } satisfies Column<JobSeekerRow>]
      : sections
        ? [{ key: 'left', header: '', cell: (r: JobSeekerRow) => <AgentLeftCell left={r.ownerLeft} kind="job_seeker" id={r.id} name={r.name} /> } satisfies Column<JobSeekerRow>]
        : []),
    { key: 'code', header: 'Code', cell: (r) => <span className="code">{r.code}</span>, csv: (r) => r.code },
    {
      key: 'name',
      header: 'Name',
      cell: (r) => (
        <div>
          <div style={{ fontWeight: 600 }}>
            {r.name}
            <AppSignupBadge label={appLabels.data?.[r.id]} />
          </div>
          <div className="ceo-cell-sub">{r.phone.includes('*') ? r.phone : formatMobile(r.phone.replace(/^\+91/, ''))}</div>
        </div>
      ),
      csv: (r) => `${r.name} · ${r.phone}`,
    },
    { key: 'trade', header: 'Trade', cell: (r) => r.trade ?? '—', csv: (r) => r.trade },
    { key: 'salary', header: 'Salary range / month', cell: (r) => salary(r), csv: (r) => salary(r), hideOnPhone: true },
    {
      key: 'status',
      header: 'Status',
      cell: (r) => <StatusPill tone={seekerStatusOf(r.status, r.refundBeingPaid).tone}>{seekerStatusOf(r.status, r.refundBeingPaid).label}</StatusPill>,
      csv: (r) => seekerStatusOf(r.status, r.refundBeingPaid).label,
    },
    { key: 'hits', header: 'No-shows', cell: (r) => <Hits count={r.hits} max={r.maxHits} />, csv: (r) => r.hits },
    { key: 'kyc', header: 'ID check', cell: (r) => <StatusPill tone={KYC[r.kyc].tone}>{KYC[r.kyc].label}</StatusPill>, csv: (r) => KYC[r.kyc].label, hideOnPhone: true },
    { key: 'guarantee', header: 'Refund guarantee', cell: (r) => guaranteePill(r.guaranteeDaysLeft), csv: (r) => (r.guaranteeDaysLeft === null ? '' : `${r.guaranteeDaysLeft} ${r.guaranteeDaysLeft === 1 ? 'day' : 'days'} left`) },
    { key: 'more', header: '', cell: (r) => <DeleteProfileMenu kind="job_seeker" id={r.id} code={r.code} name={r.code} /> },
    { key: 'open', header: '', cell: (r) => <OpenLink to={to('PP-Person', { id: r.id })} /> },
  ];

  // Banned view: code, trade, why and when, and the CEO's "Remove profile completely". No name or number of a removed person.
  const bannedColumns: Column<JobSeekerRow>[] = [
    { key: 'code', header: 'Code', cell: (r) => <span className="code">{r.code}</span>, csv: (r) => r.code },
    {
      key: 'name',
      header: 'Name',
      cell: (r) =>
        r.ban?.profileRemoved ? (
          <StatusPill tone="muted">Profile removed</StatusPill>
        ) : (
          <div>
            <div style={{ fontWeight: 600 }}>{r.name}</div>
            <div className="ceo-cell-sub">{r.phone.includes('*') ? r.phone : formatMobile(r.phone.replace(/^\+91/, ''))}</div>
          </div>
        ),
      csv: (r) => (r.ban?.profileRemoved ? 'Profile removed' : `${r.name} · ${r.phone}`),
    },
    { key: 'trade', header: 'Trade', cell: (r) => r.trade ?? '—', csv: (r) => r.trade },
    { key: 'category', header: 'Ban reason', cell: (r) => <StatusPill tone="danger">{r.ban ? banWord(r.ban.category) : 'Banned'}</StatusPill>, csv: (r) => (r.ban ? banWord(r.ban.category) : 'Banned') },
    { key: 'bannedAt', header: 'Banned on', cell: (r) => (r.ban ? dateOrDash(r.ban.bannedAt) : '—'), csv: (r) => (r.ban ? dateOrDash(r.ban.bannedAt) : '') },
    { key: 'remove', header: '', cell: (r) => (r.ban?.profileRemoved ? null : <RemoveProfileButton code={r.code} id={r.id} />) },
    { key: 'open', header: '', cell: (r) => <OpenLink to={to('PP-Person', { id: r.id })} /> },
  ];
  const bannedCard = (r: JobSeekerRow): RecordCardSpec => ({
    label: `${r.code}, banned`,
    title: r.ban?.profileRemoved ? 'Profile removed' : r.name,
    sub: r.ban?.profileRemoved ? r.code : [r.code, phoneText(r)].join(' · '),
    status: { tone: 'danger', label: r.ban ? banWord(r.ban.category) : 'Banned' },
    lines: [<span key="t">{r.trade ?? 'Trade not set'}</span>, <span key="b">Banned on {r.ban ? dateOrDash(r.ban.bannedAt) : '—'}</span>],
    foot: `Registered ${dateOrDash(r.registeredAt)}`,
    action: r.ban?.profileRemoved ? undefined : <RemoveProfileButton code={r.code} id={r.id} />,
    panelTitle: `${r.code} · banned`,
    panel: (
      <PanelFacts
        rows={[
          ['Trade', r.trade ?? '—'],
          ['Ban reason', r.ban ? banWord(r.ban.category) : 'Banned'],
          ['Banned on', r.ban ? dateOrDash(r.ban.bannedAt) : '—'],
          ['Profile', r.ban?.profileRemoved ? 'Removed' : 'Kept'],
        ]}
      />
    ),
    fullPage: to('PP-Person', { id: r.id }),
  });

  const phoneText = (r: JobSeekerRow) => (r.phone.includes('*') ? r.phone : formatMobile(r.phone.replace(/^\+91/, '')));
  const guaranteeText = (r: JobSeekerRow) =>
    r.guaranteeDaysLeft === null ? 'Not started' : r.guaranteeDaysLeft < 0 ? `Ran out ${Math.abs(r.guaranteeDaysLeft)} days ago` : r.guaranteeDaysLeft === 1 ? '1 day left' : `${r.guaranteeDaysLeft} days left`;
  const card = (r: JobSeekerRow): RecordCardSpec => {
    const st = seekerStatusOf(r.status, r.refundBeingPaid);
    const location = <LocationLine area={r.locality} pincode={r.pincode} />;
    return {
      label: `${r.name}, ${r.code}`,
      title: r.name,
      badge: <AppSignupBadge label={appLabels.data?.[r.id]} />,
      sub: [r.code, phoneText(r)].join(' · '),
      location,
      status: { tone: st.tone, label: st.label },
      tags: (
        <>
          <StatusPill tone={KYC[r.kyc].tone}>ID: {KYC[r.kyc].label}</StatusPill>
          {r.guaranteeDaysLeft !== null && guaranteePill(r.guaranteeDaysLeft)}
        </>
      ),
      lines: [
        <span key="t">{r.trade ?? 'Trade not set'}</span>,
        <span key="s">Wants {salary(r)} {r.salaryPeriod === 'daily' ? 'a day' : 'a month'}</span>,
        <span key="h">No-shows <Hits count={r.hits} max={r.maxHits} /></span>,
        ...contactSpans(r.lastContact),
      ],
      foot: `Registered ${dateOrDash(r.registeredAt)}${r.registeredBy ? ` by ${r.registeredBy}` : ''}`,
      action: (
        <>
          {sections && section === 'unassigned' ? <AssignButton kind="job_seeker" id={r.id} name={r.name} /> : sections && r.ownerLeft ? <AgentLeftCell left={r.ownerLeft} kind="job_seeker" id={r.id} name={r.name} /> : undefined}
          <DeleteProfileMenu kind="job_seeker" id={r.id} code={r.code} name={r.code} />
        </>
      ),
      panelTitle: `${r.name} · ${r.code}`,
      panel: (
        <PanelFacts
          rows={[
            ['Phone', phoneText(r)],
            ['Trade', r.trade ?? '—'],
            ['Wants', `${salary(r)} ${r.salaryPeriod === 'daily' ? 'a day' : 'a month'}`],
            ['ID check', KYC[r.kyc].label],
            ['Refund guarantee', guaranteeText(r)],
            ['No-shows', `${r.hits} of ${r.maxHits}`],
            ['Last call', r.lastContact ? lastCallLine(r.lastContact).replace('Last call: ', '') : null],
            ['Last chat', r.lastContact ? lastChatLine(r.lastContact).replace('Last chat: ', '') : null],
            ['Paid', r.paidAt ? dateOrDash(r.paidAt) : 'Not paid'],
            ['Registered', `${dateOrDash(r.registeredAt)}${r.registeredBy ? ` by ${r.registeredBy}` : ''}`],
          ]}
        />
      ),
      fullPage: to('PP-Person', { id: r.id }),
    };
  };

  return (
    <div className="lb-page">
      <TopBar
        back={homeBack(link)}
        title="Job Seekers"
        subtitle={
          ceo
            ? 'Sorted by guarantee deadline — the candidates closest to a ₹499 refund come first.'
            : 'Sorted by guarantee deadline — the candidates closest to the end of their guarantee come first.'
        }
        actions={
          <>
            {nearRefund && <ButtonLink to={nearRefund}>Close to a refund →</ButtonLink>}
            {register && (
              <ButtonLink to={register} variant="primary">
                + Register job seeker
              </ButtonLink>
            )}
          </>
        }
      />
      {sections && <SectionSwitch value={section} onChange={setSection} noun="job seekers" />}
      {!bannedOnly && <JobSeekerGraphs api={base} ceo={ceo} sections={sections} section={section} onPickTrade={setTrade} />}
      {showBannedChip && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '4px 0 8px' }}>
          <Button
            variant={bannedOnly ? 'primary' : 'secondary'}
            aria-pressed={bannedOnly}
            onClick={() => setStatus((current) => (current === 'banned' ? '' : 'banned'))}
          >
            {`Banned (${s?.banned ?? 0})`}
          </Button>
        </div>
      )}
      {bannedOnly && (
        <p className="ceo-sub" style={{ margin: '0 0 8px' }}>
          Only banned people are shown here. They are in no other list, match or call list. {ceo ? 'Remove profile completely wipes the name, number and ID; the ban stays.' : 'Only the CEO can remove a profile.'}
        </p>
      )}
      {!bannedOnly && <StatGrid>
        <StatTile label="In pool (paid, free to match)" counts={PEOPLE_COUNTS.jsPool} value={s?.activeInPool ?? '—'} tone="cyan" loading={loading} onClick={tile('active')} active={status === 'active'} />
        <StatTile label="Registered, not paid" counts={PEOPLE_COUNTS.jsRegisteredNotPaid} value={s?.registeredNotPaid ?? '—'} tone="royal" loading={loading} onClick={tile('not_paid')} active={status === 'not_paid'} />
        {/* 27 Dec 2026: no queue to work while the ID check step is switched off, so no tile (it came back with the switch). */}
        {switches.idCheck && <StatTile label="ID not checked" counts={PEOPLE_COUNTS.jsIdNotChecked} value={s?.waitingOnKyc ?? '—'} tone="gold" loading={loading} onClick={tile('waiting_kyc')} active={status === 'waiting_kyc'} />}
        {/* Rev 211: paid, the ID check has not passed — not active, the 30 days have not started (view only). */}
        <StatTile label="Paid, ID not checked" counts={PEOPLE_COUNTS.jsPaidIdNotChecked} value={s?.paidWaitingForId ?? '—'} tone="orange" loading={loading} onClick={tile('paid_waiting_id')} active={status === 'paid_waiting_id'} />
        <StatTile label="Within 5 days of refund" counts={PEOPLE_COUNTS.jsNearRefund} value={s?.withinFiveDaysOfRefund ?? '—'} tone="orange" loading={loading} to={nearRefund ?? undefined} />
        {/* The automatic hit rule is paused (owner, 26 Dec 2026), so nobody gets to 2 of 3 hits by it: no tile while its switch is off. */}
        {switches.automaticHits && <StatTile label="No-shows 2 of 3" counts={PEOPLE_COUNTS.jsNoShows} value={s?.atTwoOfThreeHits ?? '—'} tone="gold" loading={loading} onClick={tile('two_hits')} active={status === 'two_hits'} />}
        <StatTile
          label="Deactivated this month"
          counts={PEOPLE_COUNTS.jsDeactivated}
          value={s?.deactivatedThisMonth ?? '—'}
          tone="red"
          loading={loading}
          onClick={tile('deactivated_this_month')}
          active={status === 'deactivated_this_month'}
        />
      </StatGrid>}
      <FilterPanel>
        <SearchField value={search} onChange={setSearch} placeholder="Name, phone or JS- code" />
        {!bannedOnly && <SelectFilter
          label="Status"
          value={status}
          onChange={setStatus}
          options={[
            { value: '', label: 'All' },
            { value: 'active', label: 'Active' },
            { value: 'not_paid', label: 'Registered, not paid' },
            { value: 'paid_waiting_id', label: 'Paid, ID not checked' },
            { value: 'waiting_kyc', label: 'ID not checked' },
            { value: 'two_hits', label: 'No-shows 2 of 3' },
            { value: 'placed', label: 'Placed' },
            { value: 'paused', label: 'Paused' },
            { value: 'deactivated', label: 'Deactivated' },
            { value: 'deactivated_this_month', label: 'Deactivated this month' },
            { value: 'closed', label: 'Closed' },
            { value: 'refunded', label: 'Refunded' },
          ]}
        />}
        <AreaPicker areas={areaFacets.data?.areas} value={areas} onChange={setAreas} />
        <SelectFilter label="Trade" value={trade} onChange={setTrade} options={facetOptions('All trades', list.query.data?.trades)} />
        <SelectFilter
          label="ID check"
          value={kyc}
          onChange={setKyc}
          options={[
            { value: '', label: 'Any' },
            { value: 'verified', label: 'Verified' },
            { value: 'pending', label: 'Pending' },
          ]}
        />
        <SelectFilter
          label="Guarantee clock"
          value={sort}
          onChange={setSort}
          options={[
            { value: 'soonest', label: 'Soonest first' },
            { value: 'latest', label: 'Latest first' },
            { value: 'newest', label: 'Newest registrations' },
          ]}
        />
        <DateFilter label={dateField ? 'Paid' : 'Registered'} value={period} onChange={setPeriod} />
      </FilterPanel>
      <PagedTable
        list={list}
        columns={bannedOnly ? bannedColumns : columns}
        rowKey={(r) => r.id}
        caption="Job seekers"
        download="job-seekers"
        onOpen={(r) => navigate(to('PP-Person', { id: r.id }))}
        card={bannedOnly ? bannedCard : card}
        note={
          ceo
            ? 'Full phone numbers are shown only to the CEO; every view is logged.'
            : section === 'unassigned'
              ? 'Phone numbers show the last 4 digits. Job seekers nobody registered or was given yet.'
              : teamLead
                ? 'Phone numbers show the last 4 digits. Job seekers you or your agents registered or were given.'
                : 'Phone numbers show the last 4 digits. Job seekers your teams registered or were given.'
        }
      />
    </div>
  );
}
