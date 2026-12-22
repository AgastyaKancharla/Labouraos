import { LinkTabs } from '../../../components/Tabs';
import { useEmbedded } from '../../../components/TopBar';
import { useScreenPath } from '../../../portals/PortalContext';

export function AttendanceTabs() {
  const to = useScreenPath();
  // Inside the Team page (21 Dec 2026) the host page has the tabs; the live board is the Today page.
  if (useEmbedded()) return null;
  return (
    <LinkTabs
      label="Attendance"
      items={[
        { to: to('T-Attendance'), label: 'Today', end: true },
        { to: to('T-Attendance-Live'), label: 'Live board' },
      ]}
    />
  );
}
