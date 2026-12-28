import { useBusinessCheckRequired } from '../../../lib/api/serverFeatures';
import { lastContactLines } from '../../../lib/lastContact';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, ButtonLink } from '../../../components/Button';
import { EmptyState, ErrorState } from '../../../components/ErrorState';
import { SelectField, TextField } from '../../../components/fields';
import { Modal } from '../../../components/Modal';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { useT, type Translate } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { formatDayMonthIST, hoursTextTo12h } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import { usePortal, useScreenPath } from '../../../portals/PortalContext';
import { salaryRange } from '../_lib/format';
import { OTHER_BUSINESS_TYPE, businessTypeLabel } from '../_registration/businessTypes';
import { VACANCY_EXTRAS, WEEKLY_OFF } from '../_registration/options';
import { useVacancyBoard, type BoardVacancy } from './api';
import { useAddToCall } from '../../../phone/addToCall';
import { VacancyTabs } from './VacancyTabs';
import { EditVacancy } from './EditVacancy';
import { CloseJobMenu } from './CloseJobMenu';
import { VacancyWorkCard } from '../../shared/VacancyWorkCard/VacancyWorkCard';
import '../_lib/console.css';
import './vacancies.css';

const PAGE = 50;
const PAGE_MAX = 200;
const SEARCH_DEBOUNCE_MS = 300;

/**
 * Vacancies (owner, 18 Dec 2026): "In agent console they need to see the available vacancies so they can finalise in one
 * call … there is a vacancy already with this company in Jayanagar, this much they are paying." Every open vacancy that
 * still has a place left, newest first, as cards readable on a laptop: the trade, the area, the salary big; places left,
 * shift and the business under them; whether profiles can be sent to the business now. Filters: trade and area (type to
 * search), a search box, "only where profiles can be sent". A card opens the vacancy in a panel with the rest of its
 * details and "Book interview" for a job seeker (the usual CA06 booking, which checks the job suits him).
 * Data: GET /call-work/vacancies. ?person=JS-… fills in the job seeker for booking.
 *
 * The same screen is "Open vacancies" in the Team Lead and CEO portals (owner, 18 Dec 2026): the server scopes the list
 * (a Team Lead his team's, the CEO all); there the panel links to the vacancy and business pages and has no booking.
 */
export default function VacancyBoardScreen() {
  const t = useT();
  const portal = usePortal();
  const to = useScreenPath();
  const callAgent = portal.key === 'call-agent';
  const [params] = useSearchParams();
  const person = params.get('person') ?? '';
  const [trade, setTrade] = useState('');
  const [area, setArea] = useState('');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [ready, setReady] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState<BoardVacancy | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  // A new filter starts from the first page again.
  useEffect(() => setLimit(PAGE), [trade, area, q, ready]);

  const board = useVacancyBoard({ trade, area, q, ready, limit });
  const data = board.data;
  const filtered = Boolean(trade || area || q || ready);
  const tradeOptions = useMemo(() => (data?.filters.trades ?? []).map((v) => ({ value: v, label: v })), [data?.filters.trades]);
  const areaOptions = useMemo(() => (data?.filters.areas ?? []).map((v) => ({ value: v, label: v })), [data?.filters.areas]);

  return (
    <div className="lb-page lb-ca lb-vb">
      <TopBar icon="vacancies" iconTone="royal" title={t(callAgent ? 'screen.CA-Vacancies' : 'nav.vacancies')} subtitle={t('vb.subtitle')} actions={!callAgent && portal.screens.some((sc) => sc.id === 'CA09-AddVacancy') ? <ButtonLink to={to('CA09-AddVacancy')} variant="primary">+ {t('wa.addVacancy')}</ButtonLink> : undefined} />
      {!callAgent && <VacancyTabs />}

      <section className="card lb-vb-filters">
        <SelectField label={t('vb.filter.trade')} value={trade} onChange={setTrade} options={tradeOptions} placeholder={t('vb.filter.allTrades')} searchable />
        <SelectField label={t('vb.filter.area')} value={area} onChange={setArea} options={areaOptions} placeholder={t('vb.filter.allAreas')} searchable />
        <TextField label={t('vb.filter.search')} type="search" value={text} onChange={setText} placeholder={t('vb.filter.searchPlaceholder')} maxLength={64} />
        <div className="lb-vb-filters__end">
          <label className="lb-vb-check">
            <input type="checkbox" checked={ready} onChange={(e) => setReady(e.target.checked)} /> {t('vb.filter.ready')}
          </label>
          {filtered && (
            <button
              type="button"
              className="lb-ca-link"
              onClick={() => {
                setTrade('');
                setArea('');
                setText('');
                setQ('');
                setReady(false);
              }}
            >
              {t('vb.filter.clear')}
            </button>
          )}
        </div>
      </section>

      {board.error && <ErrorState error={board.error} onRetry={() => void board.refetch()} />}
      {!data && !board.error && <SkeletonCard height={320} />}
      {data && (
        <>
          <p className="sub lb-vb-count" role="status" data-testid="vb-count">
            {data.total === 1 ? t('vb.countOne') : t('vb.count', { count: data.total })}
          </p>
          {data.rows.length === 0 && <EmptyState emoji="🔎" title={filtered ? t('vb.noneFiltered') : t('vb.none')} />}
          <ul className="lb-vb-grid" aria-label={t('screen.CA-Vacancies')}>
            {data.rows.map((v) => (
              <li key={v.id}>
                <VacancyCard v={v} onOpen={() => setOpen(v)} />
              </li>
            ))}
          </ul>
          {data.total > data.rows.length && limit < PAGE_MAX && (
            <div className="lb-vb-more">
              <Button variant="secondary" onClick={() => setLimit((l) => Math.min(PAGE_MAX, l + PAGE))} disabled={board.isFetching}>
                {t('vb.more')}
              </Button>
            </div>
          )}
        </>
      )}
      <VacancyPanel v={open} lane={data?.lane ?? null} person={person} callAgent={callAgent} onClose={() => setOpen(null)} />
    </div>
  );
}

function salaryText(v: BoardVacancy, t: Translate): string {
  const min = v.salaryMinPaise;
  const max = v.salaryMaxPaise;
  if (min === null && max === null) return t('vb.salary.none');
  const amount = min !== null && max !== null ? salaryRange(min, max) : formatINR((min ?? max)!);
  return t(v.salaryPeriod === 'daily' ? 'vb.salary.day' : 'vb.salary.month', { amount });
}

function openingsText(v: BoardVacancy, t: Translate): string {
  return v.openingsLeft === 1 ? t('vb.openingsOne') : t('vb.openings', { count: v.openingsLeft });
}

function daysOpenText(v: BoardVacancy, t: Translate): string {
  if (v.daysOpen <= 0) return t('vb.daysOpenToday');
  return v.daysOpen === 1 ? t('vb.daysOpenOne') : t('vb.daysOpen', { days: v.daysOpen });
}

function weeklyOffText(day: string, t: Translate): string {
  const found = WEEKLY_OFF.find((d) => d.value === day.toLowerCase());
  return found ? t(found.label) : day;
}

function extrasText(extras: string[], t: Translate): string {
  return extras.map((x) => {
    const found = VACANCY_EXTRAS.find((e) => e.value === x);
    return found ? t(found.label) : x;
  }).join(', ');
}

function needsText(v: BoardVacancy, t: Translate): string {
  return [
    v.genderRequirement === 'male' || v.genderRequirement === 'female' ? t(`vb.gender.${v.genderRequirement}` as MessageKey) : null,
    v.experienceRequiredYears === null ? null : v.experienceRequiredYears > 0 ? t('vb.experience', { years: v.experienceRequiredYears }) : t('vb.experienceNone'),
  ].filter(Boolean).join(' · ');
}

function profilesTag(v: BoardVacancy, t: Translate, checkRequired: boolean) {
  if (v.savedOnCall) return <span className="tag ta" data-testid="vb-saved-on-call">{t('vb.savedOnCall')}</span>;
  return v.profiles.canSend
    ? <span className="tag tg">{t('vb.profiles.ready')}</span>
    // 27 Dec 2026: with no business check, what blocks an unchecked business is its unsigned agreement (or a "no" from staff).
    : <span className="tag ta">{t(!checkRequired && (v.profiles.blockedReason ?? 'not_verified') === 'not_verified' ? 'vb.profiles.not_signed' : (`vb.profiles.${v.profiles.blockedReason ?? 'not_verified'}` as MessageKey))}</span>;
}

function typeText(v: BoardVacancy): string {
  return v.business.businessType && v.business.businessType !== OTHER_BUSINESS_TYPE ? businessTypeLabel(v.business.businessType) : '';
}

function VacancyCard({ v, onOpen }: { v: BoardVacancy; onOpen: () => void }) {
  const checkRequired = useBusinessCheckRequired();
  const t = useT();
  const place = [v.area, v.pincode ? t('vb.pin', { pin: v.pincode }) : null].filter(Boolean).join(' · ');
  const needs = needsText(v, t);
  return (
    <button type="button" className="card lb-vb-card" onClick={onOpen} data-testid="vb-card" aria-label={`${v.roleTitle ?? v.trade}, ${v.area ?? ''}, ${v.business.name}. ${t('vb.open')}`}>
      <span className="lb-vb-card__top">
        <span className="lb-vb-card__trade">{v.roleTitle ?? v.trade}</span>
        <span className="tag tb">{openingsText(v, t)}</span>
      </span>
      {v.roleTitle && v.roleTitle !== v.trade && <span className="sub">{v.trade}</span>}
      <span className="lb-vb-card__area">{place || '—'}</span>
      <span className="lb-vb-card__salary">{salaryText(v, t)}</span>
      <span className="sub">
        {[v.shift ? t('vb.shift', { shift: v.shift }) : null, v.weeklyOff ? t('vb.weeklyOff', { day: weeklyOffText(v.weeklyOff, t) }) : null].filter(Boolean).join(' · ')}
      </span>
      {(needs || v.extras.length > 0) && <span className="sub">{[needs, extrasText(v.extras, t)].filter(Boolean).join(' · ')}</span>}
      <span className="lb-vb-card__biz">
        <b>{v.business.name}</b> <span className="sub">{[v.business.code, typeText(v)].filter(Boolean).join(' · ')}</span>
      </span>
      {v.progress && (
        <span className="lb-vb-card__progress" data-testid="vb-progress">
          {[
            v.progress.fit !== null ? t('vb.progress.fit', { n: v.progress.fit }) : null,
            t('vb.progress.shown', { n: v.progress.shown }),
            t(v.progress.interviews === 1 ? 'vb.progress.interviewOne' : 'vb.progress.interviews', { n: v.progress.interviews }),
            t('vb.progress.filled', { n: v.progress.filled, of: v.headcount }),
          ].filter(Boolean).join(' · ')}
        </span>
      )}
      <span className="lb-vb-card__foot">
        {profilesTag(v, t, checkRequired)}
        <span className="sub">{daysOpenText(v, t)}</span>
      </span>
    </button>
  );
}

export function VacancyPanel({ v, lane, person, callAgent, onClose }: { v: BoardVacancy | null; lane: string | null; person: string; callAgent: boolean; onClose: () => void }) {
  const checkRequired = useBusinessCheckRequired();
  const t = useT();
  const to = useScreenPath();
  const navigate = useNavigate();
  const [code, setCode] = useState(person);
  useEffect(() => setCode(person), [person, v?.id]);
  // Owner, 19 Dec 2026: during a call with a job seeker, add this vacancy's business so all three talk.
  const addToCall = useAddToCall();
  const portal = usePortal();
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState<null | 'confirm_again' | 'saved'>(null);
  useEffect(() => {
    setEditing(false);
    setSaved(null);
  }, [v?.id]);
  if (!v) return null;
  const rows: Array<[MessageKey, string | null]> = [
    ['vb.panel.salary', salaryText(v, t)],
    ['vb.panel.openings', t('vb.panel.openingsValue', { left: v.openingsLeft, total: v.headcount })],
    ['vb.panel.shift', v.shift],
    ['vb.panel.hours', v.workingHours ? hoursTextTo12h(v.workingHours) : null],
    ['vb.panel.weeklyOff', v.weeklyOff ? weeklyOffText(v.weeklyOff, t) : null],
    ['vb.panel.needs', needsText(v, t) || null],
    ['vb.panel.extras', v.extras.length ? extrasText(v.extras, t) : null],
    ['vb.panel.start', v.startDate ? formatDayMonthIST(v.startDate) : null],
    ['vb.panel.interview', v.interviewType === 'walk_in' || v.interviewType === 'scheduled' ? t(`vb.panel.interview.${v.interviewType}` as MessageKey) : null],
    ['vb.panel.added', `${formatDayMonthIST(v.createdAt)} · ${daysOpenText(v, t)}`],
    ['vb.panel.agreement', t(v.profiles.agreementSigned ? 'vb.panel.agreementSigned' : 'vb.panel.agreementNotSigned')],
    ['vb.panel.firstHire', t(`vb.panel.firstHire.${v.profiles.firstHire}` as MessageKey)],
  ];
  const book = (e: FormEvent) => {
    e.preventDefault();
    const ref = code.trim().toUpperCase();
    if (!ref) return;
    navigate(`${to('CA06-BookInterview')}?person=${encodeURIComponent(ref)}&vacancy=${encodeURIComponent(v.id)}`);
  };
  const place = [v.area, v.pincode ? t('vb.pin', { pin: v.pincode }) : null].filter(Boolean).join(' · ');
  return (
    <Modal open onClose={onClose} width={600} title={t('vb.panel.title', { trade: v.roleTitle ?? v.trade, area: v.area ?? v.city })}>
      <div className="lb-vb-panel" data-testid="vb-panel">
        <p className="sub">{[v.code, place].filter(Boolean).join(' · ')}</p>
        <div className="lb-vb-panel__biz">
          <div>
            <div className="sub">{t('vb.panel.business')}</div>
            <b>{v.business.name}</b>
            <div className="sub">{[v.business.code, typeText(v), v.branchName].filter(Boolean).join(' · ')}</div>
            {lastContactLines(v.lastContact).map((line, i) => <div key={i} className="sub" data-testid="last-contact-line">{line}</div>)}
          </div>
          <span className="lb-vb-panel__links">
            {/* Team Lead and CEO: their own vacancy and business pages; the call agent: the business profile (CA04). */}
            {!callAgent && <ButtonLink variant="secondary" to={to('C-Vacancy', { id: v.id })}>{t('vb.panel.openVacancy')}</ButtonLink>}
            <ButtonLink variant="secondary" to={to('PP-Business', { id: callAgent ? v.business.code : v.business.id })}>{t('vb.panel.openBusiness')}</ButtonLink>
          </span>
        </div>
        <p className="sub lb-vb-panel__note">{t('vb.panel.hideName')}</p>
        {addToCall.canAdd && (
          <div className="lb-vb-panel__call" data-testid="vb-add-to-call">
            <Button
              variant="primary"
              disabled={addToCall.busy}
              onClick={() => {
                void addToCall.add({ subjectType: 'business', subjectId: v.business.id, vacancyId: v.id }).then((ringing) => {
                  // The Call page has "Join all three".
                  if (ringing && portal.screens.some((s) => s.id === 'CA19-Call')) navigate(to('CA19-Call'));
                });
              }}
            >
              {t('vb.addToCall')}
            </Button>
            <span className="sub">{t('vb.addToCallHint')}</span>
            {addToCall.error && <p className="lb-error" role="alert">{addToCall.error}</p>}
          </div>
        )}
        <dl className="lb-vb-dl">
          <div className="lb-vb-dl__row">
            <dt>{t('vb.panel.profiles')}</dt>
            <dd>{profilesTag(v, t, checkRequired)}</dd>
          </div>
          {rows.filter(([, value]) => value).map(([label, value]) => (
            <div key={label} className="lb-vb-dl__row">
              <dt>{t(label)}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {callAgent && (
          <div className="lb-vb-panel__edit">
            {saved && (
              <p className="ok" role="status" data-testid="vb-edit-saved">
                {saved === 'confirm_again' ? 'Saved. The owner must confirm the new details again by OTP: the vacancy waits for him until then.' : 'Saved.'}
              </p>
            )}
            {editing ? (
              <EditVacancy v={v} onDone={(again) => { setEditing(false); setSaved(again ? 'confirm_again' : 'saved'); }} />
            ) : (
              <Button variant="secondary" onClick={() => setEditing(true)}>Change this vacancy</Button>
            )}
            {/* The board lists only jobs that are open or saved on a call. */}
            <CloseJobMenu id={v.id} status={v.savedOnCall ? 'draft' : 'open'} name={v.code} onClosed={onClose} />
          </div>
        )}
        {/* Owner, 26 Dec 2026: the vacancy work card: owner buttons, payment in words, and the people who fit with Call, WhatsApp and Result. */}
        <section className="lb-vb-panel__people" aria-label="People who fit this vacancy">
          <h3 className="h3">People who fit</h3>
          <VacancyWorkCard vacancyId={v.id} portalKey={portal.key} compactHeader />
        </section>
        {!callAgent ? null : lane === 'matchmaker' ? (
          <p className="sub">{t('vb.book.matchmaker')}</p>
        ) : (
          <form className="lb-vb-book" onSubmit={book} aria-label={t('vb.book.title')}>
            <h3 className="h3">{t('vb.book.title')}</h3>
            {!v.profiles.canSend && <p className="warn" role="status">{t('vb.book.blocked')}</p>}
            <TextField label={t('vb.book.code')} value={code} onChange={setCode} hint={t('vb.book.hint')} placeholder="JS-00001" maxLength={40} disabled={!v.profiles.canSend} />
            <Button variant="primary" type="submit" disabled={!v.profiles.canSend || !code.trim()}>{t('vb.book.go')}</Button>
          </form>
        )}
      </div>
    </Modal>
  );
}
