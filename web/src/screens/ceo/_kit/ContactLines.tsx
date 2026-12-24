import { lastContactLines, type LastContact } from '../../../lib/lastContact';

/** The standard row's last call and last chat lines (small text under the card's own lines). */
export function contactSpans(c: LastContact | null | undefined) {
  return lastContactLines(c).map((line, i) => (
    <span key={`lc${i}`} className="ceo-cell-sub" data-testid="last-contact-line">{line}</span>
  ));
}
