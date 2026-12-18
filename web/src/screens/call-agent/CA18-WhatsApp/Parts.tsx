import { useT } from '../../../i18n/I18nProvider';
import { initialsOf } from './helpers';

const TONES = 6;
const toneOf = (name: string) => [...name].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % TONES;

/** The round initials avatar of a chat. */
export function Avatar({ name, initials, size = 'md' }: { name: string; initials?: string | null; size?: 'md' | 'sm' }) {
  return (
    <span className={`wa-avatar t${toneOf(name)}${size === 'sm' ? ' sm' : ''}`} aria-hidden="true">
      {initials || initialsOf(name)}
    </span>
  );
}

/** ✓ sent, ✓✓ delivered, blue ✓✓ read (like WhatsApp); a clock while queued. */
export function Ticks({ status }: { status: string | undefined }) {
  const t = useT();
  if (status === 'read') return <span className="wa-ticks read" role="img" aria-label={t('wa.tick.read')}>✓✓</span>;
  if (status === 'delivered') return <span className="wa-ticks" role="img" aria-label={t('wa.tick.delivered')}>✓✓</span>;
  if (status === 'sent') return <span className="wa-ticks" role="img" aria-label={t('wa.tick.sent')}>✓</span>;
  if (status === 'queued') return <span className="wa-ticks" role="img" aria-label={t('wa.tick.queued')}>🕓</span>;
  return null;
}
