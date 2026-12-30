import { useT } from '../i18n/I18nProvider';
import { formatTimeIST } from '../lib/format/date';
import { useNoAnswer } from './callResult';

/** On the card or row the agent called from: "No answer 1:58 PM · WhatsApp sent · try later". */
export function NoAnswerNote({ subjectId }: { subjectId: string }) {
  const t = useT();
  const r = useNoAnswer(subjectId);
  if (!r) return null;
  const key = r.whatsapp === 'now' ? 'phone.note.noAnswerSent' : r.whatsapp === 'earlier' ? 'phone.note.noAnswerSentEarlier' : 'phone.note.noAnswer';
  return (
    <span className="sub" role="status" data-testid="no-answer-note">
      {t(key, { time: formatTimeIST(r.at) })}
    </span>
  );
}
