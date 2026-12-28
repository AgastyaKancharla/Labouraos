import { useEffect, useId, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { Button, ButtonLink } from '../../../components/Button';
import { Modal } from '../../../components/Modal';
import { Skeleton } from '../../../components/Skeleton';
import { MobileField, OtpVerification, PincodeField, SelectField, useStaffOtp } from '../../../components/fields';
import { SEARCHABLE_FROM, SearchPopup } from '../../../components/fields/TextField';
import { NumberProofBox, ProofGreen, type ProvedNumber } from '../../../components/fields/NumberProofBox';
import type { ProofPurpose } from '../../../lib/api/numberProof';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { formatDateIST, formatTimeIST } from '../../../lib/format/date';
import { useNoCodeProof, useNoNumberCheck } from '../../../lib/api/serverFeatures';
import { cleanMobileInput, formatMobile, isValidMobile, maskMobile } from '../../../lib/format/phone';
import { useClock } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { lookupRecord, useAddArea, useFormOptions, type ExistingRecord, type StepState } from './api';
import type { Choice } from './options';
import './registration.css';
import { SearchSelect } from '../../../components/fields/SearchSelect';

type OtpPurpose = Parameters<typeof useStaffOtp>[0] | 'branch_contact';

export function SectionHead({ n, title, aside }: { n?: number | string; title: ReactNode; aside?: ReactNode }) {
  return (
    <legend className="sech">
      {n !== undefined && (
        <span className="n" aria-hidden="true">
          {n}
        </span>
      )}
      {title}
      {aside && <span className="sub">· {aside}</span>}
    </legend>
  );
}

/**
 * Owner, 20 Dec 2026: an empty circle = not opened yet, half green = opened but not finished,
 * full green with a tick = done (red ✗ = stuck, amber … = waiting on someone else).
 */
export type StepDot = StepState | 'opened';

const ICON: Record<StepDot, { cls: string; glyph: string; label: MessageKey }> = {
  done: { cls: 'g', glyph: '✓', label: 'reg.step.done' },
  confirming: { cls: 'a', glyph: '…', label: 'reg.step.confirming' },
  in_progress: { cls: 'a', glyph: '…', label: 'reg.step.waiting' },
  opened: { cls: 'h', glyph: '', label: 'reg.step.opened' },
  stuck: { cls: 'r', glyph: '✗', label: 'reg.step.stuck' },
  not_started: { cls: 'n', glyph: '', label: 'reg.step.notStarted' },
};

/** One row of the status panel: ● done · ◐ opened, not finished · … waiting · ✗ stuck · ○ not opened. */
export function StepRow({ state, title, detail, action }: { state: StepDot; title: ReactNode; detail?: ReactNode; action?: ReactNode }) {
  const t = useT();
  const icon = ICON[state];
  return (
    <li className="st">
      <span className={`ic ${icon.cls}`} aria-hidden="true">
        {icon.glyph}
      </span>
      <span>
        <strong>
          {title}
          <span className="sr-only"> — {t(icon.label)}</span>
        </strong>
        {detail && <span className="sub">{detail}</span>}
      </span>
      {action}
    </li>
  );
}

export function StepLegend() {
  const t = useT();
  return <span className="sub">{t('reg.step.legend')}</span>;
}

/** "Explain … — read this to them" (English only, rev 193). */
export function ExplainScript({
  n,
  title,
  script,
  note,
}: {
  n: number;
  title: ReactNode;
  /** null while the Settings values are loading. */
  script: string | null;
  note: ReactNode;
}) {
  return (
    <fieldset className="sec">
      <SectionHead n={n} title={title} />
      {script ? <div className="script">{script}</div> : <Skeleton height={96} />}
      <span className="sub">{note}</span>
    </fieldset>
  );
}

export interface MobileState {
  mobile: string;
  requestId: string | null;
  verifiedAt: string | null;
  /**
   * NO_CODE_PROOF only (13 Dec 2026): the number was proved without a code. `requestId` then holds a
   * marker (so "checked" still reads the same), and Save sends `proofMethod`, never a code; the server
   * checks the proof again when it saves.
   */
  proof?: ProvedNumber | null;
}

/** The number a link goes to: the separate WhatsApp number when one was typed, else the mobile. */
export function linkTarget(mobile: string, whatsapp?: { same: boolean; value: string }): string {
  if (whatsapp && !whatsapp.same && isValidMobile(whatsapp.value)) return whatsapp.value;
  return mobile;
}

/** What goes with Save in place of `otpRequestId` when the number was proved without a code. */
export function proofBody(body: Record<string, unknown>, mobile: MobileState): Record<string, unknown> {
  if (!mobile.proof || !mobile.proof.method) return body;
  const rest: Record<string, unknown> = { ...body };
  delete rest.otpRequestId;
  rest.proofMethod = mobile.proof.method;
  return rest;
}

/**
 * Mobile + Send OTP → Verify (CA08 → CA08v). Once verified the number is
 * read-only with "✓ Verified" and "Change number (needs a new OTP)".
 */
export function VerifiedMobile({
  purpose,
  value,
  onChange,
  onAlreadyRegistered,
  label,
  error,
  codeOnly,
  whatsapp,
  whatsappField,
}: {
  purpose: OtpPurpose;
  value: MobileState;
  onChange: (next: MobileState) => void;
  onAlreadyRegistered?: (record: { type?: string; code?: string }) => void;
  label?: ReactNode;
  error?: ReactNode;
  /** 29 Nov: the number is typed higher up the form; here only the code is sent and checked (just before Save). */
  codeOnly?: boolean;
  /** NO_CODE_PROOF: the WhatsApp answers typed on the form, so the proof is for the number the link goes to. */
  whatsapp?: { same: boolean; value: string };
  /** NO_CODE_PROOF: "Is this their WhatsApp number?" shown between the mobile box and the proof (forms that ask it here). */
  whatsappField?: ReactNode;
}) {
  const t = useT();
  const clock = useClock();
  const noCode = useNoCodeProof('agent_form');
  const noCheck = useNoNumberCheck();
  const otp = useStaffOtp(purpose as Parameters<typeof useStaffOtp>[0]);
  if (noCode && noCheck) {
    // NUMBER_CHECK=off (owner, 17 Dec 2026): just the number, no check of any kind.
    return <UncheckedMobile value={value} onChange={onChange} label={label} error={error} codeOnly={codeOnly} whatsapp={whatsapp} whatsappField={whatsappField} />;
  }
  if (noCode) {
    return (
      <NoCodeMobile
        purpose={purpose}
        value={value}
        onChange={onChange}
        label={label}
        error={error}
        codeOnly={codeOnly}
        whatsapp={whatsapp}
        whatsappField={whatsappField}
      />
    );
  }
  if (value.requestId) {
    return (
      <div className="fld lb-field reg-full">
        <span className="lb-field__labelrow">
          <span className="reg-label">
            {label ?? t('form.mobile.label')} <span className="req">*</span>
          </span>
        </span>
        <div className="inrow">
          <input readOnly value={formatMobile(value.mobile)} aria-label={t('form.mobile.label')} />
          <span className="tag tg">✓ {t('reg.mobile.verified')}</span>
        </div>
        <span className="sub">
          {value.verifiedAt ? t('reg.mobile.checkedAt', { time: formatTimeIST(value.verifiedAt) }) : t('form.otp.verified')} ·{' '}
          <button type="button" className="reg-link-btn" onClick={() => onChange({ mobile: value.mobile, requestId: null, verifiedAt: null })}>
            {t('reg.mobile.change')}
          </button>{' '}
          {t('reg.mobile.changeNote')}
        </span>
      </div>
    );
  }
  if (codeOnly) {
    return (
      <div className="reg-full">
        <OtpVerification
          mobile={value.mobile}
          onSend={otp.send}
          onVerify={otp.verify}
          onVerified={(requestId) => onChange({ mobile: value.mobile, requestId, verifiedAt: clock().toISOString() })}
          onAlreadyRegistered={onAlreadyRegistered}
        />
      </div>
    );
  }
  return (
    <div className="reg-full">
      <MobileField
        label={label}
        value={value.mobile}
        onChange={(mobile) => onChange({ mobile, requestId: null, verifiedAt: null })}
        required
        error={error}
      />
      <OtpVerification
        mobile={value.mobile}
        onSend={otp.send}
        onVerify={otp.verify}
        onVerified={(requestId) => onChange({ mobile: value.mobile, requestId, verifiedAt: clock().toISOString() })}
        onAlreadyRegistered={onAlreadyRegistered}
      />
    </div>
  );
}

/**
 * NO_CODE_PROOF (13 Dec 2026): the mobile box with a proof instead of a code. The number the link
 * goes to is shown masked; changing the mobile or WhatsApp number makes the proof start again.
 * Everything the form kept before (draft, duplicate check) works the same: `requestId` is set once
 * the number is proved, and `proof` says how.
 */
function NoCodeMobile({
  purpose,
  value,
  onChange,
  label,
  error,
  codeOnly,
  whatsapp,
  whatsappField,
}: {
  purpose: OtpPurpose;
  value: MobileState;
  onChange: (next: MobileState) => void;
  label?: ReactNode;
  error?: ReactNode;
  codeOnly?: boolean;
  whatsapp?: { same: boolean; value: string };
  whatsappField?: ReactNode;
}) {
  const t = useT();
  const target = linkTarget(value.mobile, whatsapp);
  const proof = value.proof ?? null;
  const proved = Boolean(value.requestId && proof && proof.phone === target);

  // A check left over from a code (a resumed draft) or for another number is not a proof of this one.
  useEffect(() => {
    if (value.requestId && (!proof || proof.phone !== target)) {
      onChange({ mobile: value.mobile, requestId: null, verifiedAt: null, proof: null });
    }
    // Only when the number the link goes to, or the proof, changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, proof?.phone, value.requestId]);

  const box = proved && proof ? (
    <div className="lb-proof" role="status">
      <ProofGreen proof={proof} />
      <span className="sub">
        {t('proof.linkGoesTo', { number: maskMobile(proof.phone) })} ·{' '}
        <button type="button" className="reg-link-btn" onClick={() => onChange({ mobile: value.mobile, requestId: null, verifiedAt: null, proof: null })}>
          {t('proof.change')}
        </button>{' '}
        {t('proof.changeNote')}
      </span>
    </div>
  ) : (
    <>
      {target !== value.mobile && isValidMobile(target) && (
        <span className="warn" role="status">
          {t('proof.linkGoesToOther', { number: maskMobile(target) })}
        </span>
      )}
      <NumberProofBox
        mobile={value.mobile}
        linkPhone={target}
        purpose={purpose as ProofPurpose}
        onProven={(p) =>
          onChange({ mobile: value.mobile, requestId: `proof:${p.method ?? 'number'}`, verifiedAt: p.provedAt ?? null, proof: p })
        }
      />
    </>
  );

  if (codeOnly) return <div className="reg-full">{box}</div>;
  return (
    <div className="reg-full">
      <MobileField
        label={label}
        value={value.mobile}
        onChange={(mobile) => onChange({ mobile, requestId: null, verifiedAt: null, proof: null })}
        required
        error={error}
      />
      {whatsappField}
      {box}
    </div>
  );
}

/** The marker a number carries when there is no number check at all (NUMBER_CHECK=off, owner 17 Dec 2026). */
export const UNCHECKED_MARKER = 'unchecked';

/**
 * NUMBER_CHECK=off: a valid number counts as ready to save straight away (no code, no "Hi", no call). Keeps
 * `requestId` in step with the number so every form's "checked" logic works unchanged. Returns true when on.
 */
export function useUncheckedMobile(target: string, value: MobileState, onChange: (next: MobileState) => void): boolean {
  // Only where the agent forms use the no-code way at all (review, 17 Dec 2026: NO_CODE_GATES may leave agent_form out).
  const gate = useNoCodeProof('agent_form');
  const off = useNoNumberCheck() && gate;
  // Only the main mobile decides (17 Dec 2026): a separate WhatsApp number that is half typed or wrong must never leave
  // the form stuck on an invisible "Still needed: number proof"; the server names a bad WhatsApp number when saving.
  void target;
  const valid = isValidMobile(cleanMobileInput(value.mobile));
  useEffect(() => {
    if (!off) return;
    if (valid && value.requestId !== UNCHECKED_MARKER) onChange({ mobile: value.mobile, requestId: UNCHECKED_MARKER, verifiedAt: null, proof: null });
    if (!valid && value.requestId) onChange({ mobile: value.mobile, requestId: null, verifiedAt: null, proof: null });
    // Only when the switch, the number or its state changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [off, valid, target, value.requestId]);
  return off;
}

function UncheckedMobile({
  value,
  onChange,
  label,
  error,
  codeOnly,
  whatsapp,
  whatsappField,
}: {
  value: MobileState;
  onChange: (next: MobileState) => void;
  label?: ReactNode;
  error?: ReactNode;
  codeOnly?: boolean;
  whatsapp?: { same: boolean; value: string };
  whatsappField?: ReactNode;
}) {
  useUncheckedMobile(linkTarget(value.mobile, whatsapp), value, onChange);
  if (codeOnly) return null;
  // Owner, 18 Dec 2026 ("below that mobile number, full white space"): the number and the WhatsApp question sit in the
  // form's row beside the name, not on a row of their own.
  return (
    <>
      <MobileField label={label} value={value.mobile} onChange={(mobile) => onChange({ mobile, requestId: null, verifiedAt: null, proof: null })} required error={error} />
      {whatsappField}
    </>
  );
}

/** "WhatsApp number — ☑ Same as mobile", or a second mobile box. */
export function WhatsAppField({
  same,
  onSame,
  value,
  onChange,
  required,
  error,
}: {
  same: boolean;
  onSame: (same: boolean) => void;
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
  error?: ReactNode;
}) {
  const t = useT();
  const noCode = useNoCodeProof('agent_form');
  const nameId = useId();
  if (noCode) {
    // NO_CODE_PROOF: "Is this their WhatsApp number?" Yes / No; No asks for the number the link goes to.
    return (
      <div className="fld" role="radiogroup" aria-labelledby={nameId}>
        <span className="reg-label" id={nameId}>
          {t('proof.isWhatsApp')}
        </span>
        <div className="chk">
          <label className={same ? 'on' : ''}>
            <input type="radio" name={nameId} checked={same} onChange={() => onSame(true)} /> {t('proof.yes')}
          </label>
          <label className={!same ? 'on' : ''}>
            <input type="radio" name={nameId} checked={!same} onChange={() => onSame(false)} /> {t('proof.no')}
          </label>
        </div>
        {!same && (
          <>
            <MobileField label={t('proof.whatsappNumber')} value={value} onChange={onChange} required hint={t('proof.whatsappHint')} error={error} />
            {isValidMobile(value) && (
              <span className="warn" role="status">
                {t('proof.linkGoesTo', { number: maskMobile(value) })}
              </span>
            )}
          </>
        )}
      </div>
    );
  }
  return (
    <div className="fld">
      <span className="reg-label">
        {t('reg.whatsapp.label')}
        {required && <span className="req"> *</span>}
      </span>
      <label className={`reg-check${same ? ' on' : ''}`}>
        <input type="checkbox" checked={same} onChange={(e) => onSame(e.target.checked)} /> {t('reg.whatsapp.same')}
      </label>
      {!same && <MobileField label={t('reg.whatsapp.number')} value={value} onChange={onChange} required={required} error={error} />}
    </div>
  );
}

export function choiceOptions(t: ReturnType<typeof useT>, list: readonly Choice[]) {
  return list.map((c) => ({ value: c.value, label: t(c.label) }));
}

export interface PlaceState {
  area: string;
  pincode: string;
  latitude: number | null;
  longitude: number | null;
}


/**
 * Area (from the list, or "+ Add area") · PIN code. Owner, 19 Dec 2026: "remove the set pin completely … so that we can
 * just add our own area names and pin code". There is no map pin and no address search: picking an area starts the
 * position at the area's centre (when the list has one) and a full PIN code at the middle of the listed areas with that
 * PIN code; with neither, the server places the record at its area's or PIN code's centre (every Karnataka PIN code).
 * A full Karnataka PIN code shows its district beside it ("Mysuru").
 */
export function PlaceFields({
  value,
  onChange,
  errors,
  pinOptional,
}: {
  value: PlaceState;
  onChange: (next: PlaceState) => void;
  errors?: { area?: string; pincode?: string };
  /** 28 Dec 2026: the business and job seeker forms do not ask for a PIN code before saving. */
  pinOptional?: boolean;
}) {
  const t = useT();
  const options = useFormOptions();
  // The position the PIN code placed (not the area's): a corrected PIN code moves it again.
  const [autoPin, setAutoPin] = useState(false);
  const areas = options.data?.areas ?? [];
  // Owner, 18 Dec 2026: a missing area is added from the form ("+ Add area").
  const addArea = useAddArea();
  const [addAreaProblem, setAddAreaProblem] = useState<string | null>(null);
  const district = usePincodeDistrict(value.pincode);
  const hasPin = value.latitude !== null && value.longitude !== null;
  return (
    <>
      <SelectField
        label={t('reg.area.label')}
        required
        value={value.area}
        onChange={(area) => {
          const found = areas.find((a) => a.name === area);
          setAutoPin(false);
          // An area with no centre yet (0, 0) leaves the position as it is.
          const centre = found && (found.latitude !== 0 || found.longitude !== 0);
          onChange({
            area,
            pincode: value.pincode || found?.pincode || '',
            latitude: centre ? found.latitude : value.latitude,
            longitude: centre ? found.longitude : value.longitude,
          });
        }}
        options={areas.map((a) => ({ value: a.name, label: a.name }))}
        placeholder={options.isLoading ? t('common.loading') : t('reg.area.choose')}
        hint={addAreaProblem ?? undefined}
        searchable
        onOtherText={(text) => {
          setAddAreaProblem(null);
          addArea(text, value.pincode)
            .then((added) => {
              const hasCentre = added.latitude !== 0 || added.longitude !== 0;
              onChange({
                area: added.name,
                pincode: value.pincode || added.pincode || '',
                latitude: hasCentre ? added.latitude : value.latitude,
                longitude: hasCentre ? added.longitude : value.longitude,
              });
            })
            .catch((e: unknown) => setAddAreaProblem(isApiError(e) && !e.isNetworkError ? e.message : t('error.server')));
        }}
        otherLabel={(text) => t('form.select.addArea', { text })}
        error={errors?.area}
      />
      <PincodeField
        required={!pinOptional}
        value={value.pincode}
        onChange={(pincode) => {
          // A position the area gave stays; one the PIN code gave follows the PIN code.
          if (hasPin && !autoPin) return onChange({ ...value, pincode });
          const centre = centreOfPincode(areas, pincode);
          setAutoPin(Boolean(centre));
          if (centre) return onChange({ ...value, pincode, ...centre });
          onChange(hasPin ? { ...value, pincode, latitude: null, longitude: null } : { ...value, pincode });
        }}
        resolvedLabel={district ?? undefined}
        error={errors?.pincode}
      />
    </>
  );
}

/** The district of a full Karnataka PIN code ("Mysuru", "Bengaluru Urban"), or null while typing, unknown or offline. */
export function usePincodeDistrict(pincode: string): string | null {
  const full = /^\d{6}$/.test(pincode);
  const q = useQuery({
    queryKey: ['call-registration', 'pincode', pincode],
    queryFn: () => api.get<{ district: string }>(`/screens/call-registration/pincode/${pincode}`),
    enabled: full,
    staleTime: 24 * 60 * 60_000,
    retry: false,
  });
  return full && q.isSuccess ? q.data.district || null : null;
}

/** The middle of the listed areas (with a centre) that have this PIN code, or null (not 6 digits, or none). */
export function centreOfPincode(
  areas: readonly { pincode?: string | null; latitude: number; longitude: number }[],
  pincode: string,
): { latitude: number; longitude: number } | null {
  if (!/^\d{6}$/.test(pincode)) return null;
  const points = areas.filter((a) => a.pincode === pincode && (a.latitude !== 0 || a.longitude !== 0));
  if (points.length === 0) return null;
  const round = (n: number) => Math.round(n * 1e6) / 1e6;
  return {
    latitude: round(points.reduce((sum, a) => sum + a.latitude, 0) / points.length),
    longitude: round(points.reduce((sum, a) => sum + a.longitude, 0) / points.length),
  };
}

/** Chips with × and a "+ Add" picker (preferred areas, spoken languages, extras…). */
export function ChipPicker({
  label,
  values,
  options,
  onChange,
  addLabel,
  required,
  max,
  error,
  onAddNew,
  addNewLabel,
}: {
  label: ReactNode;
  values: string[];
  options: { value: string; label: string }[];
  onChange: (values: string[]) => void;
  addLabel: string;
  required?: boolean;
  max?: number;
  error?: ReactNode;
  /** Owner, 18 Dec 2026: typed text that matches nothing is added as a new one (e.g. an area); returns its value. */
  onAddNew?: (text: string) => Promise<string>;
  addNewLabel?: (text: string) => string;
}) {
  const t = useT();
  const allRemaining = options.filter((o) => !values.includes(o.value));
  // Long lists (areas): type and the matches pop up; a click adds it (owner, 17 Dec 2026).
  const withSearch = allRemaining.length > SEARCHABLE_FROM || Boolean(onAddNew);
  const [addProblem, setAddProblem] = useState<string | null>(null);
  const remaining = allRemaining;
  const labelOf = (v: string) => options.find((o) => o.value === v)?.label ?? v;
  return (
    <div className="fld" role="group" aria-label={typeof label === 'string' ? label : undefined} data-missing={error ? 'true' : undefined}>
      <span className="reg-label">
        {label}
        {required && <span className="req"> *</span>}
      </span>
      <div className="chk">
        {values.map((v) => (
          <span key={v} className="reg-chip">
            {labelOf(v)}
            <button type="button" aria-label={t('reg.chip.remove', { item: labelOf(v) })} onClick={() => onChange(values.filter((x) => x !== v))}>
              ×
            </button>
          </span>
        ))}
        {withSearch && (max === undefined || values.length < max) && (
          <SearchPopup
            options={allRemaining}
            onPick={(v) => onChange([...values, v])}
            onOther={
              onAddNew
                ? (text) => {
                    setAddProblem(null);
                    onAddNew(text)
                      .then((v) => onChange(values.includes(v) ? values : [...values, v]))
                      .catch((e: unknown) => setAddProblem(isApiError(e) && !e.isNetworkError ? e.message : t('error.server')));
                  }
                : undefined
            }
            otherLabel={addNewLabel}
            placeholder={addLabel}
          />
        )}
        {!withSearch && remaining.length > 0 && (max === undefined || values.length < max) && (
          <span className="reg-chip-add">
            <SearchSelect
              aria-label={addLabel}
              value=""
              onChange={(e) => {
                if (e.target.value) onChange([...values, e.target.value]);
              }}
            >
              <option value="">+ {addLabel}</option>
              {remaining.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </SearchSelect>
          </span>
        )}
      </div>
      {(error || addProblem) && (
        <span className="vno" role="alert">
          {error ?? addProblem}
        </span>
      )}
    </div>
  );
}

/** Where "Already registered — open it" goes for each kind of record. */
export function useRecordPath() {
  const to = useScreenPath();
  return (type: string | undefined, code: string, id?: string) => {
    if (type === 'business') return `${to('CA13b-BusinessSaved')}?id=${encodeURIComponent(id ?? code)}`;
    if (type === 'referral') return `${to('CA15b-ReferralSaved')}?id=${encodeURIComponent(id ?? code)}`;
    return to('CA08c-InProgress', { id: id ?? code });
  };
}

/** CA08x: "This number is already registered" with the record it belongs to. */
export function AlreadyRegistered({
  record,
  what,
  onUseDifferent,
}: {
  record: { type?: string; code?: string };
  what: 'number' | 'document';
  onUseDifferent: () => void;
}) {
  const t = useT();
  const pathFor = useRecordPath();
  const found = useQuery({
    queryKey: ['screens-call-registration', 'record', record.code],
    queryFn: () => lookupRecord(record.code!),
    enabled: Boolean(record.code),
    retry: false,
  });
  const r: ExistingRecord | undefined = found.data;
  const typeLabel =
    record.type === 'business' ? t('reg.dup.business') : record.type === 'referral' ? t('reg.dup.referral') : t('reg.dup.jobSeeker');
  return (
    <div className="reg-dup" role="alert">
      <div className="warn">
        <strong>{what === 'number' ? t('reg.dup.title') : t('reg.dup.titleDocument')}</strong>
        {record.code ? (
          <>
            {' · '}
            {t('reg.dup.belongsTo', { type: typeLabel })} <strong>{r ? `${r.name} · ${r.code}` : record.code}</strong>
            {r && (
              <>
                {' '}
                ({r.registeredBy
                  ? t('reg.dup.registeredBy', { date: formatDateIST(r.registeredAt), name: r.registeredBy })
                  : t('reg.dup.registeredOn', { date: formatDateIST(r.registeredAt) })}
                )
              </>
            )}
          </>
        ) : (
          <> · {t('reg.dup.notVisible')}</>
        )}
      </div>
      <div className="reg-actions" style={{ marginTop: 12 }}>
        {record.code && (
          <ButtonLink variant="primary" to={pathFor(record.type, record.code, r?.id)}>
            {r ? t('reg.dup.openNamed', { name: r.name.split(/\s+/)[0] }) : t('form.otp.alreadyRegistered')}
          </ButtonLink>
        )}
        <Button onClick={onUseDifferent}>{what === 'number' ? t('reg.dup.useDifferent') : t('reg.dup.edit')}</Button>
      </div>
      <p className="muted">{t('reg.dup.note')}</p>
    </div>
  );
}

/** "Draft restored" note with Discard. */
export function DraftNote({ restored, onDiscard }: { restored: boolean; onDiscard: () => void }) {
  const t = useT();
  const [asking, setAsking] = useState(false);
  if (!restored) return null;
  return (
    <div className="reg-hint reg-draft" role="status">
      <span>{t('reg.draft.restored')}</span>
      <button type="button" className="reg-link-btn danger" onClick={() => setAsking(true)}>
        {t('reg.draft.discard')}
      </button>
      <Modal
        open={asking}
        onClose={() => setAsking(false)}
        title={t('reg.drafts.discardTitle')}
        footer={
          <>
            <Button onClick={() => setAsking(false)}>{t('common.cancel')}</Button>
            <Button
              variant="danger"
              onClick={() => {
                setAsking(false);
                onDiscard();
              }}
            >
              {t('reg.drafts.discardYes')}
            </Button>
          </>
        }
      >
        <p>{t('reg.draft.discardBody')}</p>
      </Modal>
    </div>
  );
}

export function RequiredNote() {
  const t = useT();
  return (
    <span className="sub">
      <span className="req">*</span> {t('reg.requiredNote')}
    </span>
  );
}


