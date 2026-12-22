import { type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Tabs, type TabItem } from '../../../components/Tabs';
import { EmbeddedScreen } from '../../../components/TopBar';

/**
 * A page made of tabs that each host an existing screen (Team Lead redesign, 21 Dec 2026). The open tab is in the
 * address (`?tab=`), so a bell link, a bookmark and the Back button land on the right one; every other part of the
 * query string is left alone for the hosted screen (a bell's `?kind=leave&id=…`, a day picker's date).
 */
export interface PageTab<K extends string> extends TabItem<K> {
  render: () => ReactNode;
}

export function useTab<K extends string>(tabs: readonly { key: K }[], fallback: K): [K, (key: K) => void] {
  const [params, setParams] = useSearchParams();
  const asked = params.get('tab');
  const value = tabs.some((t) => t.key === asked) ? (asked as K) : fallback;
  const set = (key: K) => {
    const next = new URLSearchParams();
    next.set('tab', key);
    setParams(next, { replace: true });
  };
  return [value, set];
}

export function TabbedPage<K extends string>({ tabs, fallback, label }: { tabs: readonly PageTab<K>[]; fallback: K; label: string }) {
  const [value, set] = useTab(tabs, fallback);
  const active = tabs.find((t) => t.key === value) ?? tabs[0];
  return (
    <Tabs items={tabs} value={value} onChange={set} label={label}>
      <EmbeddedScreen>
        <div className="tl-embedded" key={active.key}>
          {active.render()}
        </div>
      </EmbeddedScreen>
    </Tabs>
  );
}
