import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ALL_LANGUAGES, COMMON_LANGUAGES, type SpokenLanguage } from '../data/languages';
import { asTyped, t2 } from '../i18n';
import { Btn, C, Grid, Icon, Txt, ic } from '../ui';
import { SearchField } from './designForms';

/** The server keeps up to this many for one person. */
export const MAX_LANGUAGES = 10;

/** How many of the other languages are drawn at a time. */
const PAGE = 12;

/** A language's name in its own letters. One that is not here shows its English name. */
const OWN_LETTERS: Readonly<Record<string, string>> = {
  Kannada: 'ಕನ್ನಡ', Hindi: 'हिन्दी', English: 'English', Tamil: 'தமிழ்', Telugu: 'తెలుగు', Urdu: 'اردو', Malayalam: 'മലയാളം', Marathi: 'मराठी',
  Bengali: 'বাংলা', Odia: 'ଓଡ଼ିଆ', Arabic: 'العربية', Assamese: 'অসমীয়া', Awadhi: 'अवधी', Bhojpuri: 'भोजपुरी', Bodo: 'बड़ो', Chhattisgarhi: 'छत्तीसगढ़ी',
  Dogri: 'डोगरी', Gujarati: 'ગુજરાતી', Haryanvi: 'हरियाणवी', Konkani: 'कोंकणी', Magahi: 'मगही', Maithili: 'मैथिली', Marwari: 'मारवाड़ी', Nepali: 'नेपाली',
  Persian: 'فارسی', Punjabi: 'ਪੰਜਾਬੀ', Rajasthani: 'राजस्थानी', Sanskrit: 'संस्कृतम्', Sindhi: 'सिन्धी', Tulu: 'ತುಳು',
};

interface TileProps {
  name: string;
  note?: string | null;
  on: boolean;
  onPress: () => void;
  testID: string;
}

/** One language: its own letters big, the English name small under it. */
function LanguageTile({ name, note = null, on, onPress, testID }: TileProps) {
  const own = OWN_LETTERS[name];
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.tile, on ? styles.tileOn : null]} testID={testID}>
      <Txt v="h2" center size={own ? ([...own].length > 6 ? 15 : 18) : 14} color={on ? C.blue : C.navy}>
        {asTyped(own ?? name)}
      </Txt>
      {own && own !== name ? (
        <Txt v="cap" muted center size={12}>
          {asTyped(name)}
        </Txt>
      ) : null}
      {note ? (
        <Txt v="cap" muted center size={11}>
          {note}
        </Txt>
      ) : null}
      {on ? (
        <View style={styles.tick}>
          <Icon d={ic.check} size={12} color={C.white} sw={3.6} />
        </View>
      ) : null}
    </Pressable>
  );
}

/** The languages a person speaks: the ten most common as tiles, and every other language of India behind one button. */
export function LanguagePicker({ values, onChange }: { values: readonly string[]; onChange: (next: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [count, setCount] = useState(PAGE);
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
  // The ones chosen from the long list stay in sight with the common ones.
  const top = [...COMMON_LANGUAGES, ...values.filter((name) => !COMMON_LANGUAGES.some((common) => common === name))];
  const matches = (l: SpokenLanguage) => l.name.toLowerCase().includes(low) || t2(l.name).includes(typed) || (OWN_LETTERS[l.name] ?? '').includes(typed) || l.also.includes(low);
  // Without a search: those not on top already. With one: names that begin with what was typed come first.
  const found = low
    ? ALL_LANGUAGES.filter(matches).sort((a, b) => Number(!a.name.toLowerCase().startsWith(low)) - Number(!b.name.toLowerCase().startsWith(low)))
    : ALL_LANGUAGES.filter((l) => !top.includes(l.name));
  const own = low.length > 1 && !ALL_LANGUAGES.some((l) => l.name.toLowerCase() === low || l.also.split(', ').includes(low));
  return (
    <>
      <Grid cols={3} gap={8}>
        {top.map((name) => (
          <LanguageTile key={name} name={name} on={values.includes(name)} onPress={() => flip(name)} testID={`lang-top-${name}`} />
        ))}
      </Grid>
      {full ? <Txt v="small" muted>{t2('You can pick up to {n}. Remove one to add another.', { n: MAX_LANGUAGES })}</Txt> : null}
      {open ? (
        <>
          <SearchField
            label="Search languages"
            placeholder="Type a language"
            value={q}
            onChangeText={(text) => {
              setQ(text);
              setCount(PAGE);
            }}
            testID="lang-search"
          />
          <Grid cols={3} gap={8}>
            {found.slice(0, count).map((l) => (
              <LanguageTile
                key={l.name}
                name={l.name}
                note={l.also && low && !l.name.toLowerCase().includes(low) ? t2('also called: {words}', { words: l.also }) : null}
                on={values.includes(l.name)}
                onPress={() => flip(l.name)}
                testID={`lang-${l.name}`}
              />
            ))}
          </Grid>
          {found.length > count ? <Btn label="Show more" variant="line" size="sm" onPress={() => setCount((n) => n + PAGE)} testID="lang-next" /> : null}
          {own ? (
            <Btn label={t2('Add "{words}"', { words: typed })} d={ic.plus} variant="line" onPress={() => flip(typed.charAt(0).toUpperCase() + typed.slice(1))} testID="lang-own" />
          ) : null}
        </>
      ) : (
        <Btn label="More languages" d={ic.plus} variant="line" onPress={() => setOpen(true)} testID="lang-more" />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  tile: { flexGrow: 1, minHeight: 72, paddingVertical: 8, paddingHorizontal: 4, borderRadius: 16, borderWidth: 2, borderColor: '#E3E9F5', backgroundColor: C.white, alignItems: 'center', justifyContent: 'center', gap: 2 },
  tileOn: { borderColor: C.blue, backgroundColor: '#EAF2FF' },
  tick: { position: 'absolute', top: 4, right: 4, width: 18, height: 18, borderRadius: 9, backgroundColor: C.blue, alignItems: 'center', justifyContent: 'center' },
});
