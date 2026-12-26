import '../_lib/console.css';
import { Link, useSearchParams } from 'react-router-dom';
import { EmptyState, ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { isSearchable, resultPath, useSearch, type SearchRow, type SearchType } from '../../../lib/search/searchApi';
import { usePortal } from '../../../portals/PortalContext';
import { screenPath } from '../../../portals';
import { AppSignupBadge, useAppLabels, type AppLabel } from '../../shared/AppSignupBadge';
import { useAuth } from '../../../auth/AuthProvider';
import { ReportWorkerLeft } from '../../../claims/WorkerLeft';
import { DeleteProfileMenu } from '../../../components/DeleteProfile/DeleteProfile';

/** Who may report that a placed worker left from here (field agents do it in Laboura Field). */
const REPORTS_WORKER_LEFT = ['call_agent', 'team_lead', 'manager', 'ceo'];

/**
 * Search — design CA16-Search, used by every staff portal. Finds anyone by
 * name, mobile (full or last 4 digits) or ID (JS-, BZ-, RF-, VC-, PL-),
 * scoped by the server to what the role may see. Phone numbers stay masked.
 * No result offers to register the person (in the call agent console). An
 * active placement offers "Report worker left" (the replacement claim) to the
 * call agent, Team Lead, Manager and CEO.
 */
const TABS: Array<'all' | SearchType> = ['all', 'job_seeker', 'business', 'referral', 'vacancy', 'placement'];

export default function Search() {
  const t = useT();
  const portal = usePortal();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const tab = (params.get('type') as SearchType | null) ?? null;
  const search = useSearch(q, tab);
  const counts = search.data?.counts;
  const rows = search.data?.results ?? [];
  const labels = {
    job_seeker: useAppLabels('job_seeker', rows.filter((r) => r.type === 'job_seeker').map((r) => r.id)).data,
    business: useAppLabels('business', rows.filter((r) => r.type === 'business').map((r) => r.id)).data,
    referral: useAppLabels('referral', rows.filter((r) => r.type === 'referral').map((r) => r.id)).data,
  } as Partial<Record<string, Record<string, AppLabel> | undefined>>;
  const can = (id: string) => portal.screens.some((s) => s.id === id);
  const register = [
    can('CA08-Register') && { id: 'CA08-Register', label: 'ca.search.registerSeeker' as MessageKey },
    can('CA13-BusinessLead') && { id: 'CA13-BusinessLead', label: 'ca.search.registerBusiness' as MessageKey },
    can('CA15-RegisterReferral') && { id: 'CA15-RegisterReferral', label: 'ca.search.registerReferral' as MessageKey },
  ].filter(Boolean) as Array<{ id: string; label: MessageKey }>;

  const setTab = (next: 'all' | SearchType) => {
    const p = new URLSearchParams(params);
    if (next === 'all') p.delete('type');
    else p.set('type', next);
    setParams(p, { replace: true });
  };

  return (
    <div className="lb-page lb-ca">
      <TopBar icon="jobSeekers" iconTone="navy" title={q ? t('ca.search.titleFor', { q }) : t('screen.CA16-Search')} />
      {!isSearchable(q) && <EmptyState emoji="🔎" title={t('ca.search.typeMore')}>{t('ca.search.help')}</EmptyState>}
      {search.error && <ErrorState error={search.error} onRetry={() => void search.refetch()} />}
      {isSearchable(q) && search.isLoading && <SkeletonCard height={220} />}
      {search.data && counts && (
        <>
          <div role="tablist" aria-label={t('ca.search.tabs')} style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {TABS.filter((k) => k === 'all' || k === 'job_seeker' || k === 'business' || k === 'referral' || counts[k] > 0).map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={(tab ?? 'all') === k}
                className={`tag ${(tab ?? 'all') === k ? 'tb' : 'tn'} lb-ca-chip`}
                onClick={() => setTab(k)}
              >
                {t(`ca.search.tab.${k}` as MessageKey, { count: counts[k] })}
              </button>
            ))}
          </div>
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {search.data.results.length === 0 && <p className="sub">{t('ca.search.none', { q })}</p>}
            {search.data.results.map((row) => (
              <ResultRow key={`${row.type}-${row.id}`} row={row} to={resultPath(portal, row)} appLabel={labels[row.type]?.[row.id]} />
            ))}
          </div>
          {register.length > 0 && (
            <div className="card" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span className="sub">{search.data.results.length ? t('ca.search.notRight') : t('ca.search.register')}</span>
              {register.map((r) => (
                <Link key={r.id} className="btn bs lb-btn" style={{ minHeight: 36, padding: '6px 12px' }} to={screenPath(portal, r.id)}>
                  {t(r.label)}
                </Link>
              ))}
            </div>
          )}
          <p className="sub">{t('ca.search.help')}</p>
        </>
      )}
    </div>
  );
}

/** A stored code ("tea_coffee_stall", "confirmed") in words ("Tea coffee stall", "Confirmed"); other text as it is (B16, 5 Dec). */
function words(value: string | null | undefined): string {
  if (!value) return '';
  if (!/^[a-z0-9_]+$/.test(value)) return value;
  const s = value.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function ResultRow({ row, to, appLabel }: { row: SearchRow; to: string | null; appLabel?: AppLabel }) {
  const t = useT();
  const sub = [t(`ca.search.type.${row.type}` as MessageKey), row.code, row.maskedPhone, words(row.trade), row.locality].filter(Boolean).join(' · ');
  let tag = words(row.status);
  if (row.type === 'business') {
    const waitingForOwner = Number(row.extra.vacanciesWaitingForOwner ?? 0);
    const waitingForCheck = Number(row.extra.vacanciesWaitingForCheck ?? 0);
    tag = [
      words(row.status),
      t('ca.search.openVacancies', { count: Number(row.extra.openVacancies ?? 0) }),
      // 18 Dec 2026 (owner): a vacancy still waiting for the owner's yes is not "0 vacancies".
      waitingForOwner ? t('ca.search.waitingOwner', { count: waitingForOwner }) : null,
      waitingForCheck ? t('ca.search.waitingCheck', { count: waitingForCheck }) : null,
    ].filter(Boolean).join(' · ');
  }
  if (row.type === 'referral') tag = t('ca.ref.referred', { referred: Number(row.extra.referred ?? 0), joined: Number(row.extra.joined ?? 0) });
  const body = (
    <>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="nm">
          {row.name}
          <AppSignupBadge label={appLabel} />
        </div>
        <div className="sub">{sub}</div>
      </div>
      {tag && <span className="tag tn">{tag.replace(/_/g, ' ')}</span>}
    </>
  );
  const role = useAuth().session?.staff.role ?? '';
  const row_ = to ? (
    <Link className="qc" to={to} style={{ flex: 1, minWidth: 0 }}>
      {body}
    </Link>
  ) : (
    <div className="qc" style={{ flex: 1, minWidth: 0 }}>
      {body}
    </div>
  );
  // 26 Dec 2026: a job seeker or a business can be deleted (CEO, Manager) or asked about (agents); nobody else sees the menu.
  if ((row.type === 'job_seeker' || row.type === 'business') && row.code) {
    return (
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        {row_}
        <DeleteProfileMenu kind={row.type} id={row.id} code={row.code} name={row.code} />
      </div>
    );
  }
  if (row.type !== 'placement' || row.status !== 'active' || !REPORTS_WORKER_LEFT.includes(role)) return row_;
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
      {row_}
      <ReportWorkerLeft placementId={row.id} workerName={row.name.split(' · ')[0]} variant="secondary" />
    </div>
  );
}
