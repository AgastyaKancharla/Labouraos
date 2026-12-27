import { useParams } from 'react-router-dom';
import { usePortal } from '../../../portals/PortalContext';
import { JobSeekerProfile } from '../../shared/profiles/job-seeker/JobSeekerProfile';
import LegacyJobSeeker from './LegacyJobSeeker';

/**
 * C-JobSeeker. The CEO console draws the one-page profile (owner, 28 Dec 2026), the same one the call agent sees.
 * The Manager and Team Lead consoles keep the page they had until their turn.
 */
export default function CJobSeeker() {
  const { id = '' } = useParams();
  return usePortal().key === 'ceo' ? <JobSeekerProfile id={id} /> : <LegacyJobSeeker />;
}
