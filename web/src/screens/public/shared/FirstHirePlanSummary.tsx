import { useI18n } from '../../../i18n/I18nProvider';
import { rupees } from './format';
import { Muted } from './ui';

/** The first-hire plan the server describes (`first-hire-choice.ts`). */
export interface FirstHireChoice {
  plan: 'starter' | 'guarantee';
  /** The plan was set on purpose by the agent (else the company default, ₹499). Information only. */
  chosen: boolean;
  /** The first person is already selected. */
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

/** An example salary for the percentage line, so the owner sees what the percentage comes to. */
const EXAMPLE_SALARY_PAISE = 1_500_000;

/**
 * Owner, 19 Dec 2026: "I don't want to give options to customers … they just get the link, they just pay it." The agent
 * sets the plan before sending the link (₹499 for the first person, or the percentage with the guarantee; never set
 * means the company default ₹499). The link only shows that plan in a few plain lines, then the way to pay.
 */
export function FirstHirePlanSummary({ choice }: { choice: FirstHireChoice }) {
  const { t } = useI18n();
  const fee = rupees(choice.feePaise);
  const gst = choice.gstPercent > 0 ? t('pub.plan.plusGst', { percent: choice.gstPercent }) : '';
  const percentFee = Math.round((EXAMPLE_SALARY_PAISE * choice.percent) / 100);
  const moreLater = Math.max(0, percentFee - choice.feePaise);
  const starter = choice.plan === 'starter';
  const yes = starter
    ? [t('pub.plan.starter.yes1'), t('pub.plan.starter.yes2', { days: choice.refundDays, turnDowns: choice.refundTurnDowns })]
    : [
      t('pub.plan.guarantee.yes1'),
      t('pub.plan.guarantee.yes2', { days: choice.guaranteeDays }),
      t('pub.plan.guarantee.yes3', { count: choice.freeReplacements }),
      t('pub.plan.guarantee.yes4', { days: choice.replacementSearchDays }),
    ];
  const no = starter ? [t('pub.plan.starter.no1'), t('pub.plan.starter.no2')] : [];
  return (
    <div className="card" data-testid="first-hire-plan" data-plan={choice.plan}>
      <Muted>{t('pub.plan.yourPlan')}</Muted>
      <strong style={{ display: 'block', fontSize: 17 }}>
        {starter ? t('pub.plan.starter.title', { fee }) : t('pub.plan.guarantee.title', { percent: choice.percent })}
      </strong>
      <Muted>{starter ? t('pub.plan.starter.tag') : t('pub.plan.guarantee.tag')}</Muted>
      <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0' }}>
        {yes.map((line) => (
          <li key={line} style={{ margin: '4px 0' }}>✅ {line}</li>
        ))}
        {no.map((line) => (
          <li key={line} style={{ margin: '4px 0' }}>❌ {line}</li>
        ))}
      </ul>
      <div style={{ fontWeight: 600 }}>
        {starter ? t('pub.plan.starter.payNow', { fee, gst }) : t('pub.plan.guarantee.payNow', { fee, gst, percent: choice.percent })}
      </div>
      {!starter && moreLater > 0 && (
        <Muted>{t('pub.plan.guarantee.example', { salary: rupees(EXAMPLE_SALARY_PAISE), percent: choice.percent, fee: rupees(percentFee), more: rupees(moreLater), gst })}</Muted>
      )}
      <Muted>{t('pub.plan.later', { percent: choice.percent })}</Muted>
      <Muted>{t('pub.plan.setByAgent')}</Muted>
    </div>
  );
}
