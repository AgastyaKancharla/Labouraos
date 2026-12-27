import { useBusinessCheckRequired } from '../../../lib/api/serverFeatures';
import { useQueryClient } from '@tanstack/react-query';
import { SendLinkButtons } from '../../../components/SendLinkButtons';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { CopyLinkButton } from '../../call-agent/_lib/CopyLinkButton';
import { StartWhatsAppButton } from '../../call-agent/_lib/StartWhatsApp';
import { useCallActions } from '../../call-agent/_lib/useCallActions';
import { ContactLines } from '../../call-agent/CA-Matches/ContactLines';
import { VACANCY_EXTRAS, WEEKLY_OFF } from '../../call-agent/_registration/options';
import { ActionButton } from '../../ceo/_kit/actions';
import { useNumberChoice } from '../NumberPicker';
import { BusinessPaymentBlock } from '../../call-agent/CA-Matches/BusinessPayment';
import type { WorkVacancy } from './types';
import { openingsText, paymentWords, vacancyFacts } from './workText';

/**
 * The top of the vacancy work card (owner, 26 Dec 2026): what the call agent needs to say to the owner and to a job seeker
 * without opening anything else: the shop and its code, where, how many are wanted and still open, pay, shift, weekly off,
 * food and stay, who is wanted, how the interview goes, how long it has been open, whether the owner confirmed and the field
 * visit is done, the last time we spoke to the shop, and the payment in words (never a rupee figure here: the CEO sees the
 * amounts in the payment block). Buttons: Call owner, WhatsApp owner, the payment link (call agents), Close vacancy (senior).
 */
export function WorkHeader({ v, callAgent, canClose, hideClose, showPayment = true, compact = false }: { v: WorkVacancy; callAgent: boolean; canClose: boolean; hideClose?: boolean; /** Only the chips, the payment words and the buttons (the screen shows the facts itself). */ compact?: boolean; /** False where the screen already shows the business payment block above this header. */ showPayment?: boolean }) {
  const checkRequired = useBusinessCheckRequired();
  const t = useT();
  const facts = vacancyFacts(v, {
    weeklyOff: (day) => {
      const found = WEEKLY_OFF.find((d) => d.value === day.toLowerCase());
      return found ? t(found.label) : day;
    },
    extras: (xs) => xs.map((x) => {
      const found = VACANCY_EXTRAS.find((e) => e.value === x);
      return found ? t(found.label) : x;
    }).join(', '),
  });
  const place = [v.area, v.pincode].filter(Boolean).join(' · ') || 'Area not set';
  const pay = v.businessPayment;
  const canSendPayment = callAgent && Boolean(pay) && !pay!.paid && !pay!.paysAtSelection;
  return (
    <header className="wc-head" data-testid="work-header">
      {showPayment && <BusinessPaymentBlock pay={v.businessPayment} currentId={v.id} />}
      {!compact && (
        <>
          <div className="wc-head__title">
            <b>{v.roleTitle || v.trade}</b> · {v.business.name} <span className="sub">· {v.business.code} · {v.code}</span>
          </div>
          <div className="wc-head__line">📍 {place} · <b>{v.trade} × {v.openings}</b>: <span data-testid="openings">{openingsText(v)}</span></div>
          {facts.length > 0 && <div className="wc-head__facts">{facts.join(' · ')}</div>}
        </>
      )}
      <span className="mt-chips">
        <span className={`mt-pill ${v.ownerConfirmed === false ? 'mt-warn' : v.ownerConfirmed ? 'mt-good' : 'mt-grey'}`}>
          {v.ownerConfirmed === undefined ? 'Owner confirmation not known' : v.ownerConfirmed ? 'Owner confirmed' : 'Owner not confirmed'}
        </span>
        {/* 27 Dec 2026: with no business check, only a visit that did happen is said. */}
        {checkRequired || v.fieldChecked ? <span className={`mt-pill ${v.fieldChecked ? 'mt-good' : 'mt-warn'}`}>{v.fieldChecked === undefined ? (v.notFieldChecked ? 'Not field-checked yet' : 'Field check not known') : v.fieldChecked ? 'Field-checked' : 'Not field-checked yet'}</span> : null}
      </span>
      {!compact && <ContactLines c={v.lastContact} />}
      <div className="wc-head__pay" data-testid="payment-words">Payment: {paymentWords(v)}</div>
      <div className="wc-head__act">
        {callAgent && <OwnerButtons v={v} />}
        {canSendPayment && <PaymentLinkButtons businessId={v.business.id} />}
        {canClose && !hideClose && v.status !== 'closed' && v.status !== 'filled' && (
          <ActionButton
            label="Close vacancy"
            variant="danger"
            title="Close this vacancy"
            description="No more matching or meetings for it. The reason is kept in the history."
            reason
            run={({ reason }) => api.post(`/vacancies/${v.id}/close`, { reason })}
            success="Vacancy closed"
          />
        )}
      </div>
    </header>
  );
}

function OwnerButtons({ v }: { v: WorkVacancy }) {
  const { call, placing } = useCallActions();
  const number = useNumberChoice('business', v.business.id, 'call', true);
  return (
    <>
      {number.picker}
      <button
        type="button"
        className="btn bs"
        disabled={placing}
        onClick={() => call({ subjectType: 'business', subjectId: v.business.id, purpose: 'general', relatedType: 'vacancy', relatedId: v.id, ...(number.extraNumberId ? { extraNumberId: number.extraNumberId } : {}) })}
      >
        ☎ Call owner
      </button>
      <StartWhatsAppButton kind="business" id={v.business.id} label="💬 WhatsApp owner" />
    </>
  );
}

/** The existing business payment link: send it, or copy it to paste in the chat. Agents only. */
function PaymentLinkButtons({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  return (
    <>
      <SendLinkButtons
        label="Send payment link"
        testId="wc-payment-send"
        memoryKey={`business-payment:${businessId}`}
        run={(channel) => api.post(`/businesses/${encodeURIComponent(businessId)}/first-hire/payment-request`, { channel })}
        onSent={() => void qc.invalidateQueries({ queryKey: ['matches'] })}
      />
      <CopyLinkButton copyPath={`/businesses/${encodeURIComponent(businessId)}/first-hire/payment-request/copy`} testId="wc-payment-copy" />
    </>
  );
}
