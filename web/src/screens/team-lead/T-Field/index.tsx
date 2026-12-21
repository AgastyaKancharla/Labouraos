import { Link } from 'react-router-dom';
import { Card } from '../../../components/Card';
import { EmptyState, ErrorState } from '../../../components/ErrorState';
import { EmbeddedScreen, TopBar } from '../../../components/TopBar';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { FloorCard } from '../_kit/FloorCard';
import { useTodayBoard } from '../_kit/todayBoard';
import TeamLeadVisits from '../T-Visits';
import TeamLeadWork from '../T-Work';

/**
 * Field (Team Lead redesign, owner 21 Dec 2026): the field agents' day in one place. Today by agent (visits, first
 * visit, proof flagged), visits to assign and planned, hand over a field agent's work, shortage tasks and "Move a
 * business". The lists are the ones from the old Visit proof and Work list pages, unchanged inside. Field agents are
 * measure only: there is no target form and no day plan here (owner: decide after two weeks of field data).
 */
export default function TeamLeadField() {
  const to = useScreenPath();
  const now = useNow(1000);
  const board = useTodayBoard();
  const agents = (board.data?.floor ?? []).filter((c) => c.kind === 'field_agent');
  return (
    <div className="lb-page">
      <TopBar title="Field" subtitle="Your field agents today, visits to give out, and work to hand over or move." showSearch={false} />
      <Card title="Today by agent" aside={<Link to={`${to('T-Approvals')}?tab=visit-proof`}>Check visit proof</Link>}>
        {board.error && !board.data ? (
          <ErrorState error={board.error} onRetry={() => void board.refetch()} compact />
        ) : agents.length === 0 ? (
          <EmptyState title={board.isPending ? 'Loading…' : 'No field agents report to you yet.'} />
        ) : (
          <div className="tl-floor">
            {agents.map((card) => (
              <FloorCard key={card.staff.id} card={card} now={now} />
            ))}
          </div>
        )}
      </Card>
      <EmbeddedScreen>
        <div className="tl-embedded">
          <TeamLeadVisits show="assign" />
          <TeamLeadWork show="field" />
        </div>
      </EmbeddedScreen>
      <p className="tl-note">
        People who asked for a visit in the Laboura app are under <Link to={to('T-AppSignups')}>App sign-ups</Link>.
      </p>
    </div>
  );
}
