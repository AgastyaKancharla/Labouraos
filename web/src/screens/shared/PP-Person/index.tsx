import { useParams } from 'react-router-dom';
import { JobSeekerProfile } from '../profiles/job-seeker/JobSeekerProfile';

/** The Person page (CEO, Manager, Team Lead, call agent): the same one-page job seeker profile (owner, 28 Dec 2026). */
export default function PPPerson() {
  const { id = '' } = useParams();
  return <JobSeekerProfile id={id} />;
}
