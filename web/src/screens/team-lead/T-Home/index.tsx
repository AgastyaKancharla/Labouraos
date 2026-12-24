import { Link } from 'react-router-dom';
import { Card } from '../../../components/Card';
import { EmptyState, ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { useAuth } from '../../../auth/AuthProvider';
import { istPartOfDay } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { ActNow } from '../_kit/ActNow';
import { firstName, useTeam } from '../_kit/api';
import { FloorCard } from '../_kit/FloorCard';
import { useTodayBoard } from '../_kit/todayBoard';

/**
 * Today — the Team Lead's home (Team Lead redesign, owner 21 Dec 2026: "the team leader dashboard is not useful,
 * everything is clumsy"). Three bands in the order a Team Lead works: what must I act on now, what is each agent
 * doing, are we on target this week. One request (`GET /team-lead/today-board`) instead of sixteen.
 *
 * The headline is this week's scorecard points (the agents' cards added up). The old month plan is not shown to the
 * Team Lead; it stays with the Manager and the CEO. No rupee amount is on this page. Stacked cards, no sideways table.
 */
export default function TeamLeadToday() {
  const to = useScreenPath();
  const now = useNow(1000);
  const { session } = useAuth();
  const team = useTeam();
  const board = useTodayBoard();
  const b = board.data;
  const teamName = b?.teamName ?? team.data?.teamName ?? 'Your team';
  const manager = team.data?.manager;
  const week = b?.week;

  return (
    <div className="lb-page">
      <TopBar
        eyebrow={`Team Lead · ${teamName}${manager ? ` · reports to ${manager.name} (Manager)` : ''}`}
        title={`Good ${istPartOfDay(now)}, ${firstName(session?.staff.name)}`}
        subtitle="What needs you now, what each agent is doing, and this week's points."
      />

      {board.error && !b ? (
        <ErrorState error={board.error} onRetry={() => void board.refetch()} />
      ) : !b ? (
        <>
          <SkeletonCard height={120} />
          <SkeletonCard height={220} />
        </>
      ) : (
        <>
          <ActNow board={b} />

          <Card title="The floor" aside={<span className="tl-sub">Updates every 10 seconds</span>}>
            {b.floor.length === 0 ? (
              <EmptyState title="Nobody reports to you yet.">Your Manager or the CEO adds people to your team.</EmptyState>
            ) : (
              <div className="tl-floor">
                {b.floor.map((card) => (
                  <FloorCard key={card.staff.id} card={card} now={now} />
                ))}
              </div>
            )}
          </Card>

          <Card title="The week" aside={<Link to={to('T-Team')}>Open scorecards</Link>}>
            {week && week.agents > 0 ? (
              <p className="tl-week">
                Team this week: <b>{week.points}</b>
                {week.pointsTarget !== null ? ` of ${week.pointsTarget} points` : ' points'} · {week.green} green, {week.amber} amber, {week.red} red
                {week.measureOnly > 0 ? `, ${week.measureOnly} measure only` : ''}
                {week.labels.length ? ` (${week.labels.join(', ')})` : ''}
              </p>
            ) : (
              <p className="tl-sub">No call agents in your team yet, so there are no points to show.</p>
            )}
            {b.morningShare && (
              <p className="tl-sub" style={{ fontSize: 13 }}>
                Overnight: {b.morningShare.chats} {b.morningShare.chats === 1 ? 'chat' : 'chats'} and {b.morningShare.missedCalls} missed {b.morningShare.missedCalls === 1 ? 'call' : 'calls'} shared out.
                {b.morningShare.byAgent.length > 0 && ` Shared: ${b.morningShare.byAgent.map((a) => `${firstName(a.name)} ${a.chats + a.missedCalls}`).join(', ')}.`} Still waiting: {b.morningShare.stillWaiting}.
              </p>
            )}
            <p className="tl-note">
              A chat turns red here after {b.rules.chatRedMinutes} working minutes and a missed call after {b.rules.missedCallRedMinutes}. Your bell for a waiting chat rings at {b.rules.teamLeadBellMinutes} minutes.
            </p>
          </Card>
        </>
      )}
    </div>
  );
}
