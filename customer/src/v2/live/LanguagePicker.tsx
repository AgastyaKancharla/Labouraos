import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ALL_LANGUAGES, COMMON_LANGUAGES } from '../data/languages';
import { t2 } from '../i18n';
import { Btn, C, Chip, Col, Icon, Row, Txt, ic } from '../ui';
import { SearchField } from './designForms';

/** The server keeps up to this many for one person. */
export const MAX_LANGUAGES = 10;

/** The languages a person speaks: the ten most common as chips, and every other language of India behind one button. */
export function LanguagePicker({ values, onChange }: { values: readonly string[]; onChange: (next: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const typed = q.trim().replace(/\s+/g, ' ').slice(0, 40);
  const low = typed.toLowerCase();
  const full = values.length >= MAX_LANGUAGES;
  const flip = (name: string) => {
    if (values.includes(name)) onChange(values.filter((x) => x !== name));
    else if (!full) {
      onChange([...values, name]);
      setQ('');
    }
  };
  // The ones he chose from the long list stay in sight with the common ones.
  const chips = [...COMMON_LANGUAGES, ...values.filter((name) => !COMMON_LANGUAGES.some((common) => common === name))];
  const shown = ALL_LANGUAGES.filter((l) => !low || l.name.toLowerCase().includes(low) || t2(l.name).includes(typed) || l.also.includes(low))
    // Names that begin with what was typed come first.
    .sort((a, b) => Number(!a.name.toLowerCase().startsWith(low)) - Number(!b.name.toLowerCase().startsWith(low)));
  const own = low.length > 1 && !ALL_LANGUAGES.some((l) => l.name.toLowerCase() === low || l.also.split(', ').includes(low));
  return (
    <>
      <Row wrap gap={8}>
        {chips.map((name) => (
          <Chip key={name} label={name} on={values.includes(name)} onPress={() => flip(name)} />
        ))}
      </Row>
      {full ? <Txt v="small" muted>{t2('You can pick up to {n}. Remove one to add another.', { n: MAX_LANGUAGES })}</Txt> : null}
      {open ? (
        <>
          <SearchField label="Search languages" placeholder="Type a language" value={q} onChangeText={setQ} testID="lang-search" />
          <View style={styles.box}>
            {shown.map((l) => {
              const on = values.includes(l.name);
              return (
                <Pressable key={l.name} onPress={() => flip(l.name)} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.row, on ? { backgroundColor: C.blue100 } : null]} testID={`lang-${l.name}`}>
                  <Col grow>
                    <Txt v="small" w={600} size={15.5}>{l.name}</Txt>
                    {l.also && low && !l.name.toLowerCase().includes(low) ? <Txt v="cap" muted>{t2('also called: {words}', { words: l.also })}</Txt> : null}
                  </Col>
                  {on ? <Icon d={ic.check} size={18} color={C.blue} sw={3} /> : null}
                </Pressable>
              );
            })}
            {own ? (
              <Pressable onPress={() => flip(typed.charAt(0).toUpperCase() + typed.slice(1))} accessibilityRole="button" style={styles.row} testID="lang-own">
                <Icon d={ic.plus} size={20} color={C.orangeText} />
                <Txt v="small" w={600} color={C.orangeText} style={{ flex: 1 }}>{t2('Add "{words}"', { words: typed })}</Txt>
              </Pressable>
            ) : null}
          </View>
        </>
      ) : (
        <Btn label="More languages" d={ic.plus} variant="line" onPress={() => setOpen(true)} testID="lang-more" />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 16, borderWidth: 1, borderColor: C.line, backgroundColor: C.white, overflow: 'hidden' },
  row: { minHeight: 52, paddingHorizontal: 14, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, borderBottomColor: C.line },
});
