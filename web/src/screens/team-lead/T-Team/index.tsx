import { Link } from 'react-router-dom';
import { Card } from '../../../components/Card';
import { TopBar } from '../../../components/TopBar';
import { useScreenPath } from '../../../portals/PortalContext';
import { TeamScorecards } from '../../../scorecards/Scorecards';
import { TabbedPage, type PageTab } from '../_kit/TabbedPage';
import TeamLeadAgents from '../T-Agents';
import TeamLeadAttendance from '../T-Attendance';
import TeamLeadLeave from '../T-Leave';
import TeamLeadWork from '../T-Work';

/**
 * Team (Team Lead redesign, owner 21 Dec 2026): the people and how they are doing, in tabs. Scorecard (call agents,
 * the same table as the Scorecards page), People (one row per agent, tap for the agent's page), Open work (what the
 * team holds: stuck registrations, follow-ups, interviews), Field (field agents, measure only: the old month-target
 * form is not shown to the Team Lead any more) and Attendance (today, who is off, leave left).
 */
type Key = 'scorecard' | 'people' | 'work' | 'field' | 'attendance';

export default function TeamLeadTeam() {
  const to = useScreenPath();
  const tabs: PageTab<Key>[] = [
    {
      key: 'scorecard',
      label: 'Scorecard',
      render: () => (
        <>
          <TeamScorecards title="Call agent scorecards" only="call_agent" />
          <p className="tl-note">
            The targets are set by the CEO. <Link to={to('C-ScorecardTargets')}>See the targets</Link>
          </p>
        </>
      ),
    },
    { key: 'people', label: 'People', render: () => <TeamLeadAgents /> },
    { key: 'work', label: 'Open work', render: () => <TeamLeadWork show="office" /> },
    {
      key: 'field',
      label: 'Field',
      render: () => (
        <>
          <TeamScorecards title="Field agents" only="field" />
          <Card title="Field agents are measure only">
            <p className="tl-sub">There is no target for field agents yet, so nothing is set here. Their numbers are counted every month and shown above. Visits, proof and hand-over are on the Field page.</p>
            <Link className="tl-link" to={to('T-Field')}>
              Open the Field page
            </Link>
          </Card>
        </>
      ),
    },
    {
      key: 'attendance',
      label: 'Attendance',
      render: () => (
        <>
          <TeamLeadAttendance />
          <TeamLeadLeave />
        </>
      ),
    },
  ];
  return (
    <div className="lb-page">
      <TopBar title="Team" subtitle="Your agents: points this week, what each one holds, and who is at work." showSearch={false} />
      <TabbedPage tabs={tabs} fallback="scorecard" label="Team" />
    </div>
  );
}
