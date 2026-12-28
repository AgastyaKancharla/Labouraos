import { useT } from '../../../i18n/I18nProvider';
import { formatDayMonthIST, formatTimeIST, hhmmTo12h, hoursTextTo12h } from '../../../lib/format/date';
import { VACANCY_EXTRAS, WEEKLY_OFF } from '../../call-agent/_registration/options';
import { FIT_TAG, byFit, distanceLine, jobName, payLine, personPay } from './fit';
import { useDeskRole } from './parts';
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
export function FitLines({ fits, travelKm, first }: { fits: PersonFit[]; travelKm: number | null; /** The vacancy being asked about: listed first. */ first?: string }) {
  const { showPay } = useDeskRole();
  const ordered = [...fits].sort((a, b) => Number(b.vacancyId === first) - Number(a.vacancyId === first) || byFit(a, b));
  return (
    <ul className="md-fits" aria-label="Jobs that fit">
      {ordered.map((f) => {
        const d = distanceLine(f, travelKm);
        const pay = payLine(f, showPay);
        return (
          <li key={f.vacancyId}>
            <span><b>{f.business.name}</b>{jobName(f) ? ` · ${jobName(f)}` : ''}{f.area ? ` · ${f.area}` : ''} <span className={`md-pill md-${FIT_TAG[f.label].tone}`}>{FIT_TAG[f.label].text}</span></span>
            <span><span className={`md-t-${d.tone}`}>{d.text}</span> · <span className={`md-t-${pay.tone}`}>{pay.text}</span></span>
          </li>
        );
      })}
    </ul>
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
