import { useState, type ReactNode } from 'react';
import { Button } from '../../../components/Button';
import { Modal } from '../../../components/Modal';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { keepNumberAnswer } from '../../../phone/numberAnswer';
import { usePhone } from '../../../phone/PhoneProvider';
import { useRegistrationHost } from './RegistrationHost';

interface Similar { type: 'job_seeker' | 'business' | 'chat'; code: string | null; name: string | null; last4: string }
interface Check { callLast4: string | null; similar: Similar[] }
interface Asking extends Check { mobile: string; chatLast4: string | null; callId: string | null; save: () => void }

/**
 * Owner, 31 Dec 2026: numbers typed by hand were saved wrong. Before a registration is saved, the number is compared with
 * the call or chat it comes from and with saved numbers one digit away, and the agent is asked. It never blocks: a check
 * that fails saves as before. Render `dialog` on the form.
 */
export function useNumberGuard(): { ask: (input: { mobile: string; name: string }, save: () => void) => void; dialog: ReactNode; checking: boolean } {
  const t = useT();
  const phone = usePhone();
  const host = useRegistrationHost();
  const [asking, setAsking] = useState<Asking | null>(null);
  const [checking, setChecking] = useState(false);
  const call = phone?.callContext ?? phone?.endedCall ?? null;
  const callId = call?.callRecordId && !call.subject?.type ? call.callRecordId : null;

  const ask = (input: { mobile: string; name: string }, save: () => void) => {
    if (checking) return;
    const mobile = input.mobile.replace(/\D/g, '').slice(-10);
    const chatLast4 = host?.chatMobile && host.chatMobile !== mobile ? host.chatMobile.slice(-4) : null;
    setChecking(true);
    void api
      .post<Check>('/screens/call-registration/number-check', { mobile, name: input.name, ...(callId ? { callId } : {}) })
      .catch(() => ({ callLast4: null, similar: [] }) as Check)
      .then((found) => {
        setChecking(false);
        const similar = Array.isArray(found?.similar) ? found.similar : [];
        const callLast4 = found?.callLast4 ?? null;
        if (!chatLast4 && !callLast4 && similar.length === 0) save();
        else setAsking({ mobile, chatLast4, callLast4, similar, callId, save });
      });
  };

  const go = (answer: 'same_person' | 'another_person') => {
    if (!asking) return;
    if (asking.callLast4 && asking.callId) keepNumberAnswer(asking.callId, answer);
    setAsking(null);
    asking.save();
  };

  const dialog = asking && (
    <Modal
      open
      onClose={() => setAsking(null)}
      title={t('reg.numberGuard.title')}
      footer={
        <>
          <Button variant="primary" onClick={() => setAsking(null)}>{t('reg.numberGuard.fix')}</Button>
          <Button onClick={() => go('same_person')}>{t(asking.callLast4 || asking.chatLast4 ? 'reg.numberGuard.second' : 'reg.numberGuard.right')}</Button>
          {asking.callLast4 && <Button onClick={() => go('another_person')}>{t('reg.numberGuard.another')}</Button>}
        </>
      }
    >
      <p>{t('reg.numberGuard.typed')} <strong>{asking.mobile.replace(/(\d{5})(\d{5})/, '$1 $2')}</strong></p>
      {asking.callLast4 && <p>{t('reg.numberGuard.call', { last4: asking.callLast4 })}</p>}
      {asking.chatLast4 && <p>{t('reg.numberGuard.chat', { last4: asking.chatLast4 })}</p>}
      {asking.similar.length > 0 && (
        <>
          <p>{t('reg.numberGuard.similar')}</p>
          <ul>
            {asking.similar.map((s) => (
              <li key={`${s.type}-${s.code ?? s.last4}`}>
                <strong>{s.name ?? t('reg.numberGuard.noName')}</strong> · {s.code ?? t('reg.numberGuard.fromChat')} · …{s.last4}
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  );
  return { ask, dialog, checking };
}
