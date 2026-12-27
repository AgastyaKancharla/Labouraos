import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { FieldShell, MobileField } from '../../../components/fields';
import { TopBar } from '../../../components/TopBar';
import type { MessageKey } from '../../../i18n/en';
import { useT } from '../../../i18n/I18nProvider';
import { formatDateTimeIST } from '../../../lib/format/date';
import { isValidMobile } from '../../../lib/format/phone';
import { canRetry, errorKey, phoneFromState, REASON_MAX, REASON_MIN, sendHelp, type HelpAction, type HelpAnswer } from './help';

/**
 * App sign-in help (owner's call, 25 Dec 2026), for a Team Lead, Manager and the CEO. The Laboura app signs people in with
 * the mobile number and a PIN, so a number is not proven: a record the office made on a call joins the app, and a forgotten
 * PIN is set again, only after a staff member checked on a call that it is the person.
 * Form → confirm (last 4 digits only) → until when the person can set a new PIN and what to tell them. Once the request is
 * sent, the whole number is never shown again: the answer keeps the last 4 digits, and "Start again" empties the box.
 */
const ACTIONS: ReadonlyArray<{ key: HelpAction; label: MessageKey; hint: MessageKey }> = [
  { key: 'join', label: 'asi.join', hint: 'asi.joinHint' },
  { key: 'forgot', label: 'asi.forgot', hint: 'asi.forgotHint' },
];

const KIND_KEY: Record<string, MessageKey> = {
  job_seeker: 'asi.kind.job_seeker',
  business: 'asi.kind.business',
  referral: 'asi.kind.referral',
};

interface Done {
  answer: HelpAnswer;
  last4: string;
}

const STACK = { display: 'grid', gap: 14, maxWidth: 560 } as const;
const ROW = { display: 'flex', gap: 8, flexWrap: 'wrap' } as const;

export default function AppSignInHelp() {
  const t = useT();
  const location = useLocation();
  const navigate = useNavigate();
  const [phone, setPhone] = useState(() => phoneFromState(location.state) ?? '');
  const [action, setAction] = useState<HelpAction | null>(null);
  const [checked, setChecked] = useState(false);
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState<Done | null>(null);

  // The number a person's page brought is in the form now: take it out of the browser history.
  useEffect(() => {
    if (phoneFromState(location.state)) navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null });
  }, [location, navigate]);

  const save = useMutation({
    mutationFn: async (chosen: HelpAction): Promise<Done> => {
      const last4 = phone.slice(-4);
      const answer = await sendHelp(chosen, { phone, reason: reason.trim() });
      return { answer, last4 };
    },
    onSuccess: (result) => {
      setDone(result);
      setPhone('');
      setReason('');
      setChecked(false);
      setAction(null);
      setConfirming(false);
    },
  });

  const ready = isValidMobile(phone) && action !== null && checked && reason.trim().length >= REASON_MIN;
  const startAgain = () => {
    save.reset();
    setPhone('');
    setChecked(false);
    setConfirming(false);
  };

  return (
    <div className="lb-page">
      <TopBar icon="loginCodes" iconTone="cyan" title={t('screen.App-SignInHelp')} subtitle={t('asi.subtitle')} />
      {done ? (
        <DoneCard done={done} onAnother={() => { save.reset(); setDone(null); }} />
      ) : confirming && action ? (
        <Card title={t('asi.confirmTitle')} aria-label={t('asi.confirmTitle')}>
          <div style={STACK} data-testid="asi-confirm">
            <p style={{ margin: 0, fontWeight: 700 }}>{t(action === 'join' ? 'asi.confirm.join' : 'asi.confirm.forgot', { last4: phone.slice(-4) })}</p>
            <p className="sub" style={{ margin: 0 }}>{t(action === 'join' ? 'asi.effect.join' : 'asi.effect.forgot')}</p>
            {save.error && (
              <p className="vno" role="alert" style={{ margin: 0 }}>
                {t(errorKey(save.error, action))}
              </p>
            )}
            <div style={ROW}>
              {save.error ? (
                <>
                  {canRetry(save.error) && (
                    <Button variant="primary" onClick={() => save.mutate(action)}>
                      {t('common.retry')}
                    </Button>
                  )}
                  <Button onClick={startAgain}>{t('asi.startAgain')}</Button>
                </>
              ) : (
                <>
                  <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(action)}>
                    {t(action === 'join' ? 'asi.yes.join' : 'asi.yes.forgot')}
                  </Button>
                  <Button disabled={save.isPending} onClick={() => setConfirming(false)}>
                    {t('common.back')}
                  </Button>
                </>
              )}
            </div>
          </div>
        </Card>
      ) : (
        <Card title={t('asi.form')}>
          <form
            aria-label={t('asi.form')}
            noValidate
            style={STACK}
            onSubmit={(e) => {
              e.preventDefault();
              if (ready) setConfirming(true);
            }}
          >
            <MobileField label={t('asi.phone')} hint={t('asi.phoneHint')} value={phone} onChange={setPhone} required />
            <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 8 }}>
              <legend style={{ fontSize: 12, fontWeight: 700, padding: 0, marginBottom: 6 }}>{t('asi.need')}</legend>
              {ACTIONS.map((a) => (
                <div key={a.key}>
                  <label className={action === a.key ? 'opt on' : 'opt'}>
                    <input type="radio" name="asi-action" value={a.key} checked={action === a.key} onChange={() => setAction(a.key)} />
                    {t(a.label)}
                  </label>
                  <span className="sub">{t(a.hint)}</span>
                </div>
              ))}
            </fieldset>
            <div>
              <p style={{ margin: '0 0 6px' }}>{t('asi.check')}</p>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} required />
                {t('asi.checkTick')}
              </label>
            </div>
            <FieldShell label={t('asi.reason')} hint={t('asi.reasonHint')} required>
              {({ inputId, describedBy }) => (
                <textarea id={inputId} rows={3} maxLength={REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} aria-describedby={describedBy} required />
              )}
            </FieldShell>
            <div style={ROW}>
              <Button type="submit" variant="primary" disabled={!ready}>
                {t('asi.next')}
              </Button>
            </div>
          </form>
        </Card>
      )}
    </div>
  );
}

function DoneCard({ done, onAnother }: { done: Done; onAnother: () => void }) {
  const t = useT();
  const { answer, last4 } = done;
  const records = (answer.linked ?? []).map((r) => t(KIND_KEY[r.kind] ?? 'asi.kind.other', { code: r.code })).join(', ');
  return (
    <Card title={t('asi.done')}>
      <div style={STACK} data-testid="asi-done">
        <p role="status" style={{ margin: 0, fontWeight: 700 }}>
          {t('asi.doneUntil', { last4, time: formatDateTimeIST(answer.allowedUntil) })}
        </p>
        {records && <p style={{ margin: 0 }}>{t('asi.joined', { records })}</p>}
        <div>
          <p style={{ margin: '0 0 6px', fontWeight: 700 }}>{t('asi.tell')}</p>
          <ol style={{ margin: 0, paddingLeft: 20 }}>
            <li>{t('asi.tell1')}</li>
            <li>{t('asi.tell2')}</li>
            <li>{t('asi.tell3')}</li>
          </ol>
        </div>
        <p className="sub" style={{ margin: 0 }}>{t('asi.missed')}</p>
        <div style={ROW}>
          <Button variant="primary" onClick={onAnother}>
            {t('asi.another')}
          </Button>
        </div>
      </div>
    </Card>
  );
}
