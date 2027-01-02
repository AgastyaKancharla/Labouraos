import { usePortal } from '../../../portals/PortalContext';
import { MatchmakerDesk } from '../../shared/matchmaker-desk/MatchmakerDesk';
import LegacyMatches from './LegacyMatches';

/**
 * Matches. Owner, 28 Dec 2026 (5:04 AM): the new matchmaker desk is for the call agent console and the CEO's Command Center
 * first. The Team Lead and Manager consoles keep the earlier screen until their own change; moving one over is adding its
 * portal key here.
 */
export const DESK_PORTALS: readonly string[] = ['call-agent', 'ceo'];

export default function Matches() {
  const portal = usePortal();
  return DESK_PORTALS.includes(portal.key) ? <MatchmakerDesk /> : <LegacyMatches />;
}
