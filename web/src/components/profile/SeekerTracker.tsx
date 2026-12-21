import { JobSeekerSteps } from '../../screens/call-agent/_registration/JobSeekerSteps';
import { useJobSeekerStatus } from '../../screens/call-agent/_registration/api';
import { Skeleton } from '../Skeleton';

/**
 * The job seeker's registration steps (owner, 20 Dec 2026), the same list as the registration page, on the
 * profile in the call agent's console and in the CEO, Manager and Team Lead portals
 * (GET /screens/call-registration/job-seekers/:id: call agent, field agent, Team Lead, Manager, CEO, within their scope).
 * Nothing is shown when he may not see it: the rest of the page stays.
 */
export function SeekerTracker({ id, showMoney = true }: { id: string; showMoney?: boolean }) {
  const status = useJobSeekerStatus(id);
  if (status.isPending) return <Skeleton height={140} />;
  if (!status.data) return null;
  return <JobSeekerSteps s={status.data} showMoney={showMoney} />;
}
