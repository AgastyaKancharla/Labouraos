import { useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { t2 } from '../i18n';
import { kindPic } from '../pictures';
import { Btn, C, Grid, Icon, Txt, ic, type Marked } from '../ui';
import type { KindGroup } from './accountParts';
import { ALL_PICTURE, KIND_PICTURES, PictureTile, SearchField, pictured } from './designForms';
import { TileGroups } from './workSearch';

interface KindPickerProps {
  /** The server's kinds of business, under their groups. */
  groups: readonly KindGroup[];
  onPick: (value: string) => void;
  /** Takes the typed words as the kind, where the server offers "other". */
  onTyped?: (words: string) => void;
  bad?: Marked;
  /** `{testID}-search`, `-{value}`, `-all`, `-pictures`, `-typed`. */
  testID: string;
}

/**
 * The kind of business, the same on every page that asks it: search, a first page of picture tiles with "All kinds",
 * and behind that every kind as tiles under its group.
 */
export function KindPicker({ groups, onPick, onTyped, bad = false, testID }: KindPickerProps) {
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const kinds = groups.flatMap((g) => g.types);
  const low = q.trim().toLowerCase();
  const hits = groups.map((g) => ({ ...g, types: low ? g.types.filter((k) => k.label.toLowerCase().includes(low) || t2(k.label).includes(low)) : g.types })).filter((g) => g.types.length > 0);
  const first = pictured(KIND_PICTURES, kinds.map((k) => k.value)).flatMap(({ name, d }) => {
    const kind = kinds.find((k) => k.value === name);
    return kind ? [{ value: name, label: kind.label, d }] : [];
  });
  const listed = all || low.length > 0 || first.length === 0;
  return (
    <>
      <Txt v="lbl">What kind of business?</Txt>
      <SearchField label="What kind of business?" placeholder="Type it: restaurant, shop, hospital…" value={q} onChangeText={setQ} bad={bad} testID={`${testID}-search`} />
      {listed ? (
        <>
          <TileGroups groups={hits.map((g) => ({ key: g.key, label: g.label, items: g.types.map((k) => ({ key: k.value, label: k.label, pic: kindPic(k.value), testID: `${testID}-${k.value}` })) }))} onPick={onPick} />
          {hits.length === 0 && onTyped && low.length > 1 ? (
            <Pressable onPress={() => onTyped(q.trim())} accessibilityRole="button" style={styles.addRow} testID={`${testID}-typed`}>
              <Icon d={ic.plus} size={20} color={C.orangeText} />
              <Txt v="small" w={600} color={C.orangeText} style={{ flex: 1 }}>{t2('Use "{words}"', { words: q.trim() })}</Txt>
            </Pressable>
          ) : null}
          {hits.length === 0 && !onTyped ? (
            <Txt v="tiny" muted>
              No kind matches. Try another word, or pick Other.
            </Txt>
          ) : null}
          {first.length > 0 ? (
            <Btn
              variant="line"
              size="sm"
              label="Show the pictures"
              onPress={() => {
                setAll(false);
                setQ('');
              }}
              testID={`${testID}-pictures`}
            />
          ) : null}
        </>
      ) : (
        <>
          <Txt v="lbl">Or tap a picture</Txt>
          <Grid cols={3}>
            {first.map((tile) => (
              <PictureTile key={tile.value} label={tile.label} d={tile.d} onPress={() => onPick(tile.value)} testID={`${testID}-${tile.value}`} />
            ))}
            <PictureTile label="All kinds" d={ALL_PICTURE} onPress={() => setAll(true)} testID={`${testID}-all`} />
          </Grid>
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, borderRadius: 14, paddingVertical: 8, paddingHorizontal: 14, backgroundColor: C.orange100 },
});
