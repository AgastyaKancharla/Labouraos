import { useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { StatusPill } from '../../../components/Badge';
import { TextField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { ZoomablePhoto } from '../../../components/PhotoLightbox';
import { ApiError } from '../../../lib/api/errors';
import { formatDateIST } from '../../../lib/format/date';
import { ActionButton } from './actions';

/**
 * "Aadhaar partly verified" (design of 4 Dec 2026, §4 and §5): the registered details next to the
 * Aadhaar's (signed by UIDAI) with a match mark for each, the server's one-line summary, and the
 * decision. The server sends the comparison only to whoever decides this Aadhaar now (the Team
 * Lead, or the Manager / CEO fallback) and enforces every rule below again (400 without them).
 */
export interface AadhaarComparison {
  name: { registered: string; aadhaar: string; kind: string; hint: string };
  dateOfBirth: { registered: string | null; aadhaar: string | null; result: 'same' | 'differs' | 'unknown'; parts: ('day' | 'month' | 'year')[]; yearOnly: boolean; firstOfJanuary: boolean };
  gender: { registered: string | null; aadhaar: string | null; result: 'same' | 'differs' | 'unknown' };
  area: { registered: string | null; aadhaar: string | null; registeredPincode: string | null; aadhaarPincode: string | null; result: 'same' | 'near' | 'differs' | 'unknown' };
  mobile: { last4: string | null; linkedToAadhaar: string | null };
  summary: string;
  decisionClass: 'A' | 'B' | 'C';
  needsCall: boolean;
  dateOfBirthChanges: boolean;
}

const NAME_MARK: Record<string, string> = {
  matched: '✓',
  spelling: 'Spelling',
  initials: 'Initials',
  order_or_missing_words: 'Order / missing words',
  different_surname: 'Surname',
  very_different: '✗',
};
const GENDER: Record<string, string> = { M: 'Male', F: 'Female', T: 'Transgender', male: 'Male', female: 'Female', other: 'Other' };
const LINKED: Record<string, string> = { linked: 'Yes', not_linked: 'No', unknown: 'Not known' };

const dash = (v: string | null | undefined) => (v && v.trim() ? v : '—');
const day = (v: string | null) => (!v ? '—' : /^\d{4}$/.test(v) ? v : formatDateIST(`${v}T00:00:00+05:30`));

function Mark({ ok, children }: { ok: boolean | null; children: ReactNode }) {
  return <StatusPill tone={ok === null ? 'muted' : ok ? 'good' : 'warn'}>{children}</StatusPill>;
}

/** §4: the side-by-side table. */
export function AadhaarComparisonTable({
  comparison: c,
  registeredBy,
  selfie,
  qrPhoto,
}: {
  comparison: AadhaarComparison;
  registeredBy?: string | null;
  selfie: ReactNode;
  qrPhoto: ReactNode;
}) {
  const dobMark =
    c.dateOfBirth.result === 'same' ? '✓' : c.dateOfBirth.result === 'unknown' ? 'Not typed' : `✗ ${c.dateOfBirth.parts.join(', ')} differ${c.dateOfBirth.parts.length === 1 ? 's' : ''}`;
  const areaMark = c.area.result === 'same' ? '✓' : c.area.result === 'near' ? 'Near' : c.area.result === 'differs' ? '✗' : '—';
  return (
    <div data-testid="aadhaar-comparison">
      <p style={{ margin: '0 0 8px' }}>
        <strong data-testid="aadhaar-summary">{c.summary}</strong>
      </p>
      <div style={{ overflowX: 'auto' }}>
        <table className="lb-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th scope="col" />
              <th scope="col">Given at registration{registeredBy ? ` (by ${registeredBy})` : ''}</th>
              <th scope="col">On the Aadhaar (signed by UIDAI)</th>
              <th scope="col">Match</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Photo</th>
              <td>{selfie}</td>
              <td>{qrPhoto}</td>
              <td>
                <Mark ok={null}>You decide</Mark>
              </td>
            </tr>
            <tr>
              <th scope="row">Name</th>
              <td>{c.name.registered}</td>
              <td>{c.name.aadhaar}</td>
              <td>
                <Mark ok={c.name.kind === 'matched'}>{NAME_MARK[c.name.kind] ?? c.name.kind}</Mark> <span className="tl-sub">{c.name.hint}</span>
              </td>
            </tr>
            <tr>
              <th scope="row">Date of birth</th>
              <td>{day(c.dateOfBirth.registered)}</td>
              <td>
                {day(c.dateOfBirth.aadhaar)}
                {c.dateOfBirth.firstOfJanuary && c.dateOfBirth.result === 'differs' ? <span className="tl-sub"> · 1 January is often used when no birth certificate was given</span> : null}
              </td>
              <td>
                <Mark ok={c.dateOfBirth.result === 'unknown' ? null : c.dateOfBirth.result === 'same'}>{dobMark}</Mark>
              </td>
            </tr>
            <tr>
              <th scope="row">Gender</th>
              <td>{GENDER[c.gender.registered ?? ''] ?? dash(c.gender.registered)}</td>
              <td>{GENDER[c.gender.aadhaar ?? ''] ?? dash(c.gender.aadhaar)}</td>
              <td>
                <Mark ok={c.gender.result === 'unknown' ? null : c.gender.result === 'same'}>{c.gender.result === 'same' ? '✓' : c.gender.result === 'differs' ? '✗' : '—'}</Mark>
              </td>
            </tr>
            <tr>
              <th scope="row">Area / pincode</th>
              <td>
                {dash(c.area.registered)} · {dash(c.area.registeredPincode)}
              </td>
              <td>
                {dash(c.area.aadhaar)} · {dash(c.area.aadhaarPincode)}
              </td>
              <td>
                <Mark ok={c.area.result === 'unknown' ? null : c.area.result !== 'differs'}>{areaMark}</Mark>
              </td>
            </tr>
            <tr>
              <th scope="row">Phone</th>
              <td>{c.mobile.last4 ? `…${c.mobile.last4}` : '—'}</td>
              <td>Linked to this Aadhaar: {LINKED[c.mobile.linkedToAadhaar ?? 'unknown'] ?? '—'}</td>
              <td>–</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * §5: Approve (the tick "Same person in both photos"; for a very different name or a different date
 * of birth also "I spoke to him" and a reason), "Not the same person" (mistake / on purpose) and
 * "Ask for another ID". `post` sends the body to the decision route of the screen.
 */
export function AadhaarDecision({
  comparison: c,
  photosOpened,
  anotherIdRequested,
  managerName,
  post,
}: {
  comparison: AadhaarComparison;
  /** "Approve" needs the decider to have opened the photos (the server checks it too). */
  photosOpened: boolean;
  anotherIdRequested?: boolean;
  managerName: string;
  post: (body: Record<string, unknown>) => Promise<unknown>;
}) {
  const [samePerson, setSamePerson] = useState(false);
  const [spoke, setSpoke] = useState(false);
  const [reason, setReason] = useState('');
  const toast = useToast();
  const queryClient = useQueryClient();
  const approve = useMutation({
    mutationFn: () => post({ verdict: 'ok', samePerson, ...(c.needsCall ? { spokeToHim: spoke } : {}), ...(reason.trim() ? { note: reason.trim() } : {}) }),
    onSuccess: () => {
      toast.success(c.dateOfBirthChanges ? 'Approved · name and date of birth now as on the Aadhaar' : 'Approved · name now as on the Aadhaar');
      void queryClient.invalidateQueries();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Try again.'),
  });
  const ready = photosOpened && samePerson && (!c.needsCall || (spoke && reason.trim().length >= 3));
  const why =
    c.decisionClass === 'C'
      ? 'The date of birth differs: call them first and confirm it is them. The Aadhaar date (signed by UIDAI) replaces the typed one.'
      : c.decisionClass === 'B'
        ? 'The names are very different (a nickname or a married surname?): call them first.'
        : 'Same person in both photos? Then approve: the registered name changes to the Aadhaar name.';
  return (
    <div data-testid="aadhaar-decision" style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
      <p className="tl-sub" style={{ margin: 0 }}>
        The photo comes first, then the date of birth, then the name. {why}
      </p>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input type="checkbox" checked={samePerson} onChange={(e) => setSamePerson(e.target.checked)} data-testid="same-person" />
        Same person in both photos
      </label>
      {c.needsCall ? (
        <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input type="checkbox" checked={spoke} onChange={(e) => setSpoke(e.target.checked)} data-testid="spoke-to-him" />
          I spoke to them
        </label>
      ) : null}
      <TextField
        label={c.needsCall ? 'Reason (required)' : 'Reason (optional)'}
        value={reason}
        onChange={setReason}
        required={c.needsCall}
        placeholder={c.decisionClass === 'C' ? 'e.g. Typing slip, they confirmed their date of birth' : "e.g. Uses her husband's surname"}
      />
      {!photosOpened ? <p className="tl-sub" style={{ margin: 0 }}>Open the photos first: approving needs you to have compared the QR photo with the selfie.</p> : null}
      <div className="tl-actions">
        <Button variant="success" onClick={() => approve.mutate()} loading={approve.isPending} disabled={!ready} data-testid="approve-aadhaar">
          {c.dateOfBirthChanges ? 'Approve · use Aadhaar name and date of birth' : 'Approve · use Aadhaar name'}
        </Button>
        <ActionButton
          label="Not the same person"
          variant="danger"
          title="Not the same person"
          description={`The Aadhaar is rejected and its photo deleted. They are told to use their own Aadhaar or another ID of their own. "Someone else's ID on purpose" also opens a flag that ${managerName} sees (no refund).`}
          choice={{
            label: 'What happened',
            options: [
              { value: 'mistake', label: 'Mistake / not sure' },
              { value: 'on_purpose', label: "Someone else's ID on purpose" },
            ],
            initial: 'mistake',
          }}
          reason={{ label: 'Why it is not them', required: true }}
          run={({ reason: note, choice }) => post({ verdict: 'not_same', rejectKind: choice, note })}
          success={(r) => ((r as { flagId?: string | null })?.flagId ? `Rejected · ${managerName} will see the flag` : 'Rejected · ID not verified')}
        />
        <ActionButton
          label={anotherIdRequested ? 'Another ID asked for' : 'Ask for another ID'}
          title="Ask for another ID"
          description="Use this when you can't tell from the photo. The Aadhaar keeps waiting; they get their link again (PAN, driving licence or voter ID card photo, checked as usual) and their agent is told."
          reason={{ label: 'Note (optional)', required: false }}
          disabled={anotherIdRequested}
          run={({ reason: note }) => post({ verdict: 'another_id', ...(note ? { note } : {}) })}
          success="Asked for another ID · their link was sent"
        />
      </div>
    </div>
  );
}

/** A small photo cell for the table. */
export function ComparisonPhoto({ url, alt, missing }: { url: string | null | undefined; alt: string; missing: string }) {
  return (
    <div className="tl-photo" style={{ width: 140, height: 140 }}>
      {url ? (
        <ZoomablePhoto src={url} alt={alt}>
          <img src={url} alt={alt} style={{ objectFit: 'contain' }} />
        </ZoomablePhoto>
      ) : (
        missing
      )}
    </div>
  );
}
