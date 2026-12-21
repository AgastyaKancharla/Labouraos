import { useQuery } from '@tanstack/react-query';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { TopBar } from '../../../components/TopBar';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { formatTimeIST } from '../../../lib/format/date';

/** GET /inbox/board: counts only (no phone numbers, no customer names, no rupees). */
export interface FloodBoard {
  generatedAt: string;
  cap: number;
  chats: { waiting: number; unassigned: number; oldestWaitingSince: string | null; oldestWaitMinutes: number | null };
  missedCalls: {
    peopleWaiting: number;
    rings: number;
    neverCalledBack: number;
    answeredByChat: number;
    unassigned: number;
    oldestWaitingSince: string | null;
    oldestWaitMinutes: number | null;
  };
  inBothLists: number;
  unassigned: number;
  agents: Array<{ id: string; code: string; name: string; chatsWaiting: number; missedCallsWaiting: number; holds: number; overCap: boolean }>;
}

export const floodBoardKey = ['inbox', 'board'] as const;

/**
 * Flood board v0 (21 Dec 2026): what waits, for how long and who holds how many, for the Team Lead (own team), the Manager
 * (own tree) and the CEO (everyone). The server decides the scope and caches the numbers for 30 seconds.
 */
export default function FloodBoardScreen() {
  const t = useT();
  const board = useQuery({
    queryKey: floodBoardKey,
    queryFn: () => api.get<FloodBoard>('/inbox/board'),
    refetchInterval: 30_000,
  });
  const b = board.data;
  const wait = (minutes: number | null) => {
    if (minutes === null) return t('flood.none');
    if (minutes < 60) return t('flood.minutes', { n: minutes });
    return t('flood.hours', { h: Math.floor(minutes / 60), m: minutes % 60 });
  };

  return (
    <div className="lb-page">
      <TopBar title={t('screen.IN-FloodBoard')} subtitle={b ? t('flood.updated', { time: formatTimeIST(b.generatedAt) }) : undefined} />
      {board.error && <ErrorState error={board.error} onRetry={() => void board.refetch()} />}
      {!b && !board.error && <SkeletonCard height={240} />}
      {b && (
        <>
          <StatGrid>
            <StatTile label={t('flood.chatsWaiting')} value={b.chats.waiting} tone="royal" />
            <StatTile label={t('flood.missedWaiting')} value={b.missedCalls.neverCalledBack} tone="gold" detail={t('flood.rings') + ': ' + b.missedCalls.rings} />
            <StatTile label={t('flood.inBoth')} value={b.inBothLists} tone="violet" />
            <StatTile label={t('flood.unassigned')} value={b.unassigned} tone={b.unassigned > 0 ? 'red' : 'good'} />
            <StatTile label={t('flood.oldestChat')} value={wait(b.chats.oldestWaitMinutes)} tone="orange" />
            <StatTile label={t('flood.oldestMissed')} value={wait(b.missedCalls.oldestWaitMinutes)} tone="orange" />
            <StatTile label={t('flood.answeredByChat')} value={b.missedCalls.answeredByChat} tone="cyan" />
          </StatGrid>
          <section className="card" aria-label={t('flood.agents')} style={{ marginTop: 12, overflowX: 'auto' }}>
            <h2 className="h2">{t('flood.agents')}</h2>
            <p className="sub">{t('flood.agentHint', { cap: b.cap })}</p>
            {b.agents.length === 0 ? (
              <p className="sub">{t('flood.noAgents')}</p>
            ) : (
              <table className="lb-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th scope="col">{t('flood.agent')}</th>
                    <th scope="col">{t('flood.agentChats')}</th>
                    <th scope="col">{t('flood.agentMissed')}</th>
                    <th scope="col">{t('flood.agentHolds')}</th>
                  </tr>
                </thead>
                <tbody>
                  {b.agents.map((a) => (
                    <tr key={a.id}>
                      <td>{a.code} {a.name}</td>
                      <td>{a.chatsWaiting}</td>
                      <td>{a.missedCallsWaiting}</td>
                      <td>
                        <strong style={a.overCap ? { color: 'var(--tomato)' } : undefined}>{a.holds}</strong>
                        {a.overCap && <span className="sub"> · {t('flood.overCap', { cap: b.cap })}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}
    </div>
  );
}
