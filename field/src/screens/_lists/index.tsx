import { useState, type ReactNode } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Icon, Text } from '@/components';
import type { ListGroup } from '@/api/endpoints';
import { useI18n, type MessageKey } from '@/i18n';
import { initials } from '@/lib/format';
import { colors, fonts, radius, touch } from '@/theme';

/**
 * Laboura Field lists (Master Guide, "Laboura Field lists, decided 22 Nov
 * evening"): the pieces the Businesses and Job seekers lists share — the
 * filter chips (All · Needs action · Waiting for Team Lead · Active · Done),
 * the row (name in bold first, one plain status line, a few small lines) and
 * its right side: a green "Done", "Waiting" (the Team Lead), or ONE button.
 */
export type ListFilter = 'all' | ListGroup;
export const LIST_FILTERS: ListFilter[] = ['all', 'needs_action', 'waiting_tl', 'active', 'done'];

/** The filter chips, wrapping onto a second line rather than scrolling sideways (360 px). */
const CHIP_HIT_SLOP = { top: Math.max(0, (touch.min - 32) / 2), bottom: Math.max(0, (touch.min - 32) / 2), left: 2, right: 2 };

export function FilterChips({ value, onChange, counts, testID, inline }: {
  value: ListFilter;
  onChange: (f: ListFilter) => void;
  counts: Record<ListFilter, number>;
  testID: string;
  inline?: boolean;
}) {
  const { t } = useI18n();
  return (
    <View style={inline ? styles.controls : styles.chips} accessibilityRole="tablist" testID={testID}>
      {LIST_FILTERS.map((f) => {
        const on = f === value;
        return (
          <Pressable
            key={f}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(f)}
            style={[styles.chip, on && styles.chipOn]}
            hitSlop={CHIP_HIT_SLOP}
            testID={`${testID}-${f}`}
          >
            <Text style={[styles.chipText, on && styles.chipTextOn]}>
              {t(`lists.filter.${f}` as MessageKey)}
              {f !== 'all' && counts[f] > 0 ? ` · ${counts[f]}` : ''}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * 16 Dec 2026 (owner): the filter chips and the sort chips on ONE compact line that scrolls sideways when the
 * screen is narrow (My businesses, My job seekers), instead of two tall wrapped rows.
 */
export function ListControls({ filter, onFilter, counts, sort, onSort, testID }: {
  filter: ListFilter;
  onFilter: (f: ListFilter) => void;
  counts: Record<ListFilter, number>;
  sort: ListSort;
  onSort: (s: ListSort) => void;
  testID: string;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.controls} testID={`${testID}-controls`}>
      <FilterChips value={filter} onChange={onFilter} counts={counts} testID={`${testID}-chips`} inline />
      <View style={styles.controlsDivider} />
      <SortChips value={sort} onChange={onSort} testID={`${testID}-sort`} inline />
    </ScrollView>
  );
}

/**
 * 26 Nov (owner testing): how the list is ordered. "Needs action first" is the
 * server's order (as before); Newest / Oldest go by when it was registered;
 * A–Z by name.
 */
export type ListSort = 'action' | 'newest' | 'oldest' | 'az';
export const LIST_SORTS: ListSort[] = ['action', 'newest', 'oldest', 'az'];

export function sortList<T extends { name: string }>(rows: T[], sort: ListSort, createdAt: (row: T) => string | null | undefined): T[] {
  if (sort === 'action') return rows;
  const copy = [...rows];
  if (sort === 'az') return copy.sort((a, b) => a.name.localeCompare(b.name, 'en-IN', { sensitivity: 'base' }));
  const time = (row: T) => {
    const at = createdAt(row);
    return at ? Date.parse(at) : 0;
  };
  return copy.sort((a, b) => (sort === 'newest' ? time(b) - time(a) : time(a) - time(b)));
}

export function useListSort() {
  return useState<ListSort>('action');
}

/** "Sort: Needs action first · Newest · Oldest · A–Z", as small chips that wrap. */
export function SortChips({ value, onChange, testID, inline }: { value: ListSort; onChange: (s: ListSort) => void; testID: string; inline?: boolean }) {
  const { t } = useI18n();
  return (
    <View style={inline ? styles.controls : styles.chips} accessibilityRole="radiogroup" testID={testID}>
      <Text style={styles.sortLabel}>{t('lists.sort')}</Text>
      {LIST_SORTS.map((s) => {
        const on = s === value;
        return (
          <Pressable
            key={s}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(s)}
            style={[styles.chip, on && styles.chipOn]}
            hitSlop={CHIP_HIT_SLOP}
            testID={`${testID}-${s}`}
          >
            <Text style={[styles.chipText, on && styles.chipTextOn]}>{t(`lists.sort.${s}` as MessageKey)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * 21 Dec 2026 (owner: "filter with areas what we have registered"): the areas of my people (or shops) with how many
 * each has, as chips you can tick, several at once. "All areas" clears them. The server matches a job seeker by his
 * home area or a preferred work area, a business by its own area.
 */
export function AreaChips({ areas, value, onChange, testID }: { areas: readonly { name: string; count: number }[] | undefined; value: readonly string[]; onChange: (next: string[]) => void; testID: string }) {
  const { t } = useI18n();
  if (!areas || areas.length === 0) return null;
  const on = (name: string) => value.some((v) => v.toLowerCase() === name.toLowerCase());
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.controls} testID={testID}>
      <Text style={styles.sortLabel}>{t('lists.area')}</Text>
      <Pressable accessibilityRole="button" accessibilityState={{ selected: value.length === 0 }} onPress={() => onChange([])} style={[styles.chip, value.length === 0 && styles.chipOn]} hitSlop={CHIP_HIT_SLOP} testID={`${testID}-all`}>
        <Text style={[styles.chipText, value.length === 0 && styles.chipTextOn]}>{t('lists.area.all')}</Text>
      </Pressable>
      {areas.map((a) => (
        <Pressable
          key={a.name}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: on(a.name) }}
          onPress={() => onChange(on(a.name) ? value.filter((v) => v.toLowerCase() !== a.name.toLowerCase()) : [...value, a.name])}
          style={[styles.chip, on(a.name) && styles.chipOn]}
          hitSlop={CHIP_HIT_SLOP}
          testID={`${testID}-${a.name}`}
        >
          <Text style={[styles.chipText, on(a.name) && styles.chipTextOn]}>{`${a.name} (${a.count})`}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/** How many rows each chip holds. */
export function countGroups(rows: { row?: { group: ListGroup } }[]): Record<ListFilter, number> {
  const counts: Record<ListFilter, number> = { all: rows.length, needs_action: 0, waiting_tl: 0, active: 0, done: 0 };
  for (const r of rows) if (r.row) counts[r.row.group] += 1;
  return counts;
}

/** The rows under a chip. */
export function filterRows<T extends { row?: { group: ListGroup } }>(rows: T[], filter: ListFilter): T[] {
  return filter === 'all' ? rows : rows.filter((r) => r.row?.group === filter);
}

export function useListFilter() {
  return useState<ListFilter>('all');
}

/** The green "Done" mark. */
export function DoneMark({ testID }: { testID?: string }) {
  const { t } = useI18n();
  return (
    <View style={[styles.mark, styles.done]} testID={testID}>
      <Icon name="check" size={14} color={colors.greenText} strokeWidth={2.6} />
      <Text style={[styles.markText, { color: colors.greenText }]}>{t('lists.done')}</Text>
    </View>
  );
}

/** "Waiting": the Team Lead (or the office) has it; nothing to send. */
export function WaitingMark({ testID }: { testID?: string }) {
  const { t } = useI18n();
  return (
    <View style={[styles.mark, styles.waiting]} testID={testID}>
      <Icon name="clock" size={14} color={colors.amber} strokeWidth={2.4} />
      <Text style={[styles.markText, { color: colors.amber }]}>{t('lists.waiting')}</Text>
    </View>
  );
}

/** The ONE next-step button on a row: small, at least 48 px tall, works right there. */
export function RowButton({ label, onPress, loading, disabled, testID }: {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  testID?: string;
}) {
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && styles.buttonPressed, off && styles.buttonOff]}
      testID={testID}
    >
      <Text style={styles.buttonText} numberOfLines={2}>
        {loading ? '…' : label}
      </Text>
    </Pressable>
  );
}

/** The selfie in a small round frame, or the first letters of the name. */
export function Avatar({ name, photoUrl, size = 44, testID }: { name: string; photoUrl?: string | null; size?: number; testID?: string }) {
  const [failed, setFailed] = useState(false);
  const frame = { width: size, height: size, borderRadius: size / 2 };
  if (photoUrl && !failed) {
    return <Image source={{ uri: photoUrl }} style={[styles.avatar, frame]} onError={() => setFailed(true)} accessibilityIgnoresInvertColors testID={testID} />;
  }
  return (
    <View style={[styles.avatar, styles.initials, frame]} testID={testID ? `${testID}-initials` : undefined}>
      <Text style={[styles.initialsText, { fontSize: Math.round(size * 0.36) }]}>{initials(name)}</Text>
    </View>
  );
}

/**
 * One row: name in bold and larger first, the plain status line under it,
 * then small lines (numbers, area, code and masked phone); on the right the
 * Done / Waiting / button. Tapping the row opens the profile.
 */
export function PersonRow({ leading, name, status, statusTone = 'ink', lines, small, trailing, onPress, last, testID }: {
  leading: ReactNode;
  name: string;
  status: string;
  statusTone?: 'ink' | 'red' | 'green' | 'amber';
  lines?: { text: string; tone?: 'red' }[];
  small?: string;
  trailing?: ReactNode;
  onPress: () => void;
  last?: boolean;
  testID?: string;
}) {
  const statusColor = statusTone === 'red' ? colors.tomato : statusTone === 'green' ? colors.greenText : statusTone === 'amber' ? colors.amber : colors.ink;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, !last && styles.divider, pressed && styles.pressed]}
      testID={testID}
    >
      {leading}
      <View style={styles.text}>
        <Text style={styles.name} numberOfLines={1}>
          {name}
        </Text>
        <Text style={[styles.status, { color: statusColor }]} testID={testID ? `${testID}-status` : undefined}>
          {status}
        </Text>
        {(lines ?? []).filter((l) => l.text).map((l, i) => (
          <Text key={i} variant="small" color={l.tone === 'red' ? colors.tomato : colors.soft}>
            {l.text}
          </Text>
        ))}
        {small ? (
          <Text variant="tiny" testID={testID ? `${testID}-small` : undefined}>
            {small}
          </Text>
        ) : null}
      </View>
      {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  // Tall enough (touch.min) that each 32 px chip's hitSlop is not clipped by its parent on a touch phone.
  controls: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: touch.min },
  controlsDivider: { width: 1, alignSelf: 'stretch', backgroundColor: colors.border, marginHorizontal: 4 },
  sortLabel: { fontFamily: fonts.body700, fontSize: 12.5, color: colors.ink, alignSelf: 'center', marginRight: 2 },
  // 16 Dec 2026 (owner): compact chips so the filters and sort take one line; the touch area stays
  // touch.min tall through hitSlop on each chip.
  chip: {
    minHeight: 32,
    justifyContent: 'center',
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipOn: { backgroundColor: colors.blue, borderColor: colors.blue },
  chipText: { fontFamily: fonts.body700, fontSize: 12.5, color: colors.blue },
  chipTextOn: { color: colors.white },
  mark: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.pill },
  done: { backgroundColor: colors.green100 },
  waiting: { backgroundColor: colors.amber100 },
  markText: { fontFamily: fonts.body700, fontSize: 12 },
  button: {
    minHeight: touch.min,
    maxWidth: 124,
    justifyContent: 'center',
    paddingHorizontal: 10,
    borderRadius: radius.md,
    backgroundColor: colors.blue,
  },
  buttonPressed: { backgroundColor: colors.bluePressed },
  buttonOff: { opacity: 0.5 },
  buttonText: { fontFamily: fonts.body700, fontSize: 12.5, color: colors.white, textAlign: 'center' },
  avatar: { backgroundColor: colors.navy100 },
  initials: { alignItems: 'center', justifyContent: 'center' },
  initialsText: { fontFamily: fonts.display700, color: colors.navy },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: touch.min, paddingVertical: 12 },
  divider: { borderBottomWidth: 1, borderBottomColor: colors.border },
  pressed: { opacity: 0.6 },
  text: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontFamily: fonts.display700, fontSize: 16, color: colors.navy, lineHeight: 21 },
  status: { fontFamily: fonts.body500, fontSize: 13.5, lineHeight: 19 },
  trailing: { alignItems: 'flex-end', flexShrink: 0 },
});
