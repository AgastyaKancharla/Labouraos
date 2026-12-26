import { useState } from 'react';
import { formatINR } from '../../../lib/format/money';

/**
 * Business payment on top of each job (owner, 23 Dec 2026, "per vacancy"): did the business pay, how many payments and
 * how much, and each of its vacancies with its own state. The server decides everything and which figures a role may
 * see (GET /matches/today and /matches/vacancies, `businessPayment`): an amount that is not sent is simply not shown. Since
 * 26 Dec 2026 only the CEO is sent a rupee figure; agents, Team Leads and Managers see words and counts only.
 */
export interface BusinessPaymentVacancy {
  id: string;
  code: string;
  trade: string;
  needs: number;
  paid: boolean;
  /** Owner, 26 Dec 2026: openings, people chosen and people whose fee is in (counts), and the payment in words. Older servers leave them out. */
  openings?: number;
  chosen?: number;
  paidPeople?: number;
  words?: string;
  /** CEO only: the server sends no amount to anyone else. */
  amountPaise?: number;
}
export interface BusinessPayment {
  paid: boolean;
  paidCount: number;
  firstHirePaid?: boolean;
  /** Not paid, and nothing is due before a hire ("15% at selection"). */
  paysAtSelection?: boolean;
  paidAmountPaise?: number;
  vacancyCount: number;
  paidVacancies: number;
  notPaidVacancies: number;
  vacancies: BusinessPaymentVacancy[];
}

const SHOWN = 3;

export function BusinessPaymentBlock({ pay, currentId }: { pay?: BusinessPayment | null; currentId?: string }) {
  const [all, setAll] = useState(false);
  // An older server sends nothing: show nothing.
  if (!pay) return null;
  const list = all ? pay.vacancies : pay.vacancies.slice(0, SHOWN);
  const hidden = Math.max(pay.vacancyCount, pay.vacancies.length) - list.length;
  const counts = [pay.paidVacancies > 0 ? `${pay.paidVacancies} paid` : null, pay.notPaidVacancies > 0 ? `${pay.notPaidVacancies} not paid` : null].filter(Boolean).join(', ');
  return (
    <div className="mt-pay" data-testid="business-payment">
      <div className="mt-pay__top">
        <span className={`mt-pill ${pay.paid ? 'mt-good' : 'mt-warn'}`}>{pay.paid ? 'Business paid' : 'Business not paid yet'}</span>
        {pay.paid && pay.paidCount > 0 && (
          <span className="sub">
            {pay.paidCount} {pay.paidCount === 1 ? 'payment' : 'payments'}
            {pay.paidAmountPaise !== undefined ? ` · ${formatINR(pay.paidAmountPaise)}` : ''}
          </span>
        )}
        {!pay.paid && pay.paysAtSelection && <span className="sub">Pays when a person is selected</span>}
        {pay.vacancyCount > 1 && counts && <span className="sub">Vacancies: {counts}</span>}
      </div>
      {list.length > 0 && (
        <ul className="mt-pay__list" aria-label="Vacancies of this business">
          {list.map((v) => (
            <li key={v.id} className={v.id === currentId ? 'mt-pay__this' : undefined} data-testid="business-vacancy">
              <span>
                <b>{v.code}</b> {v.trade} · needs {v.needs}
              </span>{' '}
              <span className={`mt-pill ${v.paid ? 'mt-good' : 'mt-warn'}`}>
                {v.paid ? (v.amountPaise !== undefined ? `Paid ${formatINR(v.amountPaise)}` : 'Paid') : 'Not paid yet'}
              </span>
            </li>
          ))}
        </ul>
      )}
      {hidden > 0 && !all && (
        <button type="button" className="linkbtn" onClick={() => setAll(true)}>+{hidden} more</button>
      )}
      {all && pay.vacancies.length > SHOWN && (
        <button type="button" className="linkbtn" onClick={() => setAll(false)}>Show less</button>
      )}
    </div>
  );
}
