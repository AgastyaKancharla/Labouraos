import { Link } from 'react-router-dom';
import { HOME_COUNTS } from '../../../i18n/tileWords';
import { scoreboardText as sb } from '../../../i18n/scoreboard';
import type { Period } from '../../../lib/period';
import { useScreenPath } from '../../../portals/PortalContext';
import { CountsLine } from '../_kit/CountsLine';
import type { ContactSplit } from './scoreboardTypes';

/**
 * Under the "People who contacted us" number on Home (owner, 27 Dec 2026, B09): the same people split by how they reached us in the
 * chosen days (only wrote on WhatsApp, only rang us, wrote and rang, only a call we picked up), then new or came before, then
 * answered or waiting. Each number opens the list of exactly those people (the server counts and lists with one function, so a
 * number equals its list). The four ways add up to the number above them.
 */
export function ContactSplitCard({ split, period }: { split: ContactSplit; period: Period }) {
  const to = useScreenPath();
  const listPath = (filter: string) => `${to('C-Contacted')}?from=${period.from}&to=${period.to}&${filter}`;
  const lines: { id: string; label: string; value: number; filter: string }[] = [
    { id: 'whatsapp', label: sb('sb9.whatsapp'), value: split.byChannel.whatsapp, filter: 'channel=whatsapp' },
    { id: 'call', label: sb('sb9.call'), value: split.byChannel.call, filter: 'channel=call' },
    { id: 'both', label: sb('sb9.both'), value: split.byChannel.both, filter: 'channel=both' },
    { id: 'picked-up-only', label: sb('sb9.pickedUpOnly'), value: split.byChannel.pickedUpOnly, filter: 'channel=picked_up_only' },
  ];
  const second: typeof lines = [
    { id: 'new', label: sb('sb9.new'), value: split.novelty.new, filter: 'novelty=new' },
    { id: 'came-before', label: sb('sb9.cameBefore'), value: split.novelty.cameBefore, filter: 'novelty=came_before' },
    { id: 'answered', label: sb('sb9.answered'), value: split.state.answered, filter: 'state=answered' },
    { id: 'waiting', label: sb('sb9.waiting'), value: split.state.waiting, filter: 'state=waiting' },
  ];
  const renderLines = (list: typeof lines) =>
    list.map((l) => (
      <li key={l.id}>
        <Link to={listPath(l.filter)} data-testid={`h8-split-${l.id}`} aria-label={sb('sb9.openOne', { label: `${l.label} ${l.value}` })}>
          <span>{l.label}</span>
          <strong>{l.value}</strong>
        </Link>
      </li>
    ));
  return (
    <div className="stage ceo-split" data-testid="h8-split">
      <span className="ceo-stage-label">{sb('sb9.splitTitle')}</span>
      <ul className="ceo-split__list">{renderLines(lines)}</ul>
      <CountsLine>{HOME_COUNTS.contactedSplit}</CountsLine>
      <ul className="ceo-split__list">{renderLines(second)}</ul>
      <CountsLine>{HOME_COUNTS.contactedNewAnswered}</CountsLine>
    </div>
  );
}
