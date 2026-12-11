import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { StatusPill } from '../../../components/Badge';
import { Card } from '../../../components/Card';
import { api } from '../../../lib/api/client';
import { useScreenPath } from '../../../portals/PortalContext';
import { PHASE_NAME, type CertificationRow } from './certification';

/** HR-Person "Week 1 training" panel: this person's attempts, newest first, each linking to its evidence screen. */
export function Week1Panel({ staffId, role }: { staffId: string; role: string }) {
  const to = useScreenPath();
  const query = useQuery({ queryKey: ['hr', 'certifications'], queryFn: () => api.get<{ rows: CertificationRow[] }>('/hr/certifications'), enabled: role === 'call_agent' || role === 'field_agent' });
  if (role !== 'call_agent' && role !== 'field_agent') return null;
  const mine = (query.data?.rows ?? []).filter((r) => r.staffId === staffId);
  return (
    <Card title="Week 1 training">
      {mine.length === 0 ? <p>Week 1 has not been started. Start it on the Training screen, Week 1 tab.</p> : null}
      <ul aria-label="Week 1 attempts">
        {mine.map((r) => (
          <li key={r.id}>
            <Link to={to('HR-Certification', { id: r.id })}>Attempt {r.attempt}</Link> · {r.trainingStartsOn} to {r.trainingEndsOn} · <StatusPill tone={r.phase === 'passed' ? 'good' : r.phase === 'failed' ? 'danger' : 'warn'}>{PHASE_NAME[r.phase] ?? r.phase}</StatusPill>
          </li>
        ))}
      </ul>
    </Card>
  );
}
