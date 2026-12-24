import { lastContactLines, type LastContact } from '../../../lib/lastContact';

/** The standard row's last call and last chat lines under a person (Matches). Nothing when the server sends no `lastContact`. */
export function ContactLines({ c }: { c: LastContact | null | undefined }) {
  const lines = lastContactLines(c);
  if (!lines.length) return null;
  return (
    <span className="mt-contact sub" data-testid="last-contact">
      {lines.map((line, i) => (
        <span key={i} className="mt-contact__line">{line}</span>
      ))}
    </span>
  );
}
