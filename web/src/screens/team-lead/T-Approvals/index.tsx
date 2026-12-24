import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { useBadgeCount } from '../../../portals/badges';
import { TabbedPage, type PageTab } from '../_kit/TabbedPage';
import TeamLeadChecks from '../T-Checks';
import TeamLeadComplaints from '../T-Complaints';
import TeamLeadDecided from '../T-Decided';
import TeamLeadFlags from '../T-Flags';
import TeamLeadLoginCodes from '../T-LoginCodes';
import TeamLeadRequests from '../T-Requests';
import TeamLeadVerify from '../T-Verify';
import TeamLeadVisits from '../T-Visits';

/**
 * Approvals (Team Lead redesign, owner 21 Dec 2026): everything waiting for the Team Lead's decision in one inbox,
 * a tab each with its count. Every tab is the screen that existed before, unchanged inside (requests, ID checks,
 * visit proof, login codes and devices, flags and complaints, business checks, decided): re-housed, not rewritten.
 */
type Key = 'requests' | 'id-checks' | 'visit-proof' | 'login' | 'flags' | 'business-checks' | 'decided';

export default function TeamLeadApprovals() {
  const requests = useBadgeCount('requests-open');
  const idChecks = useBadgeCount('registrations-to-check');
  const visitProof = useBadgeCount('visit-proof-to-check');
  const login = useBadgeCount('login-codes');
  const flags = useBadgeCount('review-flags');
  // Business checks are rare since 18 Dec 2026 (a field visit verifies a business): the tab shows only when it has rows.
  const checks = useQuery({
    queryKey: ['team-lead', 'business-checks', 'count'],
    queryFn: () => api.get<{ businesses?: unknown[]; vacancies?: unknown[] }>('/team-lead/business-checks'),
    retry: false,
    staleTime: 60_000,
  });
  const checkCount = checks.data ? (checks.data.businesses?.length ?? 0) + (checks.data.vacancies?.length ?? 0) : 0;
  const [params] = useSearchParams();
  const asked = params.get('tab');

  const count = (n: number | null) => (n === null ? undefined : n);
  const tabs: PageTab<Key>[] = [
    { key: 'requests', label: 'Requests', count: count(requests), render: () => <TeamLeadRequests /> },
    { key: 'id-checks', label: 'ID checks', count: count(idChecks), render: () => <TeamLeadVerify /> },
    { key: 'visit-proof', label: 'Visit proof', count: count(visitProof), render: () => <TeamLeadVisits show="proof" /> },
    { key: 'login', label: 'Login and devices', count: count(login), render: () => <TeamLeadLoginCodes /> },
    {
      key: 'flags',
      label: 'Flags and complaints',
      count: count(flags),
      render: () => (
        <>
          <TeamLeadFlags />
          <TeamLeadComplaints />
        </>
      ),
    },
    ...(checkCount > 0 || asked === 'business-checks' ? [{ key: 'business-checks' as const, label: 'Business checks', count: checkCount, render: () => <TeamLeadChecks /> }] : []),
    { key: 'decided', label: 'Decided', render: () => <TeamLeadDecided /> },
  ];

  return (
    <div className="lb-page">
      <TopBar title="Approvals" subtitle="Everything waiting for your decision. Pick a tab; the number is how many are waiting." showSearch={false} />
      <TabbedPage tabs={tabs} fallback="requests" label="Approvals" />
    </div>
  );
}
