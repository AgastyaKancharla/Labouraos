import { useState } from 'react';
import { LANGUAGES, useI18n, type Language } from '@/i18n';
import { SPOKEN_LANGUAGES, asTyped } from '../i18n';
import { RateLink } from '../board';
import { Chip, Col, Sheet, Txt } from '../ui';

/**
 * "Language" on Me and Account: the same languages as the first screen. A tap changes the whole app at once, and
 * the app's own setter saves the choice on the phone, so the next start is in the same language.
 */
export function LanguageRow({ testID }: { testID: string }) {
  const { language, setLanguage } = useI18n();
  const [open, setOpen] = useState(false);

  const choose = (next: Language) => {
    // A phone that cannot save still goes on in that language until the app is closed.
    void setLanguage(next).catch(() => undefined);
    setOpen(false);
  };

  return (
    <>
      <RateLink k="Language" v={asTyped(LANGUAGES.find((l) => l.code === language)?.name ?? '')} onPress={() => setOpen(true)} testID={testID} />
      <Sheet visible={open} title="Language" onClose={() => setOpen(false)}>
        <Txt v="note">The app changes at once. Your choice is saved on this phone.</Txt>
        <Col gap={8}>
          {SPOKEN_LANGUAGES.map((l) => (
            <Chip key={l.code} label={asTyped(l.name)} on={l.code === language} block onPress={() => choose(l.code)} />
          ))}
        </Col>
      </Sheet>
    </>
  );
}
