import './livecall.css';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useT } from '../i18n/I18nProvider';
import { api } from '../lib/api/client';
import { clockText, transferTarget } from './phone';
import { usePhone } from './PhoneProvider';
import { QuickActions } from './QuickActions';
import { useAddToCall } from './addToCall';
import { isSearchable, useSearch } from '../lib/search/searchApi';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'] as const;

interface TeamMember {
  id: string;
  name: string;
  role: string;
  extension: string;
  free: boolean;
}

/** GET /call-tab/team: the colleagues a call can be handed to. */
export function useTeam(enabled: boolean) {
  return useQuery({ queryKey: ['call-tab', 'team'], queryFn: () => api.get<TeamMember[]>('/call-tab/team'), enabled, staleTime: 15_000 });
}

/** What the person on the call is called: the call's person when this tab placed it, else a plain word. */
function useCallPerson(callRecordId: string | null): string | null {
  const q = useQuery({
    queryKey: ['call-tab', 'who', callRecordId],
    queryFn: async () => {
      const recent = await api.get<{ id: string; name: string | null }[]>('/call-tab/recent');
      return recent.find((r) => r.id === callRecordId)?.name ?? null;
    },
    enabled: Boolean(callRecordId),
    staleTime: 30_000,
  });
  return q.data ?? null;
}

/**
 * The full call screen (7 Dec 2026): who it is with, the clock, and everything an agent needs during a call: mute, hold,
 * the keypad, hand the call to a colleague or another number (now, or after talking to them first), or add that person
 * so all three talk (an interview: job seeker, business and us in the middle).
 */
export function LiveCallPanel() {
  const t = useT();
  const phone = usePhone();
  const [sheet, setSheet] = useState<null | 'keypad' | 'transfer'>(null);
  const name = useCallPerson(phone?.callRecordId ?? null);
  const team = useTeam(sheet === 'transfer');
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Owner, 19 Dec 2026: add a job seeker or a business from our records (search by name, code or number).
  const [find, setFind] = useState('');
  const found = useSearch(sheet === 'transfer' ? find : '', null);
  const addToCall = useAddToCall();
  if (!phone) return null;
  const { state, seconds, actions } = phone;

  if (state.kind === 'ringing') {
    return (
      <section className="lb-live" aria-label={t('phone.live.title')}>
        <h2 className="lb-live__title">{state.auto ? t('phone.live.ringing') : t('phone.live.incoming')}</h2>
        {state.auto && <p className="lb-live__notice" role="note">{t('phone.sayFirst')}</p>}
        <QuickActions variant="panel" />
        {!state.auto && (
          <div className="lb-live__row">
            <button type="button" className="btn bg" onClick={actions.answer}>{t('phone.answer')}</button>
            <button type="button" className="btn bs" onClick={actions.reject}>{t('phone.hangup')}</button>
          </div>
        )}
      </section>
    );
  }
  if (state.kind !== 'live') return null;
  const stage = state.transfer.stage;
  const who = state.transfer.label ?? '';

  const startTransfer = (target: string | null, label: string, handOver: boolean) => {
    if (!target) {
      setError(t('phone.transfer.badNumber'));
      return;
    }
    setError(null);
    actions.transferTo(target, label, handOver);
    setSheet(null);
    setTyped('');
  };
  const pickMember = (m: TeamMember, handOver: boolean) => startTransfer(m.extension, m.name, handOver);
  const typedTarget = transferTarget(typed);
  const typedLabel = typed.replace(/\D/g, '').slice(-4) ? `…${typed.replace(/\D/g, '').slice(-4)}` : t('phone.transfer.number.label');

  return (
    <section className="lb-live" aria-label={t('phone.live.title')} data-testid="live-call">
      <header className="lb-live__head">
        <div>
          <div className="lb-live__eyebrow">{state.held ? t('phone.onHold') : t('phone.live.title')}</div>
          <h2 className="lb-live__title">{name ? t('phone.live.with', { name }) : t('phone.live.unknown')}</h2>
        </div>
        <div className="lb-live__clock" aria-label="call length">{clockText(seconds)}</div>
      </header>
      {state.outgoing && <p className="lb-live__notice" role="note">{t('phone.sayFirst')}</p>}
      <QuickActions variant="panel" />
      <div className="lb-live__chips">
        {state.muted && <span className="lb-live__chip lb-live__chip--warn">{t('phone.live.muted')}</span>}
        {state.held && <span className="lb-live__chip lb-live__chip--warn">{t('phone.onHold')}</span>}
      </div>

      {state.transfer.failed && (
        <p className="lb-live__notice" role="alert">{t('phone.transfer.failed', { name: who, reason: state.transfer.failed })}</p>
      )}

      {stage !== 'none' && (
        <div className="lb-live__transfer" role="status">
          <div>
            {stage === 'calling' && t('phone.transfer.calling', { name: who })}
            {stage === 'talking' && t('phone.transfer.talking', { name: who })}
            {stage === 'merged' && t('phone.transfer.merged', { name: who })}
            {stage === 'calling' && <p className="lb-live__help">{t('phone.transfer.whenAnswered')}</p>}
          </div>
          <div className="lb-live__row">
            {(stage === 'calling' || stage === 'talking') && (
              <>
                <button type="button" className="btn bg" onClick={actions.merge} disabled={state.transfer.busy}>{t('phone.transfer.merge')}</button>
                {(stage === 'talking' || state.transfer.mobile) && (
                  <button type="button" className="btn bs" onClick={actions.handOverNow} disabled={state.transfer.busy}>
                    {t(stage === 'talking' ? 'phone.transfer.handOver' : 'phone.transfer.handOverAnswered')}
                  </button>
                )}
              </>
            )}
            {(stage === 'calling' || stage === 'talking') && (
              <button type="button" className="btn bs" onClick={actions.cancelTransfer} disabled={state.transfer.busy}>{t('phone.transfer.cancel')}</button>
            )}
          </div>
        </div>
      )}

      <div className="lb-live__grid">
        <button type="button" className="lb-live__btn" onClick={actions.toggleMute} aria-pressed={state.muted}>
          {state.muted ? t('phone.unmute') : t('phone.mute')}
        </button>
        <button type="button" className="lb-live__btn" onClick={actions.toggleHold} aria-pressed={state.held} disabled={stage === 'calling'}>
          {state.held ? t('phone.resume') : t('phone.hold')}
        </button>
        <button type="button" className="lb-live__btn" onClick={() => setSheet(sheet === 'keypad' ? null : 'keypad')} aria-pressed={sheet === 'keypad'}>
          {t('phone.keypad')}
        </button>
        <button
          type="button"
          className="lb-live__btn"
          onClick={() => setSheet(sheet === 'transfer' ? null : 'transfer')}
          aria-pressed={sheet === 'transfer'}
          disabled={stage !== 'none'}
        >
          {t('phone.transfer')}
        </button>
        <button
          type="button"
          className="lb-live__btn"
          onClick={() => setSheet('transfer')}
          disabled={stage !== 'none'}
        >
          {t('phone.addPerson')}
        </button>
        <button type="button" className="lb-live__btn lb-live__btn--end" onClick={actions.hangUp}>
          {t('phone.hangup')}
        </button>
      </div>

      {sheet === 'keypad' && (
        <div className="lb-live__sheet" data-testid="keypad">
          <p className="lb-live__help">{t('phone.keypadHint')}</p>
          <div className="lb-live__keys">
            {KEYS.map((k) => (
              <button key={k} type="button" className="lb-live__key" onClick={() => actions.sendKey(k)} aria-label={`key ${k}`}>
                {k}
              </button>
            ))}
          </div>
          {phone.keysSent && <div className="lb-live__help">{t('phone.pressed', { keys: phone.keysSent })}</div>}
          <button type="button" className="btn bs" onClick={() => setSheet(null)}>{t('phone.close')}</button>
        </div>
      )}

      {sheet === 'transfer' && (
        <div className="lb-live__sheet" data-testid="transfer-sheet">
          <h3 className="lb-live__sub">{t('phone.transfer.title')}</h3>
          <p className="lb-live__help">{t('phone.transfer.help')}</p>
          <h4 className="lb-live__sub">{t('phone.transfer.team')}</h4>
          {team.data && team.data.length === 0 && <p className="lb-live__help">{t('phone.transfer.none')}</p>}
          <ul className="lb-live__people">
            {(team.data ?? []).map((m) => (
              <li key={m.id} className="lb-live__person">
                <span>
                  <strong>{m.name}</strong> · {m.role.replace(/_/g, ' ')} · {m.free ? t('phone.transfer.free') : t('phone.transfer.busy')}
                </span>
                <span className="lb-live__row">
                  <button type="button" className="btn bs lb-btn" onClick={() => pickMember(m, true)} title={t('phone.transfer.coldHelp')}>
                    {t('phone.transfer.cold')}
                  </button>
                  <button type="button" className="btn bg lb-btn" onClick={() => pickMember(m, false)} title={t('phone.transfer.warmHelp')}>
                    {t('phone.transfer.warm')}
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <h4 className="lb-live__sub">{t('phone.add.title')}</h4>
          <p className="lb-live__help">{t('phone.add.help')}</p>
          <input
            className="lb-live__input"
            type="search"
            value={find}
            onChange={(e) => setFind(e.target.value)}
            placeholder={t('phone.add.placeholder')}
            aria-label={t('phone.add.title')}
            maxLength={64}
          />
          {isSearchable(find) && found.data && (
            <ul className="lb-live__people" data-testid="add-to-call-results">
              {found.data.results.filter((r) => r.type === 'job_seeker' || r.type === 'business').slice(0, 8).map((r) => (
                <li key={`${r.type}-${r.id}`} className="lb-live__person">
                  <span>
                    <strong>{r.name}</strong> · {r.code}{r.locality ? ` · ${r.locality}` : ''}
                  </span>
                  <button
                    type="button"
                    className="btn bg lb-btn"
                    disabled={addToCall.busy || !addToCall.canAdd}
                    onClick={() => {
                      void addToCall.add({ subjectType: r.type as 'job_seeker' | 'business', subjectId: r.id }).then((ringing) => ringing && setSheet(null));
                    }}
                  >
                    {t('phone.add.go')}
                  </button>
                </li>
              ))}
              {found.data.results.every((r) => r.type !== 'job_seeker' && r.type !== 'business') && <li className="lb-live__help">{t('phone.add.none')}</li>}
            </ul>
          )}
          {addToCall.error && <p className="lb-live__error" role="alert">{addToCall.error}</p>}
          <h4 className="lb-live__sub">{t('phone.transfer.number')}</h4>
          <div className="lb-live__row">
            <input
              className="lb-live__input"
              inputMode="tel"
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value);
                setError(null);
              }}
              placeholder="98xxxxxxxx"
              aria-label={t('phone.transfer.number')}
            />
            <button type="button" className="btn bs lb-btn" onClick={() => startTransfer(typedTarget, typedLabel, true)}>
              {t('phone.transfer.cold')}
            </button>
            <button type="button" className="btn bg lb-btn" onClick={() => startTransfer(typedTarget, typedLabel, false)}>
              {t('phone.transfer.warm')}
            </button>
          </div>
          {error && <p className="lb-live__error" role="alert">{error}</p>}
          <button type="button" className="btn bs" onClick={() => setSheet(null)}>{t('phone.close')}</button>
        </div>
      )}
    </section>
  );
}
