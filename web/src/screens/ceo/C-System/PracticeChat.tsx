import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { SelectField, TextField } from '../../../components/fields';
import { practiceEn as w } from '../../../i18n/salesBotPractice';
import { api } from '../../../lib/api/client';

interface Turn {
  from: 'person' | 'us';
  text: string;
}
type Answer = Record<string, unknown> & { messages: string[]; note: string | null };
/** After these the real bot would be out of the chat. */
const ENDS = ['to_team', 'refused', 'stopped', 'under_age', 'limit'];

/**
 * The owner talks to the sales bot as a customer (28 Dec 2026). POST /sales-bot/practice keeps nothing: this page holds the talk
 * and what the bot has understood so far, and sends both along each time.
 */
export function PracticeChatCard() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [state, setState] = useState<Record<string, unknown>>({});
  const [group, setGroup] = useState('at_registration');
  const [text, setText] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const ask = useMutation({
    mutationFn: (sent: Turn[]) => api.post<Answer>('/sales-bot/practice', { turns: sent, state: { ...state, group } }),
    onSuccess: ({ messages, note: says, ...next }, sent) => {
      setState(next);
      setNote(says);
      setTurns([...sent, ...messages.map((m) => ({ from: 'us' as const, text: m }))]);
    },
  });
  const ended = note !== null && ENDS.includes(note);
  const waiting = turns[turns.length - 1]?.from === 'person';
  const send = () => {
    const words = text.trim();
    // After a failed answer the last message is still waiting: Send tries it again.
    if (ask.isPending || ended || (!words && !waiting)) return;
    const next = words ? [...turns, { from: 'person' as const, text: words }] : turns;
    setTurns(next);
    setText('');
    setNote(null);
    ask.mutate(next);
  };
  const again = () => {
    setTurns([]);
    setState({});
    setNote(null);
    setText('');
    ask.reset();
  };
  return (
    <Card title={w.title}>
      <div className="ceo-note">{w.subtitle}</div>
      {turns.length === 0 && (
        <SelectField label={w.asks} value={group} onChange={setGroup} options={[{ value: 'at_registration', label: w.asksNow }, { value: 'at_interview', label: w.asksLater }]} />
      )}
      <div data-testid="practice-chat" aria-live="polite" style={{ display: 'grid', gap: 8, margin: '12px 0' }}>
        {turns.map((turn, i) => (
          <div
            key={i}
            style={{
              justifySelf: turn.from === 'person' ? 'end' : 'start', maxWidth: '85%', padding: '8px 12px', borderRadius: 12, border: '1px solid var(--border)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
            }}
          >
            <div className="ceo-sub">{turn.from === 'person' ? w.you : w.bot}</div>
            {turn.text}
          </div>
        ))}
        {ask.isPending && <div className="ceo-sub">{w.writing}</div>}
        {note && w.notes[note] && <div className="ceo-note" role="status">{w.notes[note]}</div>}
      </div>
      {ask.error && <ErrorState error={ask.error} compact />}
      {!ended && (
        <form onSubmit={(e) => { e.preventDefault(); send(); }}>
          <TextField label={w.box} value={text} onChange={setText} placeholder={w.placeholder} maxLength={1000} />
        </form>
      )}
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        {!ended && <Button variant="primary" onClick={send} disabled={ask.isPending || (!text.trim() && !waiting)}>{w.send}</Button>}
        {turns.length > 0 && <Button variant="secondary" onClick={again} disabled={ask.isPending}>{w.again}</Button>}
      </div>
    </Card>
  );
}
