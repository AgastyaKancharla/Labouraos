import { Link } from 'react-router-dom';
import { usePortal, useScreenPath } from '../../../../portals/PortalContext';
import { ManualLinkButton } from '../../manual-link/ManualLink';
import { Box } from '../kit/Box';
import { StepRow, type Step, type StepTone } from '../kit/StepRow';
import type { BusinessProfile, ProfileVacancy, VacancyStep } from './api';
import { BLOCKER_WORDS, VACANCY_STATE, dayMonth, humanize, salary, when } from './words';

const enc = encodeURIComponent;
/** Saved and not closed or filled: the server's rule for a manual link. */
const LINKABLE = ['open', 'draft', 'awaiting_confirmation', 'pending_tl_check'];
const TITLES: Record<VacancyStep['key'], string> = { confirmed: 'Confirmed', fits: 'People who fit', offered: 'Offered', interview: 'Interview', selected: 'Selected', fee_paid: 'Fee paid', joined: 'Joined' };
const TONES: Record<VacancyStep['state'], StepTone> = { done: 'ok', waiting: 'wt', blocked: 'bad', none: 'no' };

function stepsOf(v: ProfileVacancy): Step[] {
  return v.steps.map((s) => ({
    key: s.key,
    title: TITLES[s.key],
    tone: TONES[s.state],
    text:
      s.key === 'fits' ? (v.jobSeekers.total ? `${v.jobSeekers.total} of ours · ${v.jobSeekers.paid} paid` : 'none of ours yet')
        : [s.count ? String(s.count) : null, s.at ? dayMonth(s.at) : null].filter(Boolean).join(' · ') || (s.state === 'none' ? '—' : ''),
  }));
}

/** Vacancies with their people, interviews and joining, seven steps each. Edit, close and joining live on their own pages. */
export function Vacancies({ profile: p }: { profile: BusinessProfile }) {
  const portal = usePortal();
  const to = useScreenPath();
  const has = (id: string) => portal.screens.some((s) => s.id === id);
  const add = has('CA09-AddVacancy') ? `${to('CA09-AddVacancy')}?business=${enc(p.header.code)}` : null;
  return (
    <Box id="vacancies" title="Vacancies · people · interviews · joining" height="h-reach" testId="vacancies" aside={add ? <Link className="b pr" to={add}>+ Add vacancy</Link> : undefined}>
      {p.vacancies.length === 0 && <p className="s">No vacancies yet.</p>}
      {p.vacancies.map((v) => {
        const state = VACANCY_STATE[v.state];
        return (
          <div key={v.id} data-testid={`vacancy-${v.code}`} style={{ borderBottom: '1px solid #f0f3f9', paddingBottom: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div className="hd">
              <div>
                <b>{v.code} · {v.roleTitle ?? v.trade}</b>{' '}
                <span className="s">· needs {v.headcount} · {salary(v.salaryMinPaise, v.salaryMaxPaise, v.salaryPeriod)}</span>
              </div>
              <span className={`p ${state.tone}`}>{state.text} · {v.filled} of {v.headcount} filled</span>
            </div>
            <StepRow steps={stepsOf(v)} label={`${v.code} steps`} />
            {v.accessBlocker && v.state !== 'filled' && <p className="s red">{BLOCKER_WORDS[v.accessBlocker] ?? humanize(v.accessBlocker)}</p>}
            {v.interviews.map((i) => (
              <div className="kvr" key={i.id}>
                <span>{i.jobSeeker.name} · {i.jobSeeker.code}</span>
                <span className="s">{when(i.slotStartsAt)} · {humanize(i.result ?? i.status)}</span>
              </div>
            ))}
            {v.placements.map((pl) => (
              <div className="kvr" key={pl.id}>
                <span>{pl.jobSeeker.name} · {pl.code} · {pl.paid ? 'fee paid' : 'fee not paid'}</span>
                <span className="s">
                  {pl.joinedDate ? `Joined ${dayMonth(pl.joinedDate)}` : pl.joiningDate ? `Joining ${dayMonth(pl.joiningDate)}` : humanize(pl.status)}
                  {has('C-Placement') && <> · <Link className="lnk" to={to('C-Placement', { id: pl.id })}>Joining, worker left</Link></>}
                </span>
              </div>
            ))}
            <div className="row-btns">
              {v.state !== 'filled' && LINKABLE.includes(v.status) && (
                <ManualLinkButton vacancy={{ id: v.id, label: `${p.header.name} · ${v.roleTitle ?? v.trade}` }} label="🔗 Link a job seeker" className="b" />
              )}
              {has('CA-Matches') && v.state !== 'filled' && (
                <Link className="b pr" to={to('CA-Matches')}>{v.jobSeekers.total ? 'Show people who fit' : 'Find people'}</Link>
              )}
              {has('C-Vacancy') && <Link className="b" to={to('C-Vacancy', { id: v.id })}>Open · edit or close</Link>}
              {!has('C-Vacancy') && v.status === 'draft' && add && <Link className="b" to={`${to('CA09-AddVacancy')}?draft=${enc(v.id)}`}>Finish vacancy</Link>}
            </div>
          </div>
        );
      })}
    </Box>
  );
}

export function Placed({ profile: p }: { profile: BusinessProfile }) {
  return (
    <Box title="Staff we placed here" height="h-jobs" testId="placed" aside={<span className="p gy">{p.placed.length}</span>}>
      {p.placed.length === 0 && <p className="s">Nobody placed yet.</p>}
      {p.placed.map((x) => (
        <div className="kvr" key={x.placementId}>
          <span>{x.jobSeeker.name} · {x.jobSeeker.code} · {x.trade}</span>
          <span className="s">
            Joined {dayMonth(x.joinedDate)} · {x.hasGuarantee ? `guarantee ${x.guaranteeDaysLeft} days left · replacements ${x.replacementsUsed} of ${x.replacementsMax}` : 'no guarantee'}
          </span>
        </div>
      ))}
    </Box>
  );
}
