import { useBusinessCheckRequired } from '../../../lib/api/serverFeatures';
import { useState } from 'react';
import { businessTypeWords } from '../../call-agent/_registration/businessTypes';
import { AppSignupBadge, useAppLabels } from '../../shared/AppSignupBadge';
import { useNavigate } from 'react-router-dom';
import { AreaPicker, areasParam, useAreaFacets } from '../../../components/AreaPicker';
import { Card } from '../../../components/Card';
import type { Column } from '../../../components/DataTable';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { PEOPLE_COUNTS } from '../../../i18n/tileWords';
import { StatusPill } from '../../../components/Badge';
import { TopBar } from '../../../components/TopBar';
import { ButtonLink } from '../../../components/Button';
import { formatINR } from '../../../lib/format/money';
import { homeBack, useInitialParam, useInitialPeriod, useRecordsPortal } from '../_kit/records';
import { AgentLeftCell, AssignButton, SectionSwitch, sectionQuery, useSection } from '../_kit/assign';
import { DeleteProfileMenu } from '../../../components/DeleteProfile/DeleteProfile';
import { DateFilter, FilterPanel, OpenLink, PagedTable, SearchField, SelectFilter, dateOrDash, rangeQuery, useCeoList, useDebounced, type ListPeriod } from '../_kit/kit';
import { businessStageView, vacancyCountText, vacancyWaitingText, type BusinessStage, type LiveVacancies } from '../_kit/labels';
import { BusinessTabs } from '../_kit/tabs';
import BusinessGraphs from './BusinessGraphs';
import { contactSpans } from '../_kit/ContactLines';
import { lastCallLine, lastChatLine, type LastContact } from '../../../lib/lastContact';
import { hiringText, LocationLine, PanelFacts, type HiringTrade, type RecordCardSpec } from '../../../components/RecordCards';

/** CEO Businesses list — design C-Businesses.dc.html. */
interface Row {
  /** "My team" only: the agent who owned it has left (4 Dec 2026). */
  ownerLeft?: boolean;
  id: string;
  code: string;
  name: string;
  type: string | null;
  area: string | null;
  status: string;
  /** 5 Dec 2026: in "Team Lead check", whose check it waits for ("Waiting for the CEO's check"). */
  checkWaitingFor?: string | null;
  /** 18 Dec 2026: what is really happening, worked out on the server ("Visited · waiting for owner to sign"). */
  stage?: BusinessStage;
  noDocuments: boolean;
  accountAgent: string | null;
  openVacancies: number;
  openPositions: number;
  /** 18 Dec 2026: every live vacancy, open or still waiting for the owner or a check. */
  vacancies?: LiveVacancies;
  placements: number;
  feesPaidPaise: number;
  lastVisitAt: string | null;
  /** Owner, 20 Dec 2026 (cards): where the shop is and what it is hiring for. Older servers leave them out. */
  pincode?: string | null;
  city?: string | null;
  vacancyTrades?: HiringTrade[];
  /** Standard row (23 Dec 2026): the last call and last chat line; older servers leave it out. */
  lastContact?: LastContact | null;
}

/** Live vacancies of a row; an older answer without them counts the open ones only. */
function rowVacancies(r: Row): LiveVacancies {
  return r.vacancies ?? { count: r.openVacancies, positions: r.openPositions, open: r.openVacancies, waitingForOwner: 0, waitingForCheck: 0 };
}
interface Extra {
  byType: { name: string; count: number }[];
  byArea: { name: string; count: number }[];
  facets: { agents: { id: string; name: string }[]; areas: string[]; types: string[] };
}
interface Summary {
  active: number;
  signedThisMonth: number;
  noDocuments: number;
  hiredMoreThanOnce: number;
  flags: number;
  revisitsDueThisWeek: number;
  repeatPercent: number;
  withPlacements: number;
}

export default function BusinessesList() {
  const { api: base, ceo, sections, link, to } = useRecordsPortal();
  const [section, setSection] = useSection();
  const checkRequired = useBusinessCheckRequired();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState(useInitialParam('status'));
  const [agent, setAgent] = useState('');
  // Owner, 21 Dec 2026: pick one or several of the areas we have registered (with counts); the shop's own area.
  const [areas, setAreas] = useState<string[]>([]);
  const [type, setType] = useState('');
  const [period, setPeriod] = useState<ListPeriod>(useInitialPeriod());
  const q = useDebounced(search);
  const list = useCeoList<Row, Extra, Summary>(`${base}/businesses`, { search: q, status, agent, areas: areasParam(areas), type, ...rangeQuery(period), ...sectionQuery(sections, section) });
  const areaFacets = useAreaFacets(`${base}/businesses/areas`, sectionQuery(sections, section));
  const d = list.query.data;
  const s = d?.summary;
  const loading = list.query.isPending;
  /** A tile sets the Status filter to its own rows (click it again to show all). */
  const tile = (value: string) => () => setStatus((current) => (current === value ? '' : value));
  const flagsScreen = link('C-Audit-Flags') ?? link('MG-Flags');

  const appLabels = useAppLabels('business', (list.query.data?.rows ?? []).map((r) => r.id));
  const columns: Column<Row>[] = [
    // Not assigned: Assign comes first, so it is in reach on a phone without scrolling the table.
    ...(ceo ? [{ key: 'assign', header: '', cell: (r: Row) => <AssignButton kind="business" id={r.id} name={r.name} label="Assign" /> } satisfies Column<Row>] : []),
    ...(sections && section === 'unassigned'
      ? [{ key: 'assign', header: '', cell: (r: Row) => <AssignButton kind="business" id={r.id} name={r.name} /> } satisfies Column<Row>]
      : sections
        ? [{ key: 'left', header: '', cell: (r: Row) => <AgentLeftCell left={r.ownerLeft} kind="business" id={r.id} name={r.name} /> } satisfies Column<Row>]
        : []),
    { key: 'code', header: 'Code', cell: (r) => <span className="code">{r.code}</span>, csv: (r) => r.code },
    {
      key: 'name',
      header: 'Business',
      cell: (r) => (
        <div>
          <div style={{ fontWeight: 600 }}>
            {r.name}
            <AppSignupBadge label={appLabels.data?.[r.id]} />
          </div>
          <div className="ceo-cell-sub">{[businessTypeWords(r.type), r.area].filter((x) => x && x !== '—').join(' · ')}</div>
        </div>
      ),
      csv: (r) => r.name,
    },
    { key: 'agent', header: 'Account agent', cell: (r) => r.accountAgent ?? '—', csv: (r) => r.accountAgent, hideOnPhone: true },
    {
      key: 'status',
      header: 'Status',
      cell: (r) => {
        const stage = businessStageView(r.status, r.stage, r.checkWaitingFor);
        return (
          <span className="ceo-actions">
            <StatusPill tone={stage.tone}>{stage.label}</StatusPill>
            {r.noDocuments && <StatusPill tone="warn">No documents</StatusPill>}
          </span>
        );
      },
      csv: (r) => businessStageView(r.status, r.stage, r.checkWaitingFor).label,
    },
    {
      key: 'vac',
      header: 'Vacancies to fill now',
      cell: (r) => {
        const v = rowVacancies(r);
        const waiting = vacancyWaitingText(v);
        return (
          <div>
            <div>{vacancyCountText(v)}</div>
            {waiting && <div className="ceo-cell-sub">{waiting}</div>}
          </div>
        );
      },
      csv: (r) => [vacancyCountText(rowVacancies(r)), vacancyWaitingText(rowVacancies(r))].filter(Boolean).join(' · '),
    },
    { key: 'pl', header: 'Placements', cell: (r) => r.placements, csv: (r) => r.placements, hideOnPhone: true },
    // Money: the CEO only (a Manager's answer has no fee figures).
    ...(ceo ? [{ key: 'fees', header: 'Fees paid', cell: (r: Row) => formatINR(r.feesPaidPaise), csv: (r: Row) => r.feesPaidPaise / 100, align: 'right' as const }] : []),
    { key: 'visit', header: 'Last visit', cell: (r) => dateOrDash(r.lastVisitAt), csv: (r) => r.lastVisitAt, hideOnPhone: true },
    { key: 'more', header: '', cell: (r) => <DeleteProfileMenu kind="business" id={r.id} code={r.code} name={r.code} /> },
    { key: 'open', header: '', cell: (r) => <OpenLink to={to('PP-Business', { id: r.id })} /> },
  ];

  const assignAction = (r: Row) =>
    sections && section === 'unassigned' ? <AssignButton kind="business" id={r.id} name={r.name} /> : sections && r.ownerLeft ? <AgentLeftCell left={r.ownerLeft} kind="business" id={r.id} name={r.name} /> : undefined;
  const card = (r: Row): RecordCardSpec => {
    const stage = businessStageView(r.status, r.stage, r.checkWaitingFor);
    const v = rowVacancies(r);
    const waiting = vacancyWaitingText(v);
    const hiring = hiringText(r.vacancyTrades);
    const location = <LocationLine area={r.area} city={r.city} pincode={r.pincode} />;
    return {
      label: `${r.name}, ${r.code}`,
      title: r.name,
      badge: <AppSignupBadge label={appLabels.data?.[r.id]} />,
      sub: [businessTypeWords(r.type), r.code].filter((x) => x && x !== '—').join(' · '),
      location,
      status: { tone: stage.tone, label: stage.label },
      tags: r.noDocuments ? <StatusPill tone="warn">No documents</StatusPill> : undefined,
      lines: [
        <span key="h"><b>Hiring:</b> {hiring ?? 'nothing open'}</span>,
        v.count > 0 ? <span key="c" className="ceo-cell-sub">{[`${v.count} ${v.count === 1 ? 'vacancy' : 'vacancies'} · ${v.positions} people needed`, waiting].filter(Boolean).join(' · ')}</span> : null,
        ...contactSpans(r.lastContact),
      ],
      foot: [`Agent: ${r.accountAgent ?? 'not assigned'}`, r.lastVisitAt ? `Last visit ${dateOrDash(r.lastVisitAt)}` : null, `${r.placements} ${r.placements === 1 ? 'placement' : 'placements'}`, ceo ? `${formatINR(r.feesPaidPaise)} paid` : null].filter(Boolean).join(' · '),
      action: (
        <>
          {assignAction(r)}
          <DeleteProfileMenu kind="business" id={r.id} code={r.code} name={r.code} />
        </>
      ),
      panelTitle: `${r.name} · ${r.code}`,
      panel: (
        <PanelFacts
          rows={[
            ['Type', businessTypeWords(r.type)],
            ['Hiring', hiringText(r.vacancyTrades, { all: true }) ?? 'Nothing open'],
            ['Vacancies', v.count > 0 ? [vacancyCountText(v), waiting].filter(Boolean).join(' · ') : '—'],
            ['Account agent', r.accountAgent ?? 'Not assigned'],
            ['Last call', r.lastContact ? lastCallLine(r.lastContact).replace('Last call: ', '') : null],
            ['Last chat', r.lastContact ? lastChatLine(r.lastContact).replace('Last chat: ', '') : null],
            ['Last visit', dateOrDash(r.lastVisitAt)],
            ['Placements', r.placements],
            ...(ceo ? [['Fees paid', formatINR(r.feesPaidPaise)] as [string, string]] : []),
            ['Documents', r.noDocuments ? 'No documents' : null],
          ]}
        />
      ),
      fullPage: to('PP-Business', { id: r.id }),
    };
  };

  return (
    <div className="lb-page">
      <TopBar
        back={homeBack(link)}
        title="Businesses"
        actions={link('CA13-BusinessLead') ? <ButtonLink to={link('CA13-BusinessLead')!} variant="primary">+ Register business</ButtonLink> : undefined}
        subtitle={ceo ? 'Every business, its account agent, what it has paid and anything that needs a look.' : 'Your teams’ businesses, their account agents and anything that needs a look.'}
      />
      {ceo && <BusinessTabs />}
      {sections && <SectionSwitch value={section} onChange={setSection} noun="businesses" />}
      <BusinessGraphs api={base} ceo={ceo} sections={sections} section={section} />
      <StatGrid>
        <StatTile label="Verified businesses" counts={PEOPLE_COUNTS.bzVerified} value={s?.active ?? '—'} tone="royal" loading={loading} onClick={tile('verified')} active={status === 'verified'} />
        <StatTile label="Signed the agreement this month" counts={PEOPLE_COUNTS.bzSignedMonth} value={s?.signedThisMonth ?? '—'} tone="good" loading={loading} onClick={tile('signed_this_month')} active={status === 'signed_this_month'} />
        <StatTile label="No documents" counts={PEOPLE_COUNTS.bzNoDocuments} value={s?.noDocuments ?? '—'} tone="gold" loading={loading} onClick={tile('no_documents')} active={status === 'no_documents'} />
        <StatTile label="Hired more than once" counts={PEOPLE_COUNTS.bzHiredMore} value={s?.hiredMoreThanOnce ?? '—'} tone="cyan" loading={loading} />
        {/* 5 Dec (Manager browser test S19): bypass flags are the CEO's (AGENTS.md §7); no count for others. */}
        {ceo && <StatTile label="Bypass or pattern flags" counts={PEOPLE_COUNTS.bzFlags} value={s?.flags ?? '—'} tone="red" loading={loading} to={flagsScreen ?? undefined} />}
        <StatTile label="Shop revisits due this week" counts={PEOPLE_COUNTS.bzRevisits} value={s?.revisitsDueThisWeek ?? '—'} tone="orange" loading={loading} />
      </StatGrid>
      <FilterPanel>
        <SearchField value={search} onChange={setSearch} placeholder="Name, phone, GST or BZ- code" />
        <SelectFilter
          label="Status"
          value={status}
          onChange={setStatus}
          options={[
            { value: '', label: 'All' },
            { value: 'verified', label: 'Verified' },
            { value: 'signed_this_month', label: 'Signed the agreement this month' },
            // 27 Dec 2026: with the business check off nothing is filtered as waiting for a check.
            ...(checkRequired ? [{ value: 'tl_review', label: 'Waiting for a check' }] : []),
            { value: 'lead', label: 'Saved by phone · agreement not signed' },
            { value: 'no_documents', label: 'No documents' },
            { value: 'paused', label: 'Paused' },
            { value: 'rejected', label: 'Rejected' },
          ]}
        />
        <SelectFilter label="Account agent" value={agent} onChange={setAgent} options={[{ value: '', label: 'Everyone' }, ...(d?.facets.agents ?? []).map((a) => ({ value: a.id, label: a.name }))]} />
        <AreaPicker areas={areaFacets.data?.areas} value={areas} onChange={setAreas} />
        <SelectFilter label="Type" value={type} onChange={setType} options={[{ value: '', label: 'All types' }, ...(d?.facets.types ?? []).map((a) => ({ value: a, label: businessTypeWords(a) }))]} />
        <DateFilter label="Registered" value={period} onChange={setPeriod} />
      </FilterPanel>
      <PagedTable list={list} columns={columns} rowKey={(r) => r.id} caption="Businesses" download="businesses" onOpen={(r) => navigate(to('PP-Business', { id: r.id }))} card={card} />
      <div className="three-col">
        <Card title="By type">
          {(d?.byType ?? []).map((t) => (
            <div className="row" key={t.name} style={{ justifyContent: 'space-between' }}>
              <span>{businessTypeWords(t.name)}</span>
              <b>{t.count}</b>
            </div>
          ))}
        </Card>
        <Card title="By area">
          {(d?.byArea ?? []).map((t) => (
            <div className="row" key={t.name} style={{ justifyContent: 'space-between' }}>
              <span>{t.name}</span>
              <b>{t.count}</b>
            </div>
          ))}
        </Card>
        <Card title="Repeat customers">
          <div className="num-l">{s ? `${s.repeatPercent}%` : '—'}</div>
          <p className="ceo-sub">
            {s ? `${s.hiredMoreThanOnce} of ${s.withPlacements} businesses that hired through Laboura hired more than once.` : ''} Repeat hiring is the cheapest growth.
          </p>
        </Card>
      </div>
    </div>
  );
}
