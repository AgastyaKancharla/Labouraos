import type { LegalDocumentSource } from '../legal-document.types';

/**
 * Switch `terms_two_part` (owner, 22 Dec 2026, 21:04: "whenever someone clicks 99 the agreement should go as per that; when
 * someone clicks 499 ...; consent form can be one but it should explain the proper details"). DRAFT WORDING: it follows the
 * owner's payment rules only and waits for the lawyer. With the switch off none of this runs and the texts are exactly as
 * before; the document version is NOT raised, so nobody who accepted the old terms is asked again.
 *
 * The job seeker and business texts are the normal texts with a fixed list of sentence changes (each one `from` -> `to`).
 * A change whose `from` is not found in the text throws, so a later edit of the normal text cannot silently drop one.
 */
export interface SentenceChange {
  /** Which part of the document: the "In short" line number (from 0), or the body. */
  where: 'summary' | 'body';
  from: string;
  to: string;
  /** `from` is the start of a body paragraph, and the whole paragraph is replaced by `to`. */
  paragraph?: boolean;
}

export function applyChanges(source: LegalDocumentSource, changes: readonly SentenceChange[]): LegalDocumentSource {
  const summary = [...source.summary];
  let body = source.body;
  for (const change of changes) {
    if (change.where === 'body') {
      if (!body.includes(change.from)) throw new Error(`Two-part wording: not found in the body: ${change.from.slice(0, 60)}`);
      if (change.paragraph) {
        const start = body.indexOf(change.from);
        const end = body.indexOf('\n\n', start);
        body = body.slice(0, start) + change.to + (end < 0 ? '' : body.slice(end));
      } else {
        body = body.replace(change.from, () => change.to);
      }
    } else {
      const at = summary.findIndex((line) => line.includes(change.from));
      if (at < 0) throw new Error(`Two-part wording: not found in "In short": ${change.from.slice(0, 60)}`);
      summary[at] = summary[at].replace(change.from, () => change.to);
    }
  }
  return { title: source.title, summary, body };
}

/* ---------------------------------------------------------------- job seeker */

export const JOB_SEEKER_TWO_PART_CHANGES: readonly SentenceChange[] = [
  { where: 'summary', from: 'You pay **{{fee}}** once to register.', to: 'You pay **{{fee}}** to register: all at once, or **{{firstPart}}** now and **{{secondPart}}** only when your job is finalised.' },
  { where: 'summary', from: "your {{fee}} in Laboura's bank **and** your ID verified", to: "your first payment in Laboura's bank **and** your ID verified" },
  { where: 'summary', from: '**or you get the full {{fee}} back**, with nothing taken off.', to: '**or you get back everything you paid**, with nothing taken off.' },
  { where: 'summary', from: 'you can ask for the full {{fee}} back. A forged', to: 'you can ask for everything you paid back. A forged' },
  { where: 'body', from: 'and you can ask for the full {{fee}} back (clause 9.5). The stop stays', to: 'and you can ask for everything you paid back (clause 9.5). The stop stays' },
  { where: 'body', from: '3. **Terms and payment**: you see your exact guarantee terms, tick to agree, and pay {{fee}}.', to: '3. **Terms and payment**: you see your exact guarantee terms, tick to agree, and pay: {{fee}} in full, or {{firstPart}} to start (clause 5.7).' },
  { where: 'body', from: 'It shows only your first name, your Laboura ID and {{fee}}.', to: 'It shows only your first name, your Laboura ID and the amount to pay.' },
  { where: 'body', from: '5.1 The fee is **{{fee}}**, paid once for each registration.', to: '5.1 The fee is **{{fee}}** for each registration. You can pay it in one payment, or in two parts: **{{firstPart}}** to start and **{{secondPart}}** when your job is finalised (clause 5.7).' },
  { where: 'body', from: 'when both of these are done: your {{fee}} is confirmed in Laboura\'s bank, and your ID is verified**', to: 'when both of these are done: your first payment (the full {{fee}}, or the first {{firstPart}}) is confirmed in Laboura\'s bank, and your ID is verified**' },
  { where: 'body', from: 'they start on the day the {{fee}} is confirmed.', to: 'they start on the day your first payment is confirmed.' },
  {
    where: 'body',
    from: '5.6 Apart from this {{fee}}, Laboura never asks you for money. Report anyone who asks you for money in Laboura\'s name to the Grievance Officer.',
    to: '5.6 Apart from this {{fee}} (whether you pay it in one payment or in two parts), Laboura never asks you for money. Report anyone who asks you for money in Laboura\'s name to the Grievance Officer.\n\n5.7 **Paying in two parts.** If you pay in two parts: (a) you pay **{{firstPart}}** to start, and **{{secondPart}}** only when your job is finalised, which means the interview is done and both you and the business agree; (b) if the {{secondPart}} is not paid, the business\'s details are not sent to you; (c) if we find you no job, you get back only what you paid; (d) your {{guaranteeDays}} days start on the day your first payment is confirmed in Laboura\'s bank (and, where clause 5.4 asks for it, your ID is verified); (e) your {{secondPart}} and the business\'s own payment to Laboura are separate: neither depends on the other.',
  },
  { where: 'body', from: '**you get the full {{fee}} back, with nothing taken off** (clause 9).', to: '**you get back everything you paid, with nothing taken off** (clause 9).' },
  { where: 'body', from: 'ends your right to the {{fee}} refund straight away', to: 'ends your right to a refund straight away' },
  { where: 'body', from: 'you are owed the **full {{fee}}**, with nothing taken off,', to: 'you are owed **everything you paid**, with nothing taken off,' },
  { where: 'body', from: 'ask for the full {{fee}} back**. It is refunded only', to: 'ask for everything you paid back**. It is refunded only' },
  { where: 'body', from: 'no refund of the {{fee}} before your ID check passed', to: 'no refund of what you paid before your ID check passed' },
];

export function jobSeekerTwoPartSource(source: LegalDocumentSource): LegalDocumentSource {
  return applyChanges(source, JOB_SEEKER_TWO_PART_CHANGES);
}

/* ------------------------------------------------------- "Your payment" box */

/** Which link the job seeker is on: the ₹99 link, the ₹499 link, or the consent-only link (no money asked). */
export type JobSeekerPaymentKind = 'first_part' | 'full' | 'consent_only';

export interface PaymentBox {
  title: string;
  /** Markdown lines (**bold**), placeholders {{fee}}, {{firstPart}}, {{secondPart}}, {{guaranteeDays}}. */
  lines: string[];
}

export function jobSeekerPaymentBox(kind: JobSeekerPaymentKind): PaymentBox {
  if (kind === 'first_part') {
    return {
      title: 'Your payment',
      lines: [
        '**{{firstPart}} now.**',
        '**{{secondPart}} only when your job is finalised** (the interview is done and you and the business both agree). If the {{secondPart}} is not paid, the business\'s details are not sent to you.',
        'If we find you no job, you get back what you paid.',
      ],
    };
  }
  if (kind === 'full') {
    return {
      title: 'Your payment',
      lines: [
        '**{{fee}}**, the full amount, now.',
        'If we find you no job, you get back what you paid.',
      ],
    };
  }
  return {
    title: 'Your payment',
    lines: [
      'This link does not ask you for any money.',
      'When you are asked to pay, you can pay in either of two ways: **{{fee}}** in full, or **{{firstPart}}** to start and **{{secondPart}}** only when your job is finalised.',
      'If we find you no job, you get back what you paid.',
    ],
  };
}

/* ------------------------------------------------------------------ business */

/** The first-hire plan the owner is on (src/modules/first-hire/first-hire.rules.ts). */
export type BusinessPlanKey = 'starter' | 'guarantee' | 'full_at_selection';

const STARTER_7_0_TAIL = "It covers **the first person you hire only**. As per company policy this is your first hire's price: a suitable person, with **no replacement and no refund once the person is given**.";

export function businessPlanBox(plan: BusinessPlanKey): PaymentBox {
  if (plan === 'full_at_selection') {
    return {
      title: 'Your plan: {{feePercent}}% at selection',
      lines: [
        'You pay **nothing when you sign**.',
        'You pay **{{feePercent}}%** of the agreed first month\'s gross salary{{gstWords}} when you select the person (clause 8). The guarantee in clause 10 covers this hire.',
        'Every later hire is {{feePercent}}% as well.',
      ],
    };
  }
  if (plan === 'guarantee') {
    return {
      title: 'Your plan: {{feePercent}}% with the guarantee',
      lines: [
        'You pay **{{firstHireFee}}** right after you sign, before Laboura sends you any profile.',
        'It is credited against your {{feePercent}}% fee. You pay the balance when the person is finalised, that is when you select them (clause 8).',
        'The guarantee in clause 10 covers this hire. Every later hire is {{feePercent}}%{{gstWords}} of the agreed first month\'s gross salary.',
      ],
    };
  }
  return {
    title: 'Your plan: {{firstHireFee}} starter',
    lines: [
      'You pay **{{firstHireFee}}** right after you sign, before Laboura sends you any profile. It fills your first vacancy.',
      'From your second vacancy you pay **{{feePercent}}%** of the agreed first month\'s gross salary{{gstWords}}, and the {{firstHireFee}} you paid is credited against it. You pay the balance when the person is finalised, that is when you select them (clause 8).',
    ],
  };
}

export function businessTwoPartChanges(plan: BusinessPlanKey): SentenceChange[] {
  const out: SentenceChange[] = [];
  if (plan === 'starter') {
    out.push({ where: 'summary', from: 'For your first hire, the {{firstHireFee}} you paid counts toward it: you pay {{ex20.rest}} more.', to: 'For your first hire, the {{firstHireFee}} you paid counts toward it: you pay {{ex20.rest}} more. On the {{firstHireFee}} starter plan, the {{firstHireFee}} is credited against the fee of your second vacancy.' });
    out.push({ where: 'body', from: 'you pay **{{feePercent}}% of the agreed first month\'s gross salary{{gstWords}}**.\n', to: 'you pay **{{feePercent}}% of the agreed first month\'s gross salary{{gstWords}}**. On the {{firstHireFee}} starter plan, the {{firstHireFee}} you paid is credited against the fee of your second vacancy (see "Your plan").\n' });
  }
  if (plan === 'guarantee') {
    out.push({ where: 'body', from: STARTER_7_0_TAIL, to: 'It counts toward the **{{feePercent}}% fee** for your first hire, and you pay the rest when you select the person (clause 8). The guarantee in clause 10 covers this hire.' });
  }
  if (plan === 'full_at_selection') {
    out.push({ where: 'summary', from: '**Your first hire: {{firstHireFee}}**, paid right after you sign, before we send profiles. It covers your **first person only**, with **no replacement and no refund** once the person is given. If no one is selected within **{{firstHireRefundDays}} days** of your payment, you get the {{firstHireFee}} back, unless you turned down **{{firstHireTurnDowns}} suitable people**.', to: '**Your first hire: nothing to pay when you sign.** You pay the {{feePercent}}% fee when you select the person, with the guarantee.' });
    out.push({ where: 'summary', from: ' For your first hire, the {{firstHireFee}} you paid counts toward it: you pay {{ex20.rest}} more.', to: '' });
    out.push({ where: 'body', paragraph: true, from: '7.0 **Your first hire.**', to: '7.0 **Your first hire.** On your plan you pay **nothing when you sign**. You pay the {{feePercent}}% fee (clause 7.1) when you select the person (clause 8), and the guarantee in clause 10 covers this hire.' });
    out.push({ where: 'body', paragraph: true, from: '7.0A **Your first hire with the guarantee.**', to: '7.0A **No {{firstHireFee}} payment.** On your plan nothing is paid before you select the person.' });
    out.push({ where: 'body', from: 'Apart from the {{firstHireFee}} for your first hire (clause 7.0), there is **no advance and no deposit** per vacancy.', to: 'On your plan there is **no advance and no deposit** per vacancy.' });
  }
  return out;
}

export function businessTwoPartSource(source: LegalDocumentSource, plan: BusinessPlanKey): LegalDocumentSource {
  return applyChanges(source, businessTwoPartChanges(plan));
}
