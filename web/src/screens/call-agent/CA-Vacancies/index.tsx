import { usePortal } from '../../../portals/PortalContext';
import VacancyBoardScreen from './Board';
import CallAgentVacancies from './CallAgentVacancies';
import CeoVacancies from '../../ceo/C-Vacancies/CeoVacancies';

/**
 * "Vacancies" (owner, 28 Dec 2026): the call agent console and the CEO console have the new pages. The Team Lead (and the
 * Manager) keep the board of 18 Dec (`Board.tsx`) unchanged. The CEO's sidebar item opens this address, so it shows the
 * same page as the CEO's `vacancies` address.
 */
export default function Vacancies() {
  const portal = usePortal();
  if (portal.key === 'call-agent') return <CallAgentVacancies />;
  if (portal.key === 'ceo') return <CeoVacancies />;
  return <VacancyBoardScreen />;
}
