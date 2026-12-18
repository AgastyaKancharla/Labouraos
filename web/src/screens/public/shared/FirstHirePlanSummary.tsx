import { useState } from 'react';
import { useI18n } from '../../../i18n/I18nProvider';
import { rupees } from './format';
import { Muted, Warn } from './ui';

/** The two first-hire plans the server describes (`first-hire-choice.ts`). */
export interface FirstHireChoice {
  plan: 'starter' | 'guarantee';
  /** A plan was picked on purpose: the way to pay may show. */
  chosen: boolean;
  /** The first person is already selected: no change here. */
  locked: boolean;
  feePaise: number;
  percent: number;
  gstPercent: number;
  refundDays: number;
  refundTurnDowns: number;
  guaranteeDays: number;
  replacementSearchDays: number;
  freeReplacements: number;
}

type Plan = FirstHireChoice['plan'];

/** An example salary for the 15% line, so the owner sees what the percentage comes to. */
const EXAMPLE_SALARY_PAISE = 1_500_000;

/**
 * Owner, 18 Dec 2026: "when they open the payment link, it should not be just 499 automatically done. We should give the
 * choice there, showing that 499 what happens, this one what happens." Two plans side by side, nothing picked for him;
 * once he picks, a short line with "Change plan" and the way to pay (shown by the page) below it.
 */
export function FirstHirePlanPicker({ choice, onChoose }: { choice: FirstHireChoice; onChoose: (plan: Plan) => Promise<void> }) {
  const { t } = useI18n();
  const [saving, setSaving] = useState<Plan | null>(null);
  const [failed, setFailed] = useState(false);
  const [changing, setChanging] = useState(false);
  const fee = rupees(choice.feePaise);
  const gst = choice.gstPercent > 0 ? t('pub.plan.plusGst', { percent: choice.gstPercent }) : '';
  const percentFee = Math.round((EXAMPLE_SALARY_PAISE * choice.percent) / 100);
  const moreLater = Math.max(0, percentFee - choice.feePaise);

  const pick = async (plan: Plan) => {
    if (choice.locked || saving) return;
    setSaving(plan);
    setFailed(false);
    try {
      await onChoose(plan);
      setChanging(false);
    } catch {
      setFailed(true);
    } finally {
      setSaving(null);
    }
  };

  if (choice.chosen && !changing) {
    return (
      <div className="card" data-testid="first-hire-plan-chosen">
        <Muted>{t('pub.plan.yourPlan')}</Muted>
        <strong>{choice.plan === 'starter' ? t('pub.plan.starter.title', { fee }) : t('pub.plan.guarantee.title', { percent: choice.percent })}</strong>
        <Muted>{choice.plan === 'starter' ? t('pub.plan.starter.payNow', { fee, gst }) : t('pub.plan.guarantee.payNow', { fee, gst, percent: choice.percent })}</Muted>
        {!choice.locked && (
          <button type="button" className="btn bs lb-btn" onClick={() => setChanging(true)}>
            {t('pub.plan.change')}
          </button>
        )}
      </div>
    );
  }

  const plans: Array<{ plan: Plan; title: string; tag: string; yes: string[]; no: string[]; payNow: string; example?: string; button: string }> = [
    {
      plan: 'starter',
      title: t('pub.plan.starter.title', { fee }),
      tag: t('pub.plan.starter.tag'),
      yes: [t('pub.plan.starter.yes1'), t('pub.plan.starter.yes2', { days: choice.refundDays, turnDowns: choice.refundTurnDowns })],
      no: [t('pub.plan.starter.no1'), t('pub.plan.starter.no2')],
      payNow: t('pub.plan.starter.payNow', { fee, gst }),
      button: t('pub.plan.starter.button', { fee }),
    },
    {
      plan: 'guarantee',
      title: t('pub.plan.guarantee.title', { percent: choice.percent }),
      tag: t('pub.plan.guarantee.tag'),
      yes: [
        t('pub.plan.guarantee.yes1'),
        t('pub.plan.guarantee.yes2', { days: choice.guaranteeDays }),
        t('pub.plan.guarantee.yes3', { count: choice.freeReplacements }),
        t('pub.plan.guarantee.yes4', { days: choice.replacementSearchDays }),
      ],
      no: [],
      payNow: t('pub.plan.guarantee.payNow', { fee, gst, percent: choice.percent }),
      example: moreLater > 0
        ? t('pub.plan.guarantee.example', { salary: rupees(EXAMPLE_SALARY_PAISE), percent: choice.percent, fee: rupees(percentFee), more: rupees(moreLater), gst })
        : undefined,
      button: t('pub.plan.guarantee.button', { percent: choice.percent }),
    },
  ];

  return (
    <div data-testid="first-hire-plan-picker">
      <h2 style={{ fontSize: 18, margin: '8px 0 4px' }}>{t('pub.plan.title')}</h2>
      <Muted>{t('pub.plan.intro')}</Muted>
      {plans.map((p) => (
        <div key={p.plan} className="card" style={{ marginTop: 12 }} data-testid={`first-hire-plan-${p.plan}`}>
          <strong style={{ display: 'block', fontSize: 17 }}>{p.title}</strong>
          <Muted>{p.tag}</Muted>
          <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0' }}>
            {p.yes.map((line) => (
              <li key={line} style={{ margin: '4px 0' }}>✅ {line}</li>
            ))}
            {p.no.map((line) => (
              <li key={line} style={{ margin: '4px 0' }}>❌ {line}</li>
            ))}
          </ul>
          <div style={{ fontWeight: 600 }}>{p.payNow}</div>
          {p.example && <Muted>{p.example}</Muted>}
          <button
            type="button"
            className={`btn ${choice.chosen && choice.plan === p.plan ? 'bp' : 'bs'} lb-btn`}
            style={{ marginTop: 8, width: '100%' }}
            disabled={choice.locked || saving !== null}
            onClick={() => void pick(p.plan)}
          >
            {saving === p.plan ? t('pub.plan.saving') : p.button}
          </button>
        </div>
      ))}
      <Muted>{t('pub.plan.later', { percent: choice.percent })}</Muted>
      {failed && <Warn>{t('pub.plan.failed')}</Warn>}
    </div>
  );
}
