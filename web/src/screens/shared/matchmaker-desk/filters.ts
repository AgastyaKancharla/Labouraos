import { salaryBandsOf } from '../../../components/filter-box/suggest';
import type { DeskPerson, WorkVacancyInfo } from './types';

export interface Filters {
  search: string;
  areas: string[];
  /** Lower case. */
  languages: string[];
  salary: string[];
  business: string;
  closeToRefund: boolean;
  withinTravel: boolean;
  payFits: boolean;
  fee: '' | 'paid' | 'not';
  signed: '' | 'yes' | 'no';
  paid499: '' | 'yes' | 'no';
  called: '' | 'call_back_due' | 'never_called' | 'tried' | 'called';
  hits: '' | 'yes' | 'no';
  handledBy: string;
  mine: boolean;
  sort: 'best' | 'nearest' | 'newest';
}
export const NO_FILTERS: Filters = { search: '', areas: [], languages: [], salary: [], business: '', closeToRefund: false, withinTravel: false, payFits: false, fee: '', signed: '', paid499: '', called: '', hits: '', handledBy: '', mine: false, sort: 'best' };

export const matchesText = (search: string, ...parts: Array<string | null | undefined>) => {
  const q = search.trim().toLowerCase();
  return !q || parts.some((p) => p?.toLowerCase().includes(q));
};

/** The salary band of what he asks for at the least, as on the Job Seekers page. */
export const wantedBands = (p: DeskPerson) => salaryBandsOf(p.minSalaryPaise, p.minSalaryPaise, p.salaryPeriod);

export function filterPeople(people: DeskPerson[], vacancies: WorkVacancyInfo[], f: Filters, refundBusinessIds: ReadonlySet<string>, myName: string): DeskPerson[] {
  const byId = new Map(vacancies.map((v) => [v.id, v]));
  return people.filter((p) => {
    const fits = p.fits;
    const known = fits.flatMap((x) => byId.get(x.vacancyId) ?? []);
    return (
      matchesText(f.search, p.name, p.code, ...fits.flatMap((x) => [x.business.name, x.business.code, x.vacancyCode])) &&
      (f.areas.length === 0 || f.areas.some((a) => a.toLowerCase() === (p.area ?? '').toLowerCase())) &&
      (f.languages.length === 0 || (p.languages ?? []).some((l) => f.languages.includes(l.toLowerCase()))) &&
      (f.salary.length === 0 || wantedBands(p).some((b) => f.salary.includes(b))) &&
      (!f.business || fits.some((x) => x.business.id === f.business)) &&
      (!f.closeToRefund || fits.some((x) => refundBusinessIds.has(x.business.id))) &&
      (!f.withinTravel || fits.some((x) => x.withinTravel === true)) &&
      (!f.payFits || fits.some((x) => x.payGapPaise === 0)) &&
      (!f.fee || (f.fee === 'paid') === p.paid99) &&
      (!f.signed || known.some((v) => v.signed === (f.signed === 'yes'))) &&
      (!f.paid499 || known.some((v) => v.paid499 === (f.paid499 === 'yes'))) &&
      (!f.called || p.call.state === f.called) &&
      (!f.hits || (f.hits === 'yes') === Boolean(p.hits)) &&
      (!f.handledBy || p.registeredBy === f.handledBy) &&
      (!f.mine || p.registeredBy === myName || p.call.by === myName)
    );
  });
}
