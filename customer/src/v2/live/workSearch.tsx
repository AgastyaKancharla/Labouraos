import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { Trade } from '@/api/types';
import { ALL_WORK } from '../data/lists';
import { t2 } from '../i18n';
import { C, Chip, Col, Icon, ic, Txt } from '../ui';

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

interface WorkListProps {
  trades: readonly Trade[];
  typed: string;
  isOn: (name: string) => boolean;
  onPick: (name: string) => void;
  /** Rows are found as `{testPrefix}-{name}`. */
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
  const row = ({ trade, by }: WorkHit) => {
    const on = isOn(trade.name);
    return (
      <Pressable key={trade.id} onPress={() => onPick(trade.name)} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.row, on ? { backgroundColor: C.blue100 } : null]} testID={`${testPrefix}-${trade.name}`}>
        <Col grow>
          <Txt v="small" w={600} size={15.5}>{trade.name}</Txt>
          {by ? <Txt v="cap" muted>{t2('also called: {words}', { words: by })}</Txt> : null}
        </Col>
        {on ? <Icon d={ic.check} size={18} color={C.blue} sw={3} /> : null}
      </Pressable>
    );
  };
  return (
    <>
      {grouped ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }} testID={`${testPrefix}-groups`}>
          <Chip label="All work" on={group === null} onPress={() => setGroup(null)} />
          {groups.map((g) => <Chip key={g.name} label={g.name} on={group === g.name} onPress={() => setGroup(g.name)} />)}
        </ScrollView>
      ) : null}
      <View style={styles.box}>
        <ScrollView style={{ maxHeight: 400 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
          {grouped
            ? groups.filter((g) => group === null || g.name === group).map((g) => (
                <View key={g.name}>
                  <View style={styles.head}><Txt v="cap" w={700} color={C.blue}>{g.name}</Txt></View>
                  {g.trades.map((trade) => row({ trade, by: null }))}
                </View>
              ))
            : findWork(trades, typed).map(row)}
          {children}
        </ScrollView>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: 1.5, borderColor: C.blueLine, borderRadius: 16, backgroundColor: C.white, overflow: 'hidden' },
  head: { paddingTop: 12, paddingBottom: 6, paddingHorizontal: 14, backgroundColor: C.page },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 48, paddingVertical: 6, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: C.page, backgroundColor: C.white },
});
