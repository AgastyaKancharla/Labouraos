import { LinkTabs } from '../../../components/Tabs';
import { useScreenPath } from '../../../portals/PortalContext';

/**
 * Owner, 20 Dec 2026 ("what is the difference between vacancies and open vacancies"): one Vacancies page.
 * "To fill now" is the working board (jobs with a place left); "Every vacancy (register)" is the register (every status, Excel).
 * Both screens and their addresses stay; only this tab bar joins them. Not shown to call agents (board only).
 */
export function VacancyTabs() {
  const to = useScreenPath();
  return (
    <LinkTabs
      label="Vacancies"
      items={[
        { to: to('CA-Vacancies'), label: 'To fill now' },
        { to: to('C-Vacancies'), label: 'Every vacancy (register)' },
      ]}
    />
  );
}
