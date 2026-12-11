import { useQuery } from '@tanstack/react-query';
import { api } from '../../../lib/api/client';
import { FormAction } from './kit';

interface StatutoryView {
  petrolInPfEsiWages?: boolean;
  petrolNote?: string;
}

/**
 * Whether the petrol allowance counts in PF and ESI wages (owner decision 11 Dec 2026). The CA confirms; only the
 * CEO changes it (`canEdit`), Finance reads it. A sheet keeps the value it was prepared with.
 */
export function PetrolWagesSwitch({ canEdit }: { canEdit: boolean }) {
  const query = useQuery({ queryKey: ['payroll', 'statutory', 'petrol'], queryFn: () => api.get<StatutoryView>('/payroll/statutory') });
  if (!query.data) return null;
  const included = query.data.petrolInPfEsiWages === true;
  const note = query.data.petrolNote ?? 'CA to confirm';
  return (
    <div className="rule fin-banner" data-testid="petrol-wages-switch">
      <p style={{ margin: '0 0 8px' }}>
        <strong>Petrol counts in PF/ESI wages ({note})</strong>: {included ? 'Yes' : 'No'}. A salary sheet keeps the setting it was worked out with.
      </p>
      {canEdit && (
        <FormAction
          label={included ? 'Stop counting petrol' : 'Count petrol in PF/ESI wages'}
          title="Petrol in PF and ESI wages"
          description={`Only change this after the CA confirms (${note}). It applies to salary sheets worked out from now on; a sheet already worked out keeps its own setting.`}
          fields={[{ name: 'reason', kind: 'text', label: 'Reason', required: true, placeholder: 'For example: CA confirmed' }]}
          run={(v) => api.put('/payroll/statutory/petrol-in-wages', { included: !included, reason: v.reason })}
          success="Saved"
        />
      )}
    </div>
  );
}
