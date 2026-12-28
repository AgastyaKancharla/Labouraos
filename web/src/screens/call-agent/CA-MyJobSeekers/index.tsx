import { JobSeekersList } from '../../shared/lists/JobSeekersList';

/**
 * MyJobSeekers (owner, 28 Dec 2026): the same list as the CEO console; the server keeps it to the agent's own records, with no
 * download and no rupee totals. The list before it is kept in LegacyMyJobSeekers.
 */
export default function MyJobSeekers() {
  return <JobSeekersList />;
}
