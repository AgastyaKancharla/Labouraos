import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ScrollView } from 'react-native';
import type { Trade } from '@/api/types';
import { ALL_WORK } from '../data/lists';
import { t2 } from '../i18n';
import { workPic, type PicName } from '../pictures';
import { C, Chip, Col, Grid, Txt } from '../ui';
import { PictureTile } from './designForms';

/** Other words people use for a work (the design's list), so "chef" finds the server's "Cook". */
const DESIGN_WORDS: ReadonlyMap<string, string> = new Map(ALL_WORK.flatMap(([, entries]) => entries.map(([name, words]) => [name.toLowerCase(), words] as const)));

const wordsOf = (trade: Trade): string[] => [...(trade.alsoCalled ?? []), DESIGN_WORDS.get(trade.name.toLowerCase()) ?? ''].filter(Boolean);

export interface WorkHit {
  trade: Trade;
  /** The other name that was typed ("mali" for Gardener); null when the work's own name matched. */
  by: string | null;
}

/** The works a typed word means: names that start with it first, then names that hold it, then other names people use. */
export function findWork(trades: readonly Trade[], typed: string): WorkHit[] {
  const q = typed.trim().toLowerCase();
  if (!q) return trades.map((trade) => ({ trade, by: null }));
  const hits: { hit: WorkHit; rank: number }[] = [];
  for (const trade of trades) {
    const names = [trade.name.toLowerCase(), t2(trade.name).toLowerCase()];
    if (names.some((n) => n.startsWith(q))) hits.push({ hit: { trade, by: null }, rank: 0 });
    else if (names.some((n) => n.includes(q))) hits.push({ hit: { trade, by: null }, rank: 1 });
    else {
      const other = wordsOf(trade).find((w) => w.toLowerCase().includes(q));
      if (other) hits.push({ hit: { trade, by: other }, rank: 2 });
    }
  }
  return hits.sort((a, b) => a.rank - b.rank).map((h) => h.hit);
}

const OTHER_WORK = 'Other work';

/** The groups in the server's order, each with its works. */
export function workGroups(trades: readonly Trade[]): { name: string; trades: Trade[] }[] {
  const groups = new Map<string, Trade[]>();
  for (const trade of trades) {
    const name = trade.category ?? OTHER_WORK;
    groups.set(name, [...(groups.get(name) ?? []), trade]);
  }
  return [...groups].map(([name, list]) => ({ name, trades: list }));
}

export interface TileItem {
  key: string;
  label: string;
  pic: PicName;
  on?: boolean;
  /** The other name that was typed. */
  note?: string | null;
  testID: string;
}

/** Tiles drawn at once, then a few more each moment: 80 pictures at once make a cheap phone stop. */
const FIRST_TILES = 18;
const MORE_TILES = 12;

/** One tile is drawn again only when something on it changes. */
const Tile = memo(function Tile({ id, label, pic, on, note, testID, onPick }: Omit<TileItem, 'key'> & { id: string; onPick: (key: string) => void }) {
  return <PictureTile label={label} pic={pic} on={on} note={note} onPress={() => onPick(id)} testID={testID} />;
});

/** Picture tiles three in a row, on the page itself, under their quiet group headings. */
export function TileGroups({ groups, onPick }: { groups: readonly { key: string; label: string; items: readonly TileItem[] }[]; onPick: (key: string) => void }) {
  const total = groups.reduce((sum, g) => sum + g.items.length, 0);
  const [drawn, setDrawn] = useState(FIRST_TILES);
  useEffect(() => {
    if (drawn >= total) return undefined;
    const timer = setTimeout(() => setDrawn((n) => n + MORE_TILES), 30);
    return () => clearTimeout(timer);
  }, [drawn, total]);
  const latest = useRef(onPick);
  useEffect(() => {
    latest.current = onPick;
  });
  const pick = useCallback((key: string) => latest.current(key), []);
  // Each group gets what is left after the ones over it.
  const shown = groups.map((g, i) => ({ ...g, items: g.items.slice(0, Math.max(0, drawn - groups.slice(0, i).reduce((sum, over) => sum + over.items.length, 0))) }));
  return (
    <>
      {shown.map((g) =>
        g.items.length > 0 ? (
          <Col key={g.key} gap={8}>
            {g.label ? (
              <Txt v="cap" w={700} color={C.grey} size={13}>
                {g.label}
              </Txt>
            ) : null}
            <Grid cols={3} gap={8}>
              {g.items.map(({ key, ...item }) => (
                <Tile key={key} id={key} {...item} onPick={pick} />
              ))}
            </Grid>
          </Col>
        ) : null,
      )}
    </>
  );
}

interface WorkListProps {
  trades: readonly Trade[];
  typed: string;
  isOn: (name: string) => boolean;
  onPick: (name: string) => void;
  /** Tiles are found as `{testPrefix}-{name}`. */
  testPrefix: string;
  /** Under the works: "add your own", "nothing found". */
  children?: ReactNode;
}

/** Every work, under its group; tap a group to see only that one. Typing searches all of them. */
export function WorkList({ trades, typed, isOn, onPick, testPrefix, children }: WorkListProps) {
  const [group, setGroup] = useState<string | null>(null);
  const searching = typed.trim() !== '';
  const groups = workGroups(trades);
  const grouped = !searching && groups.length > 1;
  const tile = ({ trade, by }: WorkHit): TileItem => ({ key: trade.name, label: trade.name, pic: workPic(trade.name), on: isOn(trade.name), note: by ? t2('also called: {words}', { words: by }) : null, testID: `${testPrefix}-${trade.name}` });
  const shown = grouped
    ? groups.filter((g) => group === null || g.name === group).map((g) => ({ key: g.name, label: g.name, items: g.trades.map((trade) => tile({ trade, by: null })) }))
    : [{ key: 'found', label: '', items: findWork(trades, typed).map(tile) }];
  return (
    <>
      {grouped ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }} testID={`${testPrefix}-groups`}>
          <Chip label="All work" on={group === null} onPress={() => setGroup(null)} />
          {groups.map((g) => <Chip key={g.name} label={g.name} on={group === g.name} onPress={() => setGroup(g.name)} />)}
        </ScrollView>
      ) : null}
      <TileGroups groups={shown} onPick={onPick} />
      {children}
    </>
  );
}
