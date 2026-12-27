import { useState } from 'react';
import { ALL_LANGUAGES, COMMON_LANGUAGES } from '../data/languages';
import { t2 } from '../i18n';
import { Btn, Chip, Row, Txt, ic } from '../ui';
import { PickList, PickRow, SearchField } from './designForms';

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
          <PickList>
            {shown.map((l) => (
              <PickRow key={l.name} label={l.name} sub={l.also && low && !l.name.toLowerCase().includes(low) ? t2('also called: {words}', { words: l.also }) : null} on={values.includes(l.name)} onPress={() => flip(l.name)} testID={`lang-${l.name}`} />
            ))}
            {own ? <PickRow add label={t2('Add "{words}"', { words: typed })} onPress={() => flip(typed.charAt(0).toUpperCase() + typed.slice(1))} testID="lang-own" /> : null}
          </PickList>
        </>
      ) : (
        <Btn label="More languages" d={ic.plus} variant="line" onPress={() => setOpen(true)} testID="lang-more" />
      )}
    </>
  );
}
