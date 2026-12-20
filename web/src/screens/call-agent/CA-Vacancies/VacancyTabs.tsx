import { LinkTabs } from '../../../components/Tabs';
import { useScreenPath } from '../../../portals/PortalContext';

/**
 * Owner, 20 Dec 2026 ("what is the difference between vacancies and open vacancies"): one Vacancies page.
 * "Open now" is the working board (jobs with a place left); "All vacancies" is the register (every status, Excel).
 * Both screens and their addresses stay; only this tab bar joins them. Not shown to call agents (board only).
 */
export function VacancyTabs() {
  const to = useScreenPath();
  return (
    <LinkTabs
      label="Vacancies"
      items={[
        { to: to('CA-Vacancies'), label: 'Open now' },
        { to: to('C-Vacancies'), label: 'All vacancies' },
      ]}
    />
  );
}
