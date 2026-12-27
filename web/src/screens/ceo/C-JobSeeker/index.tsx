import { useParams } from 'react-router-dom';
import { JobSeekerProfile } from '../../shared/profiles/job-seeker/JobSeekerProfile';

/** CEO, Manager and Team Lead job seeker page: the one-page profile (owner, 28 Dec 2026). */
export default function JobSeekerDetail() {
  const { id = '' } = useParams();
  return <JobSeekerProfile id={id} />;
}
