import { useState } from 'react';
import { CopyLinkButton } from '../call-agent/_lib/CopyLinkButton';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { ProfileSection } from '../../components/profile';
import { MobileField, SelectField, TextField } from '../../components/fields';
import { useToast } from '../../components/Toast';
import { api } from '../../lib/api/client';
import { isApiError } from '../../lib/api/errors';
import { isValidMobile } from '../../lib/format/phone';

/**
 * Extra numbers (owner, 21 Dec 2026: "businesses give other people's numbers too, so I want extra numbers to add"; job
 * seekers too) and "Send to another number" ("after saving it can't be done — a button on their profile to add a new number
 * and send it"; "only this one send"). The server is the guard: at most 3, never the main number again, never twice, who may
 * edit, and every refusal of the usual link send.
 */
export type ExtraNumberSubject = 'business' | 'job_seeker';
export type OtherNumberPurpose = 'registration' | 'payment' | 'agreement';

export interface ExtraNumber {
  id: string;
  name: string;
  relation: string;
  /** What the number is for: calls, WhatsApp, both; null = not marked (owner, 21 Dec 2026). */
  useFor?: string | null;
  /** "98765 43210" for the roles that see whole numbers. */
  phone: string;
  phoneLast4: string;
}

export interface ExtraNumbersAnswer {
  max: number;
  relations: string[];
  numbers: ExtraNumber[];
}

const RELATION_LABEL: Record<string, string> = {
  manager: 'Manager',
  partner: 'Partner',
  staff: 'Staff',
  family: 'Family',
  friend: 'Friend',
  other: 'Other',
};

const PURPOSE_LABEL: Record<OtherNumberPurpose, string> = {
  registration: 'consent link',
  payment: 'payment link',
  agreement: 'agreement link',
};

const USE_FOR_LABEL: Record<string, string> = { calls: 'Calls', whatsapp: 'WhatsApp', both: 'Calls and WhatsApp' };
export const markLabel = (useFor: string | null | undefined) => (useFor ? USE_FOR_LABEL[useFor] ?? useFor : '');

export const relationLabel = (relation: string) => RELATION_LABEL[relation] ?? relation;

const base = (subject: ExtraNumberSubject, id: string) => `/${subject === 'business' ? 'businesses' : 'job-seekers'}/${encodeURIComponent(id)}`;
export const extraNumbersKey = (subject: ExtraNumberSubject, id: string) => ['extra-numbers', subject, id];

export function useExtraNumbers(subject: ExtraNumberSubject, id: string, enabled = true) {
  return useQuery({
    queryKey: extraNumbersKey(subject, id),
    queryFn: () => api.get<ExtraNumbersAnswer>(`${base(subject, id)}/extra-numbers`),
    enabled: Boolean(id) && enabled,
    retry: false,
  });
}

const errorText = (e: unknown) => (isApiError(e) ? e.message : 'Something went wrong. Try again.');

/** Name + who it is + number: the add / edit form. */
function NumberForm({
  subject,
  relations,
  initial,
  onDone,
  run,
  submitLabel,
}: {
  subject: ExtraNumberSubject;
  relations: string[];
  initial?: ExtraNumber;
  onDone: () => void;
  run: (body: { phone?: string; name: string; relation: string; useFor: string | null }) => Promise<unknown>;
  submitLabel: string;
}) {
  const [phone, setPhone] = useState(initial ? initial.phone.replace(/\D/g, '').slice(-10) : '');
  const [name, setName] = useState(initial?.name ?? '');
  const [relation, setRelation] = useState(initial?.relation ?? '');
  const [useFor, setUseFor] = useState(initial?.useFor ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = isValidMobile(phone) && name.trim().length > 0 && relation !== '';
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await run({ phone, name: name.trim(), relation, useFor: useFor || null });
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div data-testid="extra-number-form" style={{ display: 'grid', gap: 10 }}>
      <MobileField label="Mobile number" value={phone} onChange={setPhone} required />
      <TextField label="Whose number (name)" value={name} onChange={setName} maxLength={60} required />
      <RelationPicker subject={subject} relations={relations} value={relation} onChange={setRelation} />
      <SelectField
        label="Use for"
        value={useFor}
        onChange={setUseFor}
        hint="Calls and WhatsApp go to the right number by themselves."
        options={[
          { value: 'calls', label: 'Calls' },
          { value: 'whatsapp', label: 'WhatsApp' },
          { value: 'both', label: 'Calls and WhatsApp' },
        ]}
        placeholder="Not marked"
      />
      {error && <span className="vno" role="alert">{error}</span>}
      <div style={{ display: 'flex', gap: 8 }}>
        <Button variant="primary" onClick={() => void submit()} loading={busy} disabled={!ready || busy}>{submitLabel}</Button>
      </div>
    </div>
  );
}

function RelationPicker({ subject, relations, value, onChange }: { subject: ExtraNumberSubject; relations: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <fieldset className="reg-choice" style={{ border: 0, padding: 0, margin: 0 }}>
      <legend className="reg-label">{subject === 'business' ? 'Who is it at the business' : 'Who is it to him'}</legend>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
        {relations.map((r) => (
          <Button key={r} size="compact" variant={value === r ? 'primary' : 'secondary'} aria-pressed={value === r} onClick={() => onChange(r)}>
            {relationLabel(r)}
          </Button>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * The "Extra numbers" block on a business or job seeker profile: each number with who it is, a Call button (a normal
 * recorded call through the calling system to THAT saved number, against the same record), Edit and Remove, and
 * "Add a number" while fewer than 3 are saved. Hidden when the viewer may not read them (the route answers 403).
 */
export function ExtraNumbersSection({
  subjectType,
  subjectId,
  canEdit = true,
  onCall,
  callBlocked,
}: {
  subjectType: ExtraNumberSubject;
  subjectId: string;
  canEdit?: boolean;
  /** Places the call (the console's own call action); without it the section calls POST /calls itself. */
  onCall?: (extraNumberId: string) => void;
  /** Why calls cannot be placed now (do not call, not Available…): the Call buttons are off. */
  callBlocked?: string | null;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const q = useExtraNumbers(subjectType, subjectId);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ExtraNumber | null>(null);
  const [removing, setRemoving] = useState<ExtraNumber | null>(null);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: extraNumbersKey(subjectType, subjectId) });
  const call = useMutation({
    mutationFn: (extraNumberId: string) => api.post('/calls', { subjectType, subjectId, purpose: 'general', extraNumberId }),
    onSuccess: () => toast.success('Calling through the calling system'),
    onError: (e) => toast.error(errorText(e)),
  });
  const remove = useMutation({
    mutationFn: (n: ExtraNumber) => api.delete(`${base(subjectType, subjectId)}/extra-numbers/${encodeURIComponent(n.id)}`),
    onSuccess: () => {
      setRemoving(null);
      refresh();
    },
    onError: (e) => toast.error(errorText(e)),
  });
  if (!q.data) return null;
  const { numbers, max, relations } = q.data;
  const placeCall = (id: string) => (onCall ? onCall(id) : call.mutate(id));
  return (
    <ProfileSection title="Extra numbers" count={numbers.length} testId="extra-numbers">
      {numbers.length === 0 && <p className="sub">No extra numbers. {subjectType === 'business' ? 'Add a manager’s or partner’s number they give you.' : 'Add a family member’s or friend’s number he gives you.'}</p>}
      {numbers.map((n) => (
        <div className="row" key={n.id} style={{ flexWrap: 'wrap', gap: 6 }} data-testid="extra-number-row">
          <span>
            <b>{n.name}</b> · {relationLabel(n.relation)} · {n.phone}{n.useFor ? ` · ${markLabel(n.useFor)}` : ''}
          </span>
          <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <Button size="compact" variant="primary" onClick={() => placeCall(n.id)} disabled={Boolean(callBlocked) || call.isPending} title={callBlocked ?? undefined}>
              ☎ Call
            </Button>
            {canEdit && (
              <>
                <Button size="compact" onClick={() => setEditing(n)}>Edit</Button>
                <Button size="compact" onClick={() => setRemoving(n)}>Remove</Button>
              </>
            )}
          </span>
        </div>
      ))}
      {canEdit && numbers.length < max && (
        <div style={{ marginTop: 8 }}>
          <Button size="compact" onClick={() => setAdding(true)}>+ Add a number</Button>
        </div>
      )}
      {canEdit && numbers.length >= max && <p className="sub" style={{ marginTop: 8 }}>{max} extra numbers saved: remove one to add another.</p>}

      <Modal open={adding} onClose={() => setAdding(false)} title="Add an extra number">
        <p className="sub">The main number and the WhatsApp number stay as they are. A call or WhatsApp from this number will open this {subjectType === 'business' ? 'business' : 'person'}.</p>
        <NumberForm
          subject={subjectType}
          relations={relations}
          submitLabel="Save number"
          run={(body) => api.post(`${base(subjectType, subjectId)}/extra-numbers`, body)}
          onDone={() => {
            setAdding(false);
            refresh();
          }}
        />
      </Modal>
      <Modal open={Boolean(editing)} onClose={() => setEditing(null)} title="Change the extra number">
        {editing && (
          <NumberForm
            subject={subjectType}
            relations={relations}
            initial={editing}
            submitLabel="Save changes"
            run={(body) => api.patch(`${base(subjectType, subjectId)}/extra-numbers/${encodeURIComponent(editing.id)}`, body)}
            onDone={() => {
              setEditing(null);
              refresh();
            }}
          />
        )}
      </Modal>
      <Modal
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        title="Remove this number?"
        footer={
          <>
            <Button onClick={() => setRemoving(null)}>Keep it</Button>
            <Button variant="danger" loading={remove.isPending} onClick={() => removing && remove.mutate(removing)}>Remove</Button>
          </>
        }
      >
        {removing && <p>{removing.name} · {relationLabel(removing.relation)} · {removing.phone}</p>}
      </Modal>
    </ProfileSection>
  );
}

interface SendAnswer {
  sentBy: 'whatsapp' | 'sms' | null;
  sentToPhone: string;
  savedAsExtraNumber: boolean;
  codeGoesToMainPhone?: boolean;
}

/**
 * "Send to another number": the same link as the button beside it, ONCE, to one of the saved extra numbers or a typed
 * number ("also save as an extra number" tick). The record's own number and WhatsApp number do not change, and the link
 * he already has keeps working; later links and messages still go to the usual number.
 */
export function SendToOtherNumberButton({
  subjectType,
  subjectId,
  purpose,
  label,
  disabled,
  onSent,
  pronoun = 'his',
}: {
  subjectType: ExtraNumberSubject;
  subjectId: string;
  purpose: OtherNumberPurpose;
  label?: string;
  disabled?: boolean;
  onSent?: () => void;
  pronoun?: Possessive;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="compact" onClick={() => setOpen(true)} disabled={disabled} data-testid={`send-other-${purpose}`}>
        {label ?? `Send to ${pronoun} other number`}
      </Button>
      {open && <SendToOtherNumberDialog subjectType={subjectType} subjectId={subjectId} purpose={purpose} pronoun={pronoun} onClose={() => setOpen(false)} onSent={onSent} />}
    </>
  );
}

const NEW = '__new__';

/** his / her / their, and the words that go with it. */
export type Possessive = 'his' | 'her' | 'their';
const WHO: Record<Possessive, { cap: string; subject: string; has: string }> = {
  his: { cap: 'His', subject: 'he', has: 'has' },
  her: { cap: 'Her', subject: 'she', has: 'has' },
  their: { cap: 'Their', subject: 'they', has: 'have' },
};

export function SendToOtherNumberDialog({
  subjectType,
  subjectId,
  purpose,
  onClose,
  onSent,
  pronoun = 'his',
}: {
  subjectType: ExtraNumberSubject;
  subjectId: string;
  purpose: OtherNumberPurpose;
  onClose: () => void;
  onSent?: () => void;
  pronoun?: Possessive;
}) {
  const queryClient = useQueryClient();
  const saved = useExtraNumbers(subjectType, subjectId);
  const numbers = saved.data?.numbers ?? [];
  const relations = saved.data?.relations ?? (subjectType === 'business' ? ['manager', 'partner', 'staff', 'other'] : ['family', 'friend', 'other']);
  const full = numbers.length >= (saved.data?.max ?? 3);
  const [choice, setChoice] = useState<string>('');
  const pick = choice || (numbers[0]?.id ?? NEW);
  const [phone, setPhone] = useState('');
  const [save, setSave] = useState(false);
  const [name, setName] = useState('');
  const [relation, setRelation] = useState('');
  const [channel, setChannel] = useState<'whatsapp' | 'sms'>('whatsapp');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<SendAnswer | null>(null);
  const what = PURPOSE_LABEL[purpose];
  const chosen = numbers.find((n) => n.id === pick);
  const target = chosen ? chosen.phone : isValidMobile(phone) ? `${phone.slice(0, 5)} ${phone.slice(5)}` : null;
  const saveReady = !save || (name.trim().length > 0 && relation !== '');
  const ready = Boolean(target) && saveReady;

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const body = chosen
        ? { purpose, extraNumberId: chosen.id, channel }
        : { purpose, phone, channel, ...(save ? { save: { name: name.trim(), relation } } : {}) };
      const res = await api.post<SendAnswer>(`${base(subjectType, subjectId)}/send-to-other-number`, body);
      setDone(res);
      if (res.savedAsExtraNumber) void queryClient.invalidateQueries({ queryKey: extraNumbersKey(subjectType, subjectId) });
      onSent?.();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={`Send the ${what} to another number`}>
      <div data-testid="send-other-dialog" style={{ display: 'grid', gap: 12 }}>
        {done ? (
          <>
            <p className={done.sentBy ? 'ok' : 'vno'} role="status" data-testid="send-other-result">
              {done.sentBy
                ? `✓ Sent once to ${done.sentToPhone} by ${done.sentBy === 'sms' ? 'SMS' : 'WhatsApp'}.`
                : 'Nothing went: neither WhatsApp nor SMS took it. Try again or call.'}
              {done.savedAsExtraNumber ? ' The number is saved as an extra number.' : ''}
            </p>
            {done.codeGoesToMainPhone && <p className="sub">When the link is opened, the code still goes to the usual number.</p>}
            <div><Button variant="primary" onClick={onClose}>Done</Button></div>
          </>
        ) : (
          <>
            <p className="sub">Only this one send. {WHO[pronoun].cap} usual number and WhatsApp number do not change, and later links and messages still go to the usual number.</p>
            <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 6 }}>
              <legend className="reg-label">Send to</legend>
              {numbers.map((n) => (
                <label key={n.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input type="radio" name="other-number" checked={pick === n.id} onChange={() => setChoice(n.id)} />
                  <span>{n.name} · {relationLabel(n.relation)} · {n.phone}</span>
                </label>
              ))}
              <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input type="radio" name="other-number" checked={pick === NEW} onChange={() => setChoice(NEW)} />
                <span>Type a new number</span>
              </label>
            </fieldset>
            {pick === NEW && (
              <>
                <MobileField label="New number" value={phone} onChange={setPhone} />
                <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input type="checkbox" checked={save} disabled={full} onChange={(e) => setSave(e.target.checked)} />
                  <span>Also save as an extra number{full ? ' (3 saved already)' : ''}</span>
                </label>
                {save && (
                  <>
                    <TextField label="Whose number (name)" value={name} onChange={setName} maxLength={60} />
                    <RelationPicker subject={subjectType} relations={relations} value={relation} onChange={setRelation} />
                  </>
                )}
              </>
            )}
            <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="reg-label">Send by</legend>
              <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                <Button size="compact" variant={channel === 'whatsapp' ? 'primary' : 'secondary'} aria-pressed={channel === 'whatsapp'} onClick={() => setChannel('whatsapp')}>WhatsApp</Button>
                <Button size="compact" variant={channel === 'sms' ? 'primary' : 'secondary'} aria-pressed={channel === 'sms'} onClick={() => setChannel('sms')}>SMS</Button>
              </div>
            </fieldset>
            {target && (
              <p className="warn" role="status" data-testid="send-other-confirm">
                The {what} goes once to {target} by {channel === 'sms' ? 'SMS' : 'WhatsApp'}. The link {WHO[pronoun].subject} already {WHO[pronoun].has} on the usual number keeps working.
              </p>
            )}
            {error && <span className="vno" role="alert">{error}</span>}
            <div style={{ display: 'flex', gap: 8 }}>
              <Button onClick={onClose}>Cancel</Button>
              <Button variant="primary" onClick={() => void send()} loading={busy} disabled={!ready || busy}>Send {what}</Button>
            </div>
            {/* 23 Dec 2026: the same link to copy and paste in that person's chat (nothing is sent). */}
            {subjectType === 'job_seeker' ? (
              <CopyLinkButton jobSeekerId={subjectId} kind={purpose === 'payment' ? 'first_payment' : 'registration'} testId="send-other-copy" />
            ) : purpose === 'payment' ? (
              <CopyLinkButton copyPath={`/businesses/${encodeURIComponent(subjectId)}/first-hire/payment-request/copy`} testId="send-other-copy" />
            ) : (
              <CopyLinkButton businessId={subjectId} testId="send-other-copy" />
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
