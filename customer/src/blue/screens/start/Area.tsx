import { useState } from 'react';
import { View } from 'react-native';
import { readPin } from '@/device/location';
import { areaFromLocation, roughPin, usableAreas } from '@/lib/areaFromLocation';
import { say } from '../../data/core';
import { useAreasAround, useFormOptions, usePlaces, useSeekerSignUp } from '../../data/useRegister';
import { t } from '../../i18n';
import { back, go, useScreenName } from '../../nav';
import { useSignUpDraft } from '../../state/drafts';
import { C } from '../../theme';
import { Btn, ErrorBox, Field, Grid, Chip, Icon, IconBtn, Input, MapView, Note, Sheet, Tap, TextBtn, Txt, useFit } from '../../ui';
import { Wiz } from './parts';

const KMS = [2, 5, 10, 20];

/** J04 and J04b: where the person lives and how far they can go. */
export default function Area() {
  const name = useScreenName();
  const fit = useFit();
  const { draft, patch, ready } = useSignUpDraft('job_seeker');
  const options = useFormOptions();
  const signUp = useSeekerSignUp();
  const [typed, setTyped] = useState<string | null>(null);
  const [ask, setAsk] = useState(false);
  const [list, setList] = useState(name === 'J04b-AreasList');
  const [finding, setFinding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [tried, setTried] = useState(false);

  const areas = usableAreas(options.data?.areas);
  const listed = areas.find((a) => a.name.toLowerCase() === draft.area.toLowerCase());
  const at = draft.pin ?? (listed ? { latitude: listed.latitude, longitude: listed.longitude } : null);
  const around = useAreasAround(at, draft.km);
  const places = usePlaces(typed ?? '', draft.pin);
  const suggestions = typed !== null && typed.trim().length >= 2 ? (places.data ?? []).slice(0, 4) : [];
  const missing = signUp.missing('area');
  const near = around.data ?? [];
  const count = near.length === 1 ? t('1 area in {km} km', { km: draft.km }) : t('{n} areas in {km} km', { n: near.length, km: draft.km });

  const locate = async () => {
    setAsk(false);
    setFinding(true);
    setProblem(null);
    const found = await readPin();
    setFinding(false);
    if (found.status !== 'ok') return setProblem(found.status === 'denied' ? 'Location is off. Type your area.' : 'We could not find you. Type your area.');
    const here = areaFromLocation(areas, found.pin, found.postalCode, found.areaName);
    if (!here.area) return setProblem('We could not find you. Type your area.');
    setTyped(null);
    patch({ area: here.area, pin: here.pin });
  };
  const closeList = () => {
    setList(false);
    if (name === 'J04b-AreasList') back('J04-Area');
  };

  return (
    <Wiz
      head={{ step: 3, name: 'Your area', title: 'Where do you live?', sub: 'We show jobs near this place', shape: 'spot', back: 'J03-Work' }}
      foot={
        <Btn
          label="Continue"
          busy={!ready}
          testID="j04-continue"
          onPress={() => {
            setTried(true);
            if (!missing) go('J05-PayTime');
          }}
        />
      }
      over={
        <>
          <Sheet
            open={ask}
            title="Allow location?"
            onClose={() => setAsk(false)}
            foot={
              <>
                <Btn label="Allow" onPress={() => void locate()} testID="j04-allow" />
                <TextBtn label="Not now, I will type it" onPress={() => setAsk(false)} />
              </>
            }
          >
            <Txt v="sub">To show jobs near you</Txt>
            <Note icon="pin">Jobs close to home</Note>
            <Note icon="lock">Only while the app is open</Note>
          </Sheet>
          <Sheet open={list} title="Areas you can reach" onClose={closeList} foot={<Btn label="Done" onPress={closeList} />}>
            <Txt raw v="sub">
              {count}
            </Txt>
            {near.map((area) => (
              <View key={area.name} style={{ flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 44, borderBottomWidth: 1, borderBottomColor: C.line }}>
                <Icon n="pin" size={18} color={C.royal} />
                <Txt raw v="b" style={{ flex: 1 }}>
                  {area.name}
                </Txt>
                <Txt raw v="small">
                  {area.name === draft.area ? t('Your area') : t('{n} km', { n: Math.max(1, Math.round(area.km)) })}
                </Txt>
              </View>
            ))}
          </Sheet>
        </>
      }
    >
      <Field label="Area" error={tried && missing && say(missing)}>
        <Input
          icon="pin"
          label="Area"
          placeholder="Type your area"
          value={typed ?? draft.area}
          onChange={(text) => {
            setTyped(text);
            patch({ area: '', pin: null });
          }}
          testID="j04-area"
          after={fit >= 2 ? <IconBtn n="target" label="Use my location" color={C.royal} onPress={() => setAsk(true)} testID="j04-locate" /> : null}
        />
      </Field>
      {suggestions.map((place) => (
        <Tap
          key={`${place.name}-${place.latitude}`}
          testID={`place-${place.name}`}
          onPress={() => {
            setTyped(null);
            patch({ area: place.name, pin: roughPin(place) });
          }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 12, borderRadius: 12, backgroundColor: C.sky }}
        >
          <Icon n="pin" size={18} color={C.royal} />
          <Txt raw v="b" style={{ flex: 1 }}>
            {`${place.name}, ${place.city}`}
          </Txt>
        </Tap>
      ))}
      {fit < 2 ? <TextBtn icon="target" label={finding ? 'Finding you' : 'Use my location'} disabled={finding} onPress={() => setAsk(true)} testID="j04-locate" /> : null}
      {fit >= 2 && finding ? <Note icon="target">Finding you</Note> : null}
      {problem ? <Note tone="warn">{problem}</Note> : null}
      {options.error ? <ErrorBox words={say(options.error)} onRetry={options.retry} /> : null}
      {at && !suggestions.length ? <MapView at={at} km={draft.km} height={[170, 140, 112, 84][fit]!} label="Map of the areas you can reach" /> : null}
      <Field label="How far can you go?">
        <Grid cols={4} gap={8}>
          {KMS.map((km) => (
            <Chip key={km} square style={{ paddingHorizontal: 0 }} on={draft.km === km} onPress={() => patch({ km })} testID={`km-${km}`}>
              {t('{n} km', { n: km })}
            </Chip>
          ))}
        </Grid>
      </Field>
      {at && near.length ? (
        <Tap testID="j04-list" onPress={() => setList(true)} style={{ minHeight: 48, padding: 12, borderRadius: 16, backgroundColor: C.goodBg, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Txt raw v="b" style={{ color: C.goodInk }}>
              {count}
            </Txt>
            {fit < 2 ? (
              <Txt raw lines={1} v="small" style={{ color: C.goodInk }}>
                {near.map((a) => a.name).join(', ')}
              </Txt>
            ) : null}
          </View>
          <Icon n="chev" size={18} color={C.goodInk} />
        </Tap>
      ) : null}
    </Wiz>
  );
}
