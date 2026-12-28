import { useState } from 'react';
import { translateDisplay, useT, type DisplayLanguage, type TranslateVars } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { kn, KANNADA_NAME } from '../../../i18n/kn';
import { formatINR } from '../../../lib/format/money';
import { useNoNumberCheck } from '../../../lib/api/serverFeatures';
import { useScriptTerms } from './api';
import type { ScriptTerms } from './scripts';

export type ScriptPlan = 'starter' | 'guarantee' | 'full_at_selection';

export interface AgentScriptBoxProps {
  kind: 'job_seeker' | 'business';
  /** The saved record's code (JS-… or BZ-…). */
  code?: string;
  /** The business's name (business box, once saved). */
  name?: string;
  plan?: string;
  /** The owner's link has the ID-and-proofs step (a small business). */
  proofs?: boolean;
  /** The owner's link has vacancies to confirm. */
  vacancies?: boolean;
  /** The form is not saved yet: no "saved" line. */
  beforeSave?: boolean;
  /** Set by the box itself from the server: selfie and ID steps switched off; no codes (NUMBER_CHECK off). */
  noSelfieId?: boolean;
  noCodes?: boolean;
}

interface Line {
  key: MessageKey;
  /** A step under the line above it. */
  sub?: boolean;
}

const planKey = (plan: string | undefined): MessageKey =>
  plan === 'guarantee' ? 'script.biz.plan.guarantee' : plan === 'full_at_selection' ? 'script.biz.plan.full_at_selection' : 'script.biz.plan.starter';

/** The lines the box shows for these props, in order (also what the Kannada toggle checks). */
export function scriptLines(p: AgentScriptBoxProps): Line[] {
  if (p.kind === 'job_seeker') {
    return [
      ...(p.beforeSave ? [] : [{ key: 'script.js.saved' as const }]),
      { key: 'script.js.link' },
      { key: 'script.js.step1', sub: true },
      ...(p.noSelfieId ? [] : [{ key: 'script.js.step2' as const, sub: true }, { key: 'script.js.step3' as const, sub: true }]),
      { key: 'script.js.pay' },
      { key: 'script.js.safe' },
      { key: 'script.js.next' },
    ];
  }
  return [
    ...(p.beforeSave ? [] : [{ key: 'script.biz.saved' as const }]),
    { key: 'script.biz.link' },
    { key: 'script.biz.agreement', sub: true },
    ...(p.noCodes ? [] : [{ key: 'script.biz.otp' as const, sub: true }]),
    ...(p.proofs ? [{ key: 'script.biz.proofs' as const, sub: true }] : []),
    ...(p.vacancies ? [{ key: 'script.biz.vacancies' as const, sub: true }] : []),
    { key: planKey(p.plan) },
    { key: 'script.biz.safe' },
    { key: 'script.biz.next' },
  ];
}

/** Every word key the box uses for these props, helper keys included. */
function keysUsed(p: AgentScriptBoxProps): MessageKey[] {
  const helpers: MessageKey[] = p.kind === 'job_seeker' ? ['script.js.feeWords', 'script.js.refund'] : ['script.biz.feeWords', 'script.biz.refund', 'script.biz.gst'];
  return [...scriptLines(p).map((l) => l.key), ...helpers];
}

/** The numbers every line may use, from Settings. Rupee figures are absent for a Manager: named in words. */
function scriptVars(p: AgentScriptBoxProps, terms: ScriptTerms, display: DisplayLanguage): TranslateVars {
  const w = (key: MessageKey, vars?: TranslateVars) => translateDisplay(display, key, vars);
  const js = p.kind === 'job_seeker';
  const amount = js ? terms.activationFeePaise : terms.firstHireFeePaise;
  const fee = typeof amount === 'number' && Number.isInteger(amount) ? formatINR(amount) : null;
  const words = w(js ? 'script.js.feeWords' : 'script.biz.feeWords');
  const percent = terms.placementFeePercent;
  return {
    code: p.code ?? '',
    name: p.name ?? '',
    fee: fee ?? words,
    refund: fee ? w(js ? 'script.js.refund' : 'script.biz.refund', { fee }) : words,
    days: terms.jobSeekerGuaranteeDays,
    months: terms.noBypassMonths,
    bypass: Math.round(percent * (100 + terms.noBypassPenaltyPercent)) / 100,
    percent,
    gst: terms.gstPercent > 0 ? w('script.biz.gst', { gstPercent: terms.gstPercent }) : '',
    window: terms.replacementWindowDays,
    times: terms.maxFreeReplacements,
    refundDays: terms.firstHireRefundDays ?? 15,
    turnDowns: terms.firstHireRefundTurnDowns ?? 2,
  };
}

/**
 * "What to tell them" (owner, 20 Dec 2026): what the agent says after saving. English, with an English | Kannada
 * switch that appears only when every line the box uses has Kannada. The switch changes the words on screen only
 * (translateDisplay): nothing here is recorded or sent. Every number comes from Settings.
 */
export function AgentScriptBox(given: AgentScriptBoxProps) {
  const t = useT();
  const terms = useScriptTerms();
  const noCodes = useNoNumberCheck();
  const props: AgentScriptBoxProps = { ...given, noCodes, noSelfieId: terms?.registrationSelfieId === false };
  const [display, setDisplay] = useState<DisplayLanguage>('en');
  const hasKannada = keysUsed(props).every((key) => key in kn);
  const shown: DisplayLanguage = hasKannada ? display : 'en';
  const lines = scriptLines(props);
  return (
    <div className="agent-script" data-testid="agent-script-box">
      <div className="agent-script__head">
        <strong>{t('script.box.title')}</strong>
        {hasKannada ? (
          <span className="agent-script__lang" role="group" aria-label={t('script.box.language')}>
            <button type="button" className={shown === 'en' ? 'on' : ''} aria-pressed={shown === 'en'} onClick={() => setDisplay('en')}>
              English
            </button>
            <button type="button" className={shown === 'kn' ? 'on' : ''} aria-pressed={shown === 'kn'} onClick={() => setDisplay('kn')}>
              {KANNADA_NAME}
            </button>
          </span>
        ) : null}
      </div>
      {terms ? (
        <div className="script" lang={shown === 'kn' ? 'kn' : 'en'}>
          {lines.map((line) => (
            <p key={line.key} className={line.sub ? 'agent-script__sub' : undefined} data-script-key={line.key}>
              {translateDisplay(shown, line.key, scriptVars(props, terms, shown))}
            </p>
          ))}
        </div>
      ) : (
        <div className="script">{t('common.loading')}</div>
      )}
      <span className="sub">{t('script.box.note')}</span>
    </div>
  );
}
