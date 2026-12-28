import { useParams } from 'react-router-dom';
import { usePortal } from '../../../portals/PortalContext';
import { PersonPageView } from '../person-page/PersonPage';
import { JobSeekerProfile } from '../profiles/job-seeker/JobSeekerProfile';

/**
 * The Person page of a job seeker. In the CEO and call agent consoles it is the one-page profile (owner, 28 Dec 2026);
 * the Manager and Team Lead consoles keep the timeline page until their turn.
 */
export default function PPPerson() {
  const { id = '' } = useParams();
  const { key } = usePortal();
  return key === 'ceo' || key === 'call-agent' ? <JobSeekerProfile id={id} /> : <PersonPageView target={{ kind: 'job_seeker', id }} />;
}
