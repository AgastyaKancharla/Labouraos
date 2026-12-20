import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useEndpoints } from '@/api/ApiProvider';
import { useGooglePlaces } from '@/api/serverFeatures';
import { type PlaceChosen, type PlaceSuggestions } from '@/api/endpoints';
import { Text, TextField } from '@/components';
import { useI18n } from '@/i18n';
import { newId } from '@/lib/uuid';
import { colors, radius, touch } from '@/theme';

export const SEARCH_DEBOUNCE_MS = 350;

/**
 * "Find the business on Google" at the top of the shop step (owner approved, 20 Dec 2026): type the shop name, pick
 * it, and its address and pin fill the form. Shown only while the server has a Google key (`/health` `googlePlaces`).
 * It never blocks a registration: nothing found, no signal or any error shows a small note and the agent types.
 * One session token covers the typing and the pick; a new one starts after a pick.
 */
export function GoogleBusinessSearch({ onPick }: { onPick: (name: string, chosen: PlaceChosen) => void }) {
  const { t } = useI18n();
  const { places } = useEndpoints();
  const on = useGooglePlaces();
  const [text, setText] = useState('');
  const [list, setList] = useState<PlaceSuggestions['suggestions']>([]);
  const [state, setState] = useState<'idle' | 'searching' | 'none' | 'error' | 'filled'>('idle');
  const token = useRef(newId());
  const latest = useRef(0);

  useEffect(() => {
    if (!on) return;
    const typed = text.trim();
    if (typed.length < 3) return;
    const run = ++latest.current;
    const timer = setTimeout(() => {
      setState('searching');
      places
        .autocomplete(typed, token.current)
        .then((r) => {
          if (run !== latest.current) return;
          setList(r.suggestions);
          setState(r.unavailable ? 'error' : r.suggestions.length === 0 ? 'none' : 'idle');
        })
        .catch(() => {
          if (run !== latest.current) return;
          setList([]);
          setState('error');
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, on, places]);

  if (!on) return null;
  // Under 3 letters nothing is searched: no suggestions and no note (except the green "filled" one).
  const short = text.trim().length < 3;
  const shown = short ? [] : list;
  const note = short && state !== 'filled' ? 'idle' : state;

  const pick = (s: PlaceSuggestions['suggestions'][number]) => {
    latest.current += 1;
    setList([]);
    places
      .details(s.placeId, token.current)
      .then((chosen) => {
        onPick(s.name, chosen);
        token.current = newId();
        setText('');
        setState('filled');
      })
      .catch(() => setState('error'));
  };

  return (
    <View style={styles.box} testID="fa07-google">
      <TextField
        label={t('fa07.google.label')}
        value={text}
        onChangeText={setText}
        placeholder={t('fa07.google.placeholder')}
        hint={t('fa07.google.help')}
        autoCorrect={false}
        testID="fa07-google-input"
      />
      {shown.map((s) => (
        <Pressable key={s.placeId} accessibilityRole="button" onPress={() => pick(s)} style={styles.option} testID={`fa07-google-option-${s.placeId}`}>
          <Text variant="body">{s.name}</Text>
          {s.secondary ? <Text variant="muted">{s.secondary}</Text> : null}
        </Pressable>
      ))}
      {note === 'searching' ? <Text variant="muted">{t('fa07.google.searching')}</Text> : null}
      {note === 'none' ? <Text variant="muted" testID="fa07-google-note">{t('fa07.google.none')}</Text> : null}
      {note === 'error' ? <Text variant="muted" testID="fa07-google-note">{t('fa07.google.unavailable')}</Text> : null}
      {note === 'filled' ? <Text variant="small" color={colors.greenText} testID="fa07-google-note">{t('fa07.google.filled')}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 6 },
  option: { minHeight: touch.min, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
});
