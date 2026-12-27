import { useState } from 'react';
import { formatDays } from '../../../lib/format/date';
import { Link, useNavigate } from 'react-router-dom';
import { Card } from '../../../components/Card';
import type { Column } from '../../../components/DataTable';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { PEOPLE_COUNTS } from '../../../i18n/tileWords';
import { StatusPill, type StatusTone } from '../../../components/Badge';
import { TopBar } from '../../../components/TopBar';
import { ButtonLink } from '../../../components/Button';
import { formatINR } from '../../../lib/format/money';
import { homeBack, useInitialParam, useInitialPeriod, useRecordsPortal } from '../_kit/records';
import { SectionSwitch, sectionQuery, useSection } from '../_kit/assign';
import { DateFilter, FilterPanel, HBar, Kv, OpenLink, PagedTable, SearchField, SelectFilter, facetOptions, humanize, rangeQuery, useCeoList, useDebounced, type ListPeriod } from '../_kit/kit';
import { VACANCY_STATUS } from '../_kit/labels';
import { VacancyTabs } from '../../call-agent/CA-Vacancies/VacancyTabs';
import { contactSpans } from '../_kit/ContactLines';
import { lastCallLine, lastChatLine, type LastContact } from '../../../lib/lastContact';
import { LocationLine, PanelFacts, type RecordCardSpec } from '../../../components/RecordCards';

/** CEO Vacancies list — design C-Vacancies.dc.html. */
interface Row {
  id: string;
  code: string;
  trade: string;
  role: string;
  headcount: number;
  /** 4 Dec 2026: openings filled (fee paid, worker still in the seat). */
  filled?: number;
  business: { id: string; name: string; locality: string | null };
  area: string | null;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  belowLegalMinimum: boolean;
  /** The owner was told and ticked (below the minimum only warns, 1 Dec). */
  ownerToldMinimumWage?: boolean;
  replacement: boolean;
  openDays: number;
  matches: number;
  shown: number;
  interviews: number;
  status: string;
  /** Standard row (23 Dec 2026): the business's last call and last chat line; older servers leave it out. */
  lastContact?: LastContact | null;
}
interface Extra {
  whyOpen: { shortTrades: string[]; slowOwners: string[]; slowOwnerCount: number };
  timeToFillByTrade: { trade: string; days: number }[];
  facets: { trades: string[]; areas: string[] };
}
interface Summary {
  open: number;
  openPositions: number;
  openOver15Days: number;
  replacements: number;
  averageDaysToFill: number | null;
  fillRatePercent: number;
  belowLegalMinimum: number;
}

function salaryRange(min: number | null, max: number | null): string {
  if (min === null && max === null) return '—';
  if (min !== null && max !== null) return `${formatINR(min)}–${formatINR(max).replace('₹', '')}`;
  return formatINR((min ?? max) as number);
}

/** The status in words for a card's status line (the same rules as the table's pill). */
function statusView(r: Row): { label: string; tone: StatusTone } {
  if (r.status === 'open' && r.openDays > 15) return { label: `Open · ${r.openDays} days (over 15)`, tone: 'crit' };
  if (r.status === 'open' && r.replacement) return { label: 'Open · replacement', tone: 'warn' };
  const st = VACANCY_STATUS[r.status];
  return { label: `${st?.label ?? humanize(r.status)}${r.status === 'open' ? ` · ${r.openDays === 1 ? '1 day' : `${r.openDays} days`}` : ''}`, tone: st?.tone ?? 'muted' };
}

function statusPill(r: Row) {
  if (r.status === 'open' && r.openDays > 15) return <StatusPill tone="crit">Over 15 days open</StatusPill>;
  if (r.status === 'open' && r.replacement) return <StatusPill tone="warn">Replacement</StatusPill>;
  const s = VACANCY_STATUS[r.status];
  return <StatusPill tone={s?.tone ?? 'muted'}>{s?.label ?? humanize(r.status)}</StatusPill>;
}

export default function VacanciesList() {
  const { api: base, sections, link, to } = useRecordsPortal();
  const [section, setSection] = useSection();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  // "All" by default (owner, testing 16 Nov): nothing is hidden until a filter or tile is chosen.
  const [status, setStatus] = useState(useInitialParam('status'));
  const [trade, setTrade] = useState('');
  const [area, setArea] = useState('');
  const [age, setAge] = useState('');
  const [period, setPeriod] = useState<ListPeriod>(useInitialPeriod());
  const q = useDebounced(search);
  const list = useCeoList<Row, Extra, Summary>(`${base}/vacancies`, { search: q, status: status || 'all', trade, area, age, ...rangeQuery(period), ...sectionQuery(sections, section) });
  const d = list.query.data;
  const s = d?.summary;
  const loading = list.query.isPending;
  /** A tile sets the filters to its own rows (click it again to show all). */
  const tileKey = `${status}|${age}`;
  const tile = (nextStatus: string, nextAge = '') => () => {
    const same = tileKey === `${nextStatus}|${nextAge}`;
    setStatus(same ? '' : nextStatus);
    setAge(same ? '' : nextAge);
  };
  const maxDays = Math.max(1, ...(d?.timeToFillByTrade ?? []).map((t) => t.days));

  const columns: Column<Row>[] = [
    { key: 'code', header: 'Code', cell: (r) => <span className="code">{r.code}</span>, csv: (r) => r.code },
    {
      key: 'vacancy',
      header: 'Vacancy',
      cell: (r) => (
        <div>
          <div style={{ fontWeight: 600 }}>
            {r.role}
            {r.headcount > 1 ? ` × ${r.headcount}` : ''}
            {r.filled ? <span className="ceo-cell-sub">{` · ${r.filled} of ${r.headcount} filled`}</span> : null}
          </div>
          <div className="ceo-cell-sub">
            {r.business.name}
            {r.area ? ` · ${r.area}` : ''}
          </div>
        </div>
      ),
      csv: (r) => `${r.role} x${r.headcount} · ${r.business.name}`,
    },
    { key: 'salary', header: 'Salary / month', cell: (r) => salaryRange(r.salaryMinPaise, r.salaryMaxPaise), csv: (r) => salaryRange(r.salaryMinPaise, r.salaryMaxPaise), hideOnPhone: true },
    {
      key: 'wage',
      header: 'Wage check',
      // Below the legal minimum only warns; the owner ticks that he was told (1 Dec), so such a vacancy can be live (B7).
      cell: (r) => (r.belowLegalMinimum ? <StatusPill tone="warn">{r.ownerToldMinimumWage ? 'Below legal min · owner told' : 'Below legal min'}</StatusPill> : '—'),
      csv: (r) => (r.belowLegalMinimum ? (r.ownerToldMinimumWage ? 'Below legal minimum (owner told)' : 'Below legal minimum') : ''),
      hideOnPhone: true,
    },
    { key: 'open', header: 'Open for', cell: (r) => (r.openDays === 1 ? '1 day' : `${r.openDays} days`), csv: (r) => (r.openDays === 1 ? '1 day' : `${r.openDays} days`) },
    { key: 'matches', header: 'Matches', cell: (r) => r.matches, csv: (r) => r.matches, hideOnPhone: true },
    { key: 'shown', header: 'Shown', cell: (r) => r.shown, csv: (r) => r.shown, hideOnPhone: true },
    { key: 'interviews', header: 'Interviews', cell: (r) => r.interviews, csv: (r) => r.interviews, hideOnPhone: true },
    { key: 'status', header: 'Status', cell: statusPill, csv: (r) => VACANCY_STATUS[r.status]?.label ?? r.status },
    { key: 'go', header: '', cell: (r) => <OpenLink to={to('C-Vacancy', { id: r.id })} /> },
  ];

  const funnel = (r: Row) => `In trade ${r.matches} → Shown ${r.shown} → Interviews ${r.interviews} → Filled ${r.filled ?? 0} of ${r.headcount}`;
  const card = (r: Row): RecordCardSpec => {
    const st = statusView(r);
    return {
      label: `${r.role}, ${r.business.name}, ${r.code}`,
      title: `${r.role}${r.headcount > 1 ? ` × ${r.headcount}` : ''}`,
      sub: `${r.business.name} · ${r.code}`,
      location: <LocationLine area={r.area ?? r.business.locality} />,
      status: { tone: st.tone, label: st.label },
      tags: r.belowLegalMinimum ? <StatusPill tone="warn">{r.ownerToldMinimumWage ? 'Below legal min · owner told' : 'Below legal min'}</StatusPill> : undefined,
      lines: [<span key="s">{salaryRange(r.salaryMinPaise, r.salaryMaxPaise)} a month</span>, <span key="f" className="ceo-cell-sub">{funnel(r)}</span>, ...contactSpans(r.lastContact)],
      // Outside the card's own click area: the business page (the person to call about this vacancy).
      action: <Link className="btn bs" to={to('PP-Business', { id: r.business.id })} data-testid="vacancy-business-link">{r.business.name} →</Link>,
      panelTitle: `${r.role} · ${r.code}`,
      panel: (
        <PanelFacts
          rows={[
            ['Business', r.business.name],
            ['Business last call', r.lastContact ? lastCallLine(r.lastContact).replace('Last call: ', '') : null],
            ['Business last chat', r.lastContact ? lastChatLine(r.lastContact).replace('Last chat: ', '') : null],
            ['People needed', `${r.filled ?? 0} of ${r.headcount} filled`],
            ['Salary', `${salaryRange(r.salaryMinPaise, r.salaryMaxPaise)} a month`],
            ['Open for', r.openDays === 1 ? '1 day' : `${r.openDays} days`],
            ['Progress', funnel(r)],
            ['Wage check', r.belowLegalMinimum ? (r.ownerToldMinimumWage ? 'Below legal minimum · owner told' : 'Below legal minimum') : 'OK'],
            ['Replacement', r.replacement ? 'Yes' : null],
          ]}
        />
      ),
      fullPage: to('C-Vacancy', { id: r.id }),
    };
  };

  return (
    <div className="lb-page">
      <TopBar back={homeBack(link)} actions={link('CA09-AddVacancy') ? <ButtonLink to={link('CA09-AddVacancy')!} variant="primary">+ Add vacancy</ButtonLink> : undefined} title="Vacancies" subtitle="Every job, how long it has been open and how close it is to being filled." />
      <VacancyTabs />
      {sections && <SectionSwitch value={section} onChange={setSection} noun="vacancies" />}
      <StatGrid>
        <StatTile label={`To fill now · ${s?.openPositions ?? 0} people needed`} counts={PEOPLE_COUNTS.vcToFillNow} value={s?.open ?? '—'} tone="gold" loading={loading} onClick={tile('open')} active={tileKey === 'open|'} />
        <StatTile label="To fill now for more than 15 days" counts={PEOPLE_COUNTS.vcOver15} value={s?.openOver15Days ?? '—'} tone="orange" loading={loading} onClick={tile('open', 'over_15')} active={tileKey === 'open|over_15'} />
        <StatTile label="Replacements" counts={PEOPLE_COUNTS.vcReplacements} value={s?.replacements ?? '—'} tone="royal" loading={loading} onClick={tile('replacement')} active={tileKey === 'replacement|'} />
        <StatTile label="Average time to fill" counts={PEOPLE_COUNTS.vcAverageFill} value={s?.averageDaysToFill !== null && s?.averageDaysToFill !== undefined ? formatDays(s.averageDaysToFill) : '—'} tone="cyan" loading={loading} />
        <StatTile label="Vacancies filled of those that ended (this month)" counts={PEOPLE_COUNTS.vcFillRate} value={s ? `${s.fillRatePercent}%` : '—'} tone="good" loading={loading} />
        <StatTile label="Below legal minimum wage" counts={PEOPLE_COUNTS.vcBelowMin} value={s?.belowLegalMinimum ?? '—'} tone="red" loading={loading} onClick={tile('below_minimum')} active={tileKey === 'below_minimum|'} />
      </StatGrid>
      <FilterPanel>
        <SearchField value={search} onChange={setSearch} placeholder="Business, trade or VC- code" />
        <SelectFilter
          label="Status"
          value={status}
          onChange={setStatus}
          options={[
            { value: '', label: 'All' },
            { value: 'open', label: 'Open' },
            { value: 'replacement', label: 'Open replacements' },
            { value: 'below_minimum', label: 'Open, below legal minimum wage' },
            { value: 'filled', label: 'Filled' },
            { value: 'closed', label: 'Closed' },
            { value: 'draft', label: 'Draft / waiting for the owner' },
          ]}
        />
        <SelectFilter label="Trade" value={trade} onChange={setTrade} options={facetOptions('All trades', d?.facets.trades)} />
        <SelectFilter label="Area" value={area} onChange={setArea} options={facetOptions('All areas', d?.facets.areas)} />
        <SelectFilter
          label="Age"
          value={age}
          onChange={setAge}
          options={[
            { value: '', label: 'Any' },
            { value: 'over_15', label: 'Over 15 days' },
          ]}
        />
        <DateFilter label="Added" value={period} onChange={setPeriod} />
      </FilterPanel>
      <PagedTable
        list={list}
        columns={columns}
        rowKey={(r) => r.id}
        caption="Vacancies"
        download="vacancies"
        onOpen={(r) => navigate(to('C-Vacancy', { id: r.id }))}
        card={card}
        note="Matches = active job seekers in the same trade; the matching page narrows them by distance, salary and shift."
      />
      <div className="two-col">
        <Card title="Why vacancies stay open">
          <Kv
            rows={[
              ['Not enough candidates in the trade', d?.whyOpen.shortTrades.length ? d.whyOpen.shortTrades.join(', ') : 'None'],
              ['Below legal minimum wage', s ? `${s.belowLegalMinimum} vacancies` : '—'],
              ['Owner slow to record results', d?.whyOpen.slowOwnerCount ? `${d.whyOpen.slowOwnerCount} business${d.whyOpen.slowOwnerCount > 1 ? 'es' : ''} · ${d.whyOpen.slowOwners.join(', ')}` : 'None'],
            ]}
          />
        </Card>
        <Card title="Time to fill by trade" aside="this month">
          {(d?.timeToFillByTrade ?? []).map((t) => (
            <HBar key={t.trade} label={t.trade} value={t.days} max={maxDays} right={`${t.days} days`} warm={t.days > 10} name="Days to fill" meaning="Days from when the vacancy was confirmed until all its people joined, for vacancies filled this month." />
          ))}
          {d && d.timeToFillByTrade.length === 0 && <p className="ceo-sub">No vacancies filled this month yet.</p>}
        </Card>
      </div>
    </div>
  );
}
