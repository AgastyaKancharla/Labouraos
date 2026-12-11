import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DateField, SelectField, TextField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import type { PersonInsurance } from './insurance';

/**
 * HR-Person "Insurance" panel: enrol the person under the company group accident policy, record the nominee, end the cover.
 * The nominee is never on the page until HR presses "Reveal" (audited and limited per hour). No amount anywhere.
 */
export function InsurancePanel({ personId, joinedOn }: { personId: string; joinedOn: string | null }) {
  const toast = useToast();
  const client = useQueryClient();
  const key = ['hr', 'insurance', personId];
  const query = useQuery({ queryKey: key, queryFn: () => api.get<PersonInsurance>(`/hr/people/${personId}/insurance`) });
  const [policyId, setPolicyId] = useState('');
  const [coveredFrom, setCoveredFrom] = useState(joinedOn ?? '');
  const [nominee, setNominee] = useState('');
  const [memberRef, setMemberRef] = useState('');
  const [endOn, setEndOn] = useState('');
  const [shown, setShown] = useState<string | null>(null);
  const onError = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
  const done = (next: PersonInsurance) => {
    client.setQueryData(key, next);
    void client.invalidateQueries({ queryKey: ['hr', 'checklist', personId] });
    void client.invalidateQueries({ queryKey: ['hr', 'overview'] });
    setNominee('');
    setMemberRef('');
    toast.success('Saved');
  };
  const enrol = useMutation({
    mutationFn: () => api.put<PersonInsurance>(`/hr/people/${personId}/insurance`, { policyId: policyId || query.data?.availablePolicies[0]?.id, coveredFrom, nomineeName: nominee.trim() || undefined, memberRef: memberRef.trim() || undefined }),
    onSuccess: done,
    onError,
  });
  const end = useMutation({ mutationFn: () => api.post<PersonInsurance>(`/hr/people/${personId}/insurance/end`, { coveredTo: endOn }), onSuccess: done, onError });
  const reveal = useMutation({
    mutationFn: () => api.post<{ value: string | null }>(`/hr/people/${personId}/insurance/reveal`, { field: 'nomineeName' }),
    onSuccess: (r) => setShown(r.value ?? 'not saved'),
    onError,
  });

  const d = query.data;
  const active = d?.cover.find((c) => c.active);
  return (
    <Card title="Insurance">
      {query.isError ? <p>Could not load the insurance details.</p> : null}
      {d && d.availablePolicies.length === 0 && !active ? <p>No group policy yet. The CEO adds it.</p> : null}
      {active ? (
        <>
          <p>
            Covered under {active.insurer} (policy ends {active.policyNumberLast4}) from {active.coveredFrom}.
          </p>
          <p>
            Nominee: {shown ?? (active.nominee.saved ? 'Saved' : 'not recorded')}{' '}
            {active.nominee.saved && shown === null ? (
              <Button size="compact" onClick={() => reveal.mutate()} disabled={reveal.isPending}>
                Reveal nominee
              </Button>
            ) : null}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              end.mutate();
            }}
          >
            <DateField label="Cover ends on" value={endOn} onChange={setEndOn} />
            <Button type="submit" variant="secondary" disabled={end.isPending || !endOn}>
              End cover
            </Button>
          </form>
        </>
      ) : null}
      {d && d.availablePolicies.length > 0 ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            enrol.mutate();
          }}
        >
          <SelectField
            label="Policy"
            value={policyId || d.availablePolicies[0].id}
            onChange={setPolicyId}
            options={d.availablePolicies.map((p) => ({ value: p.id, label: `${p.insurer} (ends ${p.policyNumberLast4})` }))}
            placeholder={null}
          />
          <DateField label="Cover starts on" value={coveredFrom} onChange={setCoveredFrom} disabled={Boolean(joinedOn)} hint={joinedOn ? 'Cover starts on the joining day.' : undefined} />
          <TextField label="Nominee name" value={nominee} onChange={setNominee} hint="Kept encrypted. Never type a phone or Aadhaar number." />
          <TextField label="Insurer's member number (optional)" value={memberRef} onChange={setMemberRef} />
          <Button type="submit" variant="primary" disabled={enrol.isPending || !coveredFrom}>
            {active ? 'Update cover' : 'Enrol'}
          </Button>
        </form>
      ) : null}
    </Card>
  );
}
