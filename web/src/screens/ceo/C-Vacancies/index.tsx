import { usePortal } from '../../../portals/PortalContext';
import CeoVacancies from './CeoVacancies';
import VacanciesRegister from './Register';

/** The CEO has the Vacancies page of 28 Dec 2026; the Manager and Team Lead keep the register unchanged. */
export default function Vacancies() {
  return usePortal().key === 'ceo' ? <CeoVacancies /> : <VacanciesRegister />;
}
