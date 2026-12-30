import { usePortal } from '../../../portals/PortalContext';
import { JobSeekersList } from '../../shared/lists/JobSeekersList';
import Legacy from './LegacyJobSeekers';

/**
 * JobSeekers. The CEO console draws the new list (owner, 28 Dec 2026), the same one the call agent sees of their own.
 * The Manager and Team Lead consoles keep the list they had until their turn.
 */
export default function CJobSeekersScreen() {
  return usePortal().key === 'ceo' ? <JobSeekersList /> : <Legacy />;
}
