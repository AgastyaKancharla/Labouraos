import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslateVars } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { formatINR } from '../../../lib/format/money';
import type { ConsentInShort } from '../shared/api';

/** What is paid now, later and in total, as the terms on this page say it. */
function payLine(n: ConsentInShort): MessageKey {
  const twoParts = n.firstPartPaise !== null && n.secondPartPaise !== null;
  if (n.kind === 'consent_only') return twoParts ? 'pub.short.payNothing' : 'pub.short.payNothingOnce';
  if (n.kind === 'first_part') return twoParts ? 'pub.short.payFirst' : 'pub.short.payFirstOnly';
  return 'pub.short.payFull';
}

/**
 * 30 Dec 2026 (the owner, playing a customer: "This is a very big page. What should I do here?"): six short lines above
 * the terms, in the language of the page's switch. It only repeats the terms (clauses named in i18n/consentShort.ts); it
 * is not part of them, of their hash or of what is recorded. Every number comes from the server; without them (an older
 * server) there is no box.
 */
export function ShortBox({ numbers, amountOnLinkPaise }: { numbers?: ConsentInShort; amountOnLinkPaise: number }) {
  const { t, display } = useI18n();
  if (!numbers) return null;
  const money = (paise: number) => formatINR(paise);
  const vars: TranslateVars = {
    fee: money(numbers.feePaise),
    first: money(numbers.firstPartPaise ?? amountOnLinkPaise),
    second: money(numbers.secondPartPaise ?? 0),
    days: numbers.guaranteeDays,
    hours: numbers.offerReplyHours,
    button: t('pub.consent.agree'),
  };
  const lines: { icon: string; key: MessageKey }[] = [
    { icon: '💼', key: 'pub.short.what' },
    { icon: '💰', key: payLine(numbers) },
    { icon: '✅', key: 'pub.short.back' },
    { icon: '⚠️', key: 'pub.short.noBack' },
    { icon: '🔒', key: 'pub.short.data' },
    { icon: '👇', key: 'pub.short.now' },
  ];
  return (
    <section className="card lb-short" lang={display} aria-labelledby="lb-short-title" data-testid="consent-short">
      <h2 id="lb-short-title">{t('pub.short.title')}</h2>
      <ul>
        {lines.map((line) => (
          <li key={line.key} className={line.key === 'pub.short.now' ? 'lb-short__now' : undefined}>
            <span className="lb-short__icon" aria-hidden="true">
              {line.icon}
            </span>
            <span>{t(line.key, vars)}</span>
          </li>
        ))}
      </ul>
      <p className="lb-short__official">{t('pub.short.official')}</p>
    </section>
  );
}
