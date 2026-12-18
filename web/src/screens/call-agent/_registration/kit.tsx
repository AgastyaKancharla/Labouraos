import { useEffect, useId, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { PinMap } from '../../../components/PinMap';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { Button, ButtonLink } from '../../../components/Button';
import { Modal } from '../../../components/Modal';
import { Skeleton } from '../../../components/Skeleton';
import { MobileField, OtpVerification, PincodeField, SelectField, TextField, useStaffOtp } from '../../../components/fields';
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
import { DEFAULT_AREA_AUTO_FILL_MAX_METERS, distanceText, nearestArea } from './nearestArea';
import './registration.css';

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

const ICON: Record<StepState, { cls: string; glyph: string; label: MessageKey }> = {
  done: { cls: 'g', glyph: '✓', label: 'reg.step.done' },
  confirming: { cls: 'a', glyph: '…', label: 'reg.step.confirming' },
  in_progress: { cls: 'a', glyph: '…', label: 'reg.step.waiting' },
  stuck: { cls: 'r', glyph: '✗', label: 'reg.step.stuck' },
  not_started: { cls: 'n', glyph: '–', label: 'reg.step.notStarted' },
};

/** One row of the status panel: ✓ done · … sent, waiting · ✗ stuck · – not started. */
export function StepRow({ state, title, detail, action }: { state: StepState; title: ReactNode; detail?: ReactNode; action?: ReactNode }) {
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
}: {
  same: boolean;
  onSame: (same: boolean) => void;
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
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
            <MobileField label={t('proof.whatsappNumber')} value={value} onChange={onChange} required hint={t('proof.whatsappHint')} />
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
      {!same && <MobileField label={t('reg.whatsapp.number')} value={value} onChange={onChange} required={required} />}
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

/** Parses "12.91, 77.61" or a Google Maps link (…@12.91,77.61… / ?q=12.91,77.61). */
export function parseLatLng(text: string): { latitude: number; longitude: number } | null {
  const m = text.match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/);
  if (!m) return null;
  const latitude = Number(m[1]);
  const longitude = Number(m[2]);
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}

/**
 * Area (from the list) · Pincode (fills the city) · Map pin. Picking an area
 * fills its usual pincode and starts the pin at the area's centre; "change"
 * takes exact coordinates or a shared maps link.
 */
export function PlaceFields({
  value,
  onChange,
  pinRequired = true,
  errors,
  areaFromPin = false,
}: {
  value: PlaceState;
  onChange: (next: PlaceState) => void;
  pinRequired?: boolean;
  errors?: { area?: string; pincode?: string; pin?: string };
  /**
   * Businesses (guide, 14 Nov): setting the map pin fills in the nearest area
   * whose centre is within the Settings distance (1 km); with none that close
   * the agent must pick one, and the picker says so.
   */
  areaFromPin?: boolean;
}) {
  const t = useT();
  const options = useFormOptions();
  const [pinOpen, setPinOpen] = useState(false);
  const [pinText, setPinText] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  // 21 Nov (rev 204): what the typed address, Google Maps link or coordinates point at, to confirm on the map.
  const [found, setFound] = useState<LocatedPin | null>(null);
  const [finding, setFinding] = useState(false);
  // The area name the pin filled in, so a later pin can replace it (never one the agent picked).
  const [autoArea, setAutoArea] = useState<string | null>(null);
  // The pin the PIN code placed (not one the agent set): a corrected PIN code moves it again.
  const [autoPin, setAutoPin] = useState(false);
  const areas = options.data?.areas ?? [];
  // Owner, 18 Dec 2026: a missing area is added from the form ("+ Add area").
  const addArea = useAddArea();
  const [addAreaProblem, setAddAreaProblem] = useState<string | null>(null);
  const maxMeters = options.data?.areaAutoFillMaxMeters ?? DEFAULT_AREA_AUTO_FILL_MAX_METERS;
  const city = value.pincode.length === 6 && /^560(\d{3})$/.test(value.pincode) && Number(value.pincode) <= 560300 ? options.data?.city ?? 'Bengaluru' : null;
  const hasPin = value.latitude !== null && value.longitude !== null;
  const near = areaFromPin && hasPin ? nearestArea(areas, { latitude: value.latitude!, longitude: value.longitude! }, maxMeters) : null;
  const noneNear = areaFromPin && hasPin && areas.length > 0 && !near;
  const areaHint = !areaFromPin
    ? undefined
    : autoArea && value.area === autoArea
      ? t('reg.area.fromPin', { distance: distanceText(maxMeters) })
      : noneNear && !value.area
        ? t('reg.area.noneNear', { distance: distanceText(maxMeters) })
        : undefined;
  const placePin = (pin: { latitude: number; longitude: number }, lookedUpPincode?: string | null) => {
    setAutoPin(false);
    // The lookup's PIN code fills an empty one only; a PIN code already typed stays.
    const base = lookedUpPincode && !value.pincode ? { ...value, pincode: lookedUpPincode } : value;
    if (!areaFromPin) return onChange({ ...base, ...pin });
    const near = nearestArea(areas, pin, maxMeters);
    const picked = value.area && value.area !== autoArea;
    if (picked) return onChange({ ...base, ...pin });
    setAutoArea(near?.name ?? null);
    onChange({ ...base, ...pin, area: near?.name ?? '', pincode: base.pincode || near?.pincode || '' });
  };
  const findPin = async () => {
    const text = pinText.trim();
    setPinError(null);
    setFound(null);
    if (!text) {
      setPinError(t('reg.pin.empty'));
      return;
    }
    setFinding(true);
    try {
      setFound(await locatePin(text));
    } catch (e) {
      // Offline or the lookup is down: plain coordinates still work, as before.
      const local = parseLatLng(text);
      if (local && (!isApiError(e) || e.isNetworkError || e.status >= 500 || e.status === 429)) {
        setFound({ ...local, source: 'coordinates', placeName: null, matched: null, address: null, shortLink: false });
      } else {
        setPinError(isApiError(e) && !e.isNetworkError ? e.message : t('reg.pin.invalid'));
      }
    } finally {
      setFinding(false);
    }
  };
  return (
    <>
      <SelectField
        label={t('reg.area.label')}
        required
        value={value.area}
        onChange={(area) => {
          const found = areas.find((a) => a.name === area);
          setAutoArea(null);
          setAutoPin(false);
          // A business keeps its own map pin; other forms start the pin at the area's centre.
          const keepPin = areaFromPin && hasPin;
          onChange({
            area,
            pincode: value.pincode || found?.pincode || '',
            // An area added from a form has no centre yet (0, 0): the pin stays as it is.
            latitude: found && !keepPin && (found.latitude !== 0 || found.longitude !== 0) ? found.latitude : value.latitude,
            longitude: found && !keepPin && (found.latitude !== 0 || found.longitude !== 0) ? found.longitude : value.longitude,
          });
        }}
        options={areas.map((a) => ({ value: a.name, label: a.name }))}
        placeholder={options.isLoading ? t('common.loading') : t('reg.area.choose')}
        hint={addAreaProblem ?? areaHint}
        searchable
        onOtherText={(text) => {
          setAddAreaProblem(null);
          addArea(text, value.pincode)
            .then((added) => {
              setAutoArea(null);
              const hasCentre = added.latitude !== 0 || added.longitude !== 0;
              onChange({
                area: added.name,
                pincode: value.pincode || added.pincode || '',
                latitude: hasCentre && !(areaFromPin && hasPin) ? added.latitude : value.latitude,
                longitude: hasCentre && !(areaFromPin && hasPin) ? added.longitude : value.longitude,
              });
            })
            .catch((e: unknown) => setAddAreaProblem(isApiError(e) && !e.isNetworkError ? e.message : t('error.server')));
        }}
        otherLabel={(text) => t('form.select.addArea', { text })}
        error={errors?.area ? (noneNear ? t('reg.area.noneNear', { distance: distanceText(maxMeters) }) : errors.area) : undefined}
      />
      <PincodeField
        required
        value={value.pincode}
        onChange={(pincode) => {
          // Owner, 18 Dec 2026 ("set pin is not working"): with no pin yet, a full PIN code places the pin at the middle
          // of the listed areas with that PIN code, so a new area never needs the map search.
          if (hasPin && !autoPin) return onChange({ ...value, pincode });
          const centre = centreOfPincode(areas, pincode);
          setAutoPin(Boolean(centre));
          if (centre) return onChange({ ...value, pincode, ...centre });
          // A PIN code placed the pin earlier and the new one matches no listed area: the old point no longer fits.
          onChange(hasPin ? { ...value, pincode, latitude: null, longitude: null } : { ...value, pincode });
        }}
        resolvedLabel={city ?? undefined}
        error={errors?.pincode}
      />
      <div className="fld">
        <span className="reg-label">
          {t('reg.pin.label')}
          {pinRequired ? <span className="req"> *</span> : <span className="sub"> ({t('common.optional')})</span>}
        </span>
        <Button
          onClick={() => {
            setPinText(hasPin ? `${value.latitude}, ${value.longitude}` : '');
            setPinError(null);
            setFound(null);
            setPinOpen(true);
          }}
        >
          📍 {hasPin ? t('reg.pin.setChange') : pinRequired ? t('reg.pin.set') : t('reg.pin.setOptional')}
        </Button>
        {hasPin && <span className="sub">{t('reg.pin.at', { lat: value.latitude!.toFixed(4), lng: value.longitude!.toFixed(4) })}</span>}
        {errors?.pin && (
          <span className="vno" role="alert">
            {errors.pin}
          </span>
        )}
      </div>
      <Modal
        open={pinOpen}
        onClose={() => setPinOpen(false)}
        title={t('reg.pin.title')}
        width={560}
        footer={
          <>
            <Button onClick={() => setPinOpen(false)}>{t('common.cancel')}</Button>
            {found ? (
              <>
                <Button onClick={() => setFound(null)}>{t('reg.pin.searchAgain')}</Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    placePin({ latitude: found.latitude, longitude: found.longitude }, found.address?.pincode ?? null);
                    setPinOpen(false);
                  }}
                >
                  {t('reg.pin.useThis')}
                </Button>
              </>
            ) : (
              <Button variant="primary" onClick={() => void findPin()} loading={finding}>
                {t('reg.pin.find')}
              </Button>
            )}
          </>
        }
      >
        <p className="muted">{t('reg.pin.helpAny')}</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void findPin();
          }}
        >
          <TextField
            label={t('reg.pin.findLabel')}
            value={pinText}
            onChange={(v) => {
              setPinText(v);
              setFound(null);
              setPinError(null);
            }}
            error={pinError ?? undefined}
            placeholder={t('reg.pin.findPlaceholder')}
            autoComplete="off"
          />
        </form>
        {found && (
          <div className="lb-pin-confirm" data-testid="pin-confirm">
            <PinMap latitude={found.latitude} longitude={found.longitude} label={t('reg.pin.mapLabel')} />
            <strong>{t('reg.pin.isRight')}</strong>
            <span className="sub">
              {found.matched ?? found.placeName ?? t('reg.pin.at', { lat: found.latitude.toFixed(5), lng: found.longitude.toFixed(5) })}
            </span>
            <span className="sub">
              {t(found.source === 'address' ? 'reg.pin.fromAddress' : found.source === 'link' ? 'reg.pin.fromLink' : 'reg.pin.fromCoords', {
                lat: found.latitude.toFixed(5),
                lng: found.longitude.toFixed(5),
              })}
            </span>
          </div>
        )}
      </Modal>
    </>
  );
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

/** What POST /maps-link/locate answers (21 Nov, rev 204). */
export interface LocatedPin {
  latitude: number;
  longitude: number;
  source: 'coordinates' | 'link' | 'address';
  placeName: string | null;
  matched: string | null;
  address: {
    pincode: string | null;
    area: string | null;
    city: string | null;
    displayName: string | null;
    /** 22 Nov: the road (and neighbourhood), the house number and the area in words. */
    street?: string | null;
    shopNumber?: string | null;
    locality?: string | null;
  } | null;
  shortLink: boolean;
}

/**
 * The one reader for every map pin (rev 204): a typed address (OpenStreetMap,
 * Bengaluru first), any Google Maps link (short links opened on the server)
 * or coordinates.
 */
export function locatePin(text: string): Promise<LocatedPin> {
  return api.post<LocatedPin>('/maps-link/locate', { text });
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
    <div className="fld" role="group" aria-label={typeof label === 'string' ? label : undefined}>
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
            <select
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
            </select>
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
  if (!restored) return null;
  return (
    <div className="reg-hint reg-draft" role="status">
      <span>{t('reg.draft.restored')}</span>
      <button type="button" className="reg-link-btn danger" onClick={onDiscard}>
        {t('reg.draft.discard')}
      </button>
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

/** What "Yes, fill the address" hands the form (22 Nov). */
export interface AddressFill {
  street: string | null;
  place: PlaceState;
  filled: string[];
}

/**
 * The address step in the consoles (Master Guide rev 208, 22 Nov): the call
 * agent is not at the shop, so he types the address or pastes the Google Maps
 * link the owner shared (the server tries shorter and shorter queries, and
 * Google Places when its key is set), checks the pin and the address in words
 * on a small map, and "Yes, fill the address" fills the street, area, PIN code
 * and pin. He then adds the shop number, floor or street himself.
 */
export function AddressFinder({ value, onUse }: { value: PlaceState; onUse: (fill: AddressFill) => void }) {
  const t = useT();
  const options = useFormOptions();
  const [text, setText] = useState('');
  const [found, setFound] = useState<LocatedPin | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const areas = options.data?.areas ?? [];
  const maxMeters = options.data?.areaAutoFillMaxMeters ?? DEFAULT_AREA_AUTO_FILL_MAX_METERS;
  const find = async () => {
    setError(null);
    setFound(null);
    setNote(null);
    if (!text.trim()) return setError(t('reg.addr.empty'));
    setBusy(true);
    try {
      setFound(await locatePin(text.trim()));
    } catch (e) {
      setError(isApiError(e) && !e.isNetworkError ? e.message : t('reg.pin.invalid'));
    } finally {
      setBusy(false);
    }
  };
  const use = (pin: LocatedPin) => {
    const a = pin.address;
    const words = [a?.area, a?.locality].filter((x): x is string => Boolean(x)).map((x) => x.toLowerCase());
    const listed =
      areas.find((x) => words.some((w) => w === x.name.toLowerCase())) ??
      areas.find((x) => words.some((w) => w.includes(x.name.toLowerCase()) || x.name.toLowerCase().includes(w))) ??
      nearestArea(areas, pin, maxMeters);
    const filled: string[] = [];
    if (a?.street) filled.push(t('reg.biz.street'));
    if (listed) filled.push(t('reg.area.label'));
    if (a?.pincode || listed?.pincode) filled.push(t('form.pincode.label'));
    filled.push(t('reg.pin.label'));
    onUse({
      street: a?.street ?? null,
      place: { area: listed?.name ?? value.area, pincode: a?.pincode ?? listed?.pincode ?? value.pincode, latitude: pin.latitude, longitude: pin.longitude },
      filled,
    });
    setNote(t('reg.addr.filled', { fields: filled.join(', ') }));
    setFound(null);
  };
  return (
    <div className="fld reg-addr-finder" data-testid="address-finder">
      {/* Owner, 18 Dec 2026 ("address has become one headache"): the box and its Find button on one line; the example is
          a plain hint, never text that looks already typed in. */}
      <form
        className="reg-addr-line"
        onSubmit={(e) => {
          e.preventDefault();
          void find();
        }}
      >
        <TextField
          label={t('reg.addr.findLabel')}
          value={text}
          onChange={(v) => {
            setText(v);
            setFound(null);
            setError(null);
          }}
          error={error ?? undefined}
          placeholder={t('reg.addr.findPlaceholder')}
          autoComplete="off"
        />
        {!found && (
          <Button type="submit" loading={busy}>
            📍 {busy ? t('reg.addr.finding') : t('reg.addr.find')}
          </Button>
        )}
      </form>
      {found ? (
        <div className="lb-pin-confirm" data-testid="address-preview">
          <PinMap latitude={found.latitude} longitude={found.longitude} label={t('reg.pin.mapLabel')} />
          <strong>{t('reg.addr.check')}</strong>
          <span className="sub" data-testid="address-words">
            {found.matched ?? found.address?.displayName ?? found.placeName ?? t('reg.pin.at', { lat: found.latitude.toFixed(5), lng: found.longitude.toFixed(5) })}
          </span>
          <div className="reg-row">
            <Button onClick={() => setFound(null)}>{t('reg.addr.again')}</Button>
            <Button variant="primary" onClick={() => use(found)}>
              {t('reg.addr.use')}
            </Button>
          </div>
        </div>
      ) : null}
      {note ? (
        <span className="sub" role="status" data-testid="address-filled">
          {note}
        </span>
      ) : null}
    </div>
  );
}
