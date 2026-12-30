import { useState } from 'react';
import { formatMobile } from '../../../lib/format/phone';
import { useT } from '../../../i18n/I18nProvider';
import { formatDayMonthIST, formatTimeIST, hhmmTo12h, hoursTextTo12h } from '../../../lib/format/date';
import { VACANCY_EXTRAS, WEEKLY_OFF } from '../../call-agent/_registration/options';
import { FIT_TAG, byFit, distanceLine, jobName, payLine, personPay } from './fit';
import { BusinessName, Hints, useDeskRole } from './parts';
import type { Badge } from './fit';
import type { PersonFit, PersonFacts, VacancyWork } from './types';

/** The job seeker's own kinds of work, under the name. */
export function Trades({ list }: { list?: string[] }) {
  return list?.length ? <span className="md-trades">{list.join(', ')}</span> : null;
}

const GENDER: Record<string, string> = { male: 'Man', female: 'Woman' };

/** The main facts of one job seeker, the same on every desk card (owner, 28 Dec 2026). What is not recorded is left out. */
export function PersonDetails({ p, children }: { p: PersonFacts; children?: React.ReactNode }) {
  const { showPay } = useDeskRole();
  const years = p.experienceYears;
  const gender = p.gender ? GENDER[p.gender.toLowerCase()] ?? p.gender : null;
  return (
    <div className="md-facts sub">
      {/* Plain words, not a tel: link: that would ring from his own SIM, unrecorded and past do-not-call. The Call button is the way. */}
      {p.phone && <span>📱 <b>{formatMobile(p.phone.replace(/^\+91/, ''))}</b></span>}
      <span>🏠 {p.area ?? 'area not set'}{p.travelKm !== null && p.travelKm !== undefined ? ` · goes up to ${p.travelKm} km` : ''}</span>
      {showPay && p.minSalaryPaise ? <span>💰 wants {personPay(p.minSalaryPaise, p.maxSalaryPaise)}</span> : null}
      {years !== null && years !== undefined && <span>🧰 {years > 0 ? `${years} ${years === 1 ? 'year' : 'years'} experience` : 'Fresher'}</span>}
      {p.languages?.length ? <span>🗣 {p.languages.join(', ')}</span> : null}
      {gender && <span>Gender: {gender}</span>}
      {p.consent === 'done' && <span>Consent done</span>}
      {p.lastCallAt && <span>📞 Last call {formatDayMonthIST(p.lastCallAt)} {formatTimeIST(p.lastCallAt)}{p.lastCallBy ? ` by ${p.lastCallBy}` : ''}</span>}
      {children}
    </div>
  );
}

/** One line for every job that fits, best first: business · kind of work · area, then distance and pay. */
export function FitLines({ fits, travelKm, label = 'Jobs that fit' }: { fits: PersonFit[]; travelKm: number | null; label?: string }) {
  const { showPay } = useDeskRole();
  const ordered = [...fits].sort(byFit);
  return (
    <ul className="md-fits" aria-label={label}>
      {ordered.map((f) => {
        const d = distanceLine(f, travelKm);
        const pay = payLine(f, showPay);
        return (
          <li key={f.vacancyId}>
            <span><b><BusinessName business={f.business} /></b>{jobName(f) ? ` · ${jobName(f)}` : ''}{f.area ? ` · ${f.area}` : ''} <span className={`md-pill md-${FIT_TAG[f.label].tone}`}>{FIT_TAG[f.label].text}</span></span>
            <span><span className={`md-t-${d.tone}`}>{d.text}</span> · <span className={`md-t-${pay.tone}`}>{pay.text}</span></span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The jobs that fit, closed until pressed (owner, 29 Dec 2026: "too much text, too colourful"): one line says how many, a press
 * opens every job and what to say. On tab 2 the job being asked about stays in sight; the others are inside.
 */
export function JobsFold({ fits, travelKm, first, hints = [] }: { fits: PersonFit[]; travelKm: number | null; first?: string; hints?: Badge[] }) {
  const [open, setOpen] = useState(false);
  const asked = first ? fits.filter((f) => f.vacancyId === first) : [];
  const rest = first ? fits.filter((f) => f.vacancyId !== first) : fits;
  const full = rest.filter((f) => f.label === 'full').length;
  const toSay = hints.some((h) => h.hint);
  const words = rest.length === 0 ? 'What to say' : `${rest.length} ${first ? 'other ' : ''}${rest.length === 1 ? 'job fits' : 'jobs fit'}${full ? ` · ${full} full match` : ''}`;
  return (
    <>
      {asked.length > 0 && <FitLines fits={asked} travelKm={travelKm} label="The job asked about" />}
      {(rest.length > 0 || toSay) && (
        <button type="button" className="md-fold" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <span>{words}</span>
          <span aria-hidden="true">{open ? '▴' : '▾'}</span>
        </button>
      )}
      {open && rest.length > 0 && <FitLines fits={rest} travelKm={travelKm} />}
      {open && <Hints list={hints} />}
    </>
  );
}

/** Working hours, weekly off and food or stay of a vacancy, in words. */
export function useWorkWords() {
  const t = useT();
  const word = (list: typeof WEEKLY_OFF, value: string) => {
    const found = list.find((x) => x.value === value.toLowerCase());
    return found ? t(found.label) : value;
  };
  return (v: VacancyWork) => {
    const times = v.shiftStartTime && v.shiftEndTime ? `${hhmmTo12h(v.shiftStartTime)} – ${hhmmTo12h(v.shiftEndTime)}` : v.workingHours ? hoursTextTo12h(v.workingHours) : '';
    return {
      hours: times || null,
      weeklyOff: v.weeklyOff ? word(WEEKLY_OFF, v.weeklyOff) : null,
      foodStay: (v.extras ?? []).filter((x) => x === 'food' || x === 'accommodation').map((x) => word(VACANCY_EXTRAS, x)).join(', ') || null,
    };
  };
}
