import type { Trade } from '../api/endpoints/registration';

/**
 * The pay tip beside the expected salary (owner, 20 Dec 2026: "when they select electrician, that tip should come
 * there … experience, fresher, that price"). The same words as the office console's PayTip; shown only, never blocks.
 */
export type PayTipMode = 'job_seeker' | 'vacancy';

const rupees = (paise: number): string => {
  const r = Math.round(paise / 100);
  const s = String(r);
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `₹${rest ? `${rest},${last3}` : last3}`;
};

const LEVEL_WORDS: Record<string, string> = { unskilled: 'unskilled', semi_skilled: 'semi-skilled', skilled: 'skilled', highly_skilled: 'highly skilled' };

type WithTip = Trade & { fresherMinPaise: number; fresherMaxPaise: number; experiencedMinPaise: number; experiencedMaxPaise: number };

export function hasPayTip(trade: Trade | undefined): trade is WithTip {
  return Boolean(trade && trade.fresherMinPaise && trade.fresherMaxPaise && trade.experiencedMinPaise && trade.experiencedMaxPaise);
}

export function payBand(trade: Trade, years: number | null): 'fresher' | 'experienced' | null {
  if (years === null) return null;
  return years >= (trade.experiencedFromYears ?? 2) ? 'experienced' : 'fresher';
}

/** The tip as lines of text; the line for the person's band starts with "▶". */
export function payTipLines(trade: WithTip, years: number | null, mode: PayTipMode): string[] {
  const from = trade.experiencedFromYears ?? 2;
  const band = payBand(trade, years);
  const mark = (key: 'fresher' | 'experienced') => (band === key ? '▶ ' : '');
  const lines = [
    `${mark('fresher')}Fresher (under ${from} ${from === 1 ? 'year' : 'years'}): ${rupees(trade.fresherMinPaise)}–${rupees(trade.fresherMaxPaise)} a month`,
    `${mark('experienced')}Experienced (${from}+ years): ${rupees(trade.experiencedMinPaise)}–${rupees(trade.experiencedMaxPaise)} a month`,
  ];
  if (trade.legalMinimumPaise > 0) {
    lines.push(`Legal minimum (${LEVEL_WORDS[trade.minimumWageLevel] ?? trade.minimumWageLevel}${trade.zone && trade.zone !== 1 ? `, zone ${trade.zone}` : ', Bengaluru'}): ${rupees(Math.ceil(trade.legalMinimumPaise / 100) * 100)} a month`);
  }
  if (trade.payTip) lines.push(trade.payTip);
  void mode;
  return lines;
}

export function payTipWarning(
  trade: Trade,
  { years, amountPaise, period, mode }: { years: number | null; amountPaise: number | null; period: 'monthly' | 'daily'; mode: PayTipMode },
): string | null {
  if (!hasPayTip(trade) || amountPaise === null || amountPaise <= 0 || period !== 'monthly') return null;
  const band = payBand(trade, years);
  const amount = rupees(amountPaise);
  if (mode === 'job_seeker') {
    if (amountPaise > trade.experiencedMaxPaise) {
      return `Asking ${amount} a month: even an experienced ${trade.name.toLowerCase()} in Bengaluru usually gets at most ${rupees(trade.experiencedMaxPaise)}. Very few jobs will match. Ask them to lower it.`;
    }
    if (band === 'fresher' && amountPaise > trade.fresherMaxPaise) {
      return `Asking ${amount} a month, but a fresher usually gets ${rupees(trade.fresherMinPaise)}–${rupees(trade.fresherMaxPaise)}. ${rupees(trade.experiencedMinPaise)} and above is pay for ${trade.experiencedFromYears ?? 2}+ years.`;
    }
    return null;
  }
  if (amountPaise < trade.fresherMinPaise) {
    return `${amount} a month is below what Bengaluru pays even a fresher ${trade.name.toLowerCase()} (${rupees(trade.fresherMinPaise)}–${rupees(trade.fresherMaxPaise)}). Few people will come. Tell the owner.`;
  }
  return null;
}

/** The trade picker's choices: each trade with its other names, so typing "cleaner" finds Housekeeping. */
export function tradeChoicesOf(trades: readonly Trade[] | undefined): { value: string; label: string; keywords?: string }[] {
  return (trades ?? []).map((tr) => ({ value: tr.name, label: tr.name, keywords: (tr.alsoCalled ?? []).join(', ') || undefined }));
}
