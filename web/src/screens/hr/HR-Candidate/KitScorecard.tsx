import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { SelectField, TextField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { kitRoundPercent, REASON_NAME, type KitRoundDef } from '../_kit/hiring';

/**
 * The scorecard of one role-kit round: every question with what a 5 and a 1 look like, radios 1 to 5, Go or No go,
 * a reason category for No go and a note of 10 to 300 characters about the job only. Saves with
 * PUT /hr/hiring/rounds/:id/result; the server checks the same rules.
 */
export function KitScorecard({ roundId, round, noteMin, noteMax, onDone, onCancel }: { roundId: string; round: KitRoundDef; noteMin: number; noteMax: number; onDone: () => void; onCancel: () => void }) {
  const toast = useToast();
  const [scores, setScores] = useState<Record<string, number>>({});
  const [result, setResult] = useState<'go' | 'no_go'>('go');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const answered = round.questions.every((qn) => scores[qn.key] !== undefined);
  const noteOk = note.trim().length >= noteMin && note.trim().length <= noteMax;
  const ready = answered && noteOk && (result === 'go' || reason !== '');
  const save = useMutation({
    mutationFn: () => api.put(`/hr/hiring/rounds/${roundId}/result`, { result, scores, reasonCategory: result === 'no_go' ? reason : null, note: note.trim() }),
    onSuccess: () => {
      toast.success('Result saved');
      onDone();
    },
    onError: (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Could not save'),
  });
  return (
    <Card title={`Score round ${round.roundNo}: ${round.title}`}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) save.mutate();
        }}
      >
        {round.questions.map((qn) => (
          <fieldset key={qn.key} style={{ marginBottom: 16 }}>
            <legend>{qn.text}</legend>
            <p style={{ margin: '4px 0' }}>
              <strong>5 looks like:</strong> {qn.good}
            </p>
            <p style={{ margin: '4px 0' }}>
              <strong>1 looks like:</strong> {qn.poor}
            </p>
            <div style={{ display: 'flex', gap: 16 }}>
              {[1, 2, 3, 4, 5].map((n) => (
                <label key={n}>
                  <input type="radio" name={qn.key} value={n} checked={scores[qn.key] === n} onChange={() => setScores({ ...scores, [qn.key]: n })} aria-label={`${qn.text} score ${n}`} /> {n}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <p>{answered ? `Average: ${kitRoundPercent(round.questions.length, scores)}%` : 'Score every question to see the average.'}</p>
        <SelectField label="Result" value={result} onChange={(v) => setResult(v === 'no_go' ? 'no_go' : 'go')} placeholder={null} options={[{ value: 'go', label: 'Go' }, { value: 'no_go', label: 'No go' }]} />
        {result === 'no_go' ? <SelectField label="Reason" value={reason} onChange={setReason} placeholder="Choose" options={Object.entries(REASON_NAME).map(([value, label]) => ({ value, label }))} /> : null}
        <TextField label="Note (about the job only)" value={note} onChange={setNote} hint={`${noteMin} to ${noteMax} characters. Never a phone number or anything personal.`} />
        <Button type="submit" disabled={!ready || save.isPending}>
          Save result
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </form>
    </Card>
  );
}
