import { useState, type ReactNode } from 'react';
import { View, useWindowDimensions } from 'react-native';
import type { Pin } from '@/api/types';
import { readPin } from '@/device/location';
import { areaFromLocation, roughPin, usableAreas } from '@/lib/areaFromLocation';
import { ConfirmYou } from '../../shared/ConfirmYou';
import { say } from '../../data/core';
import { useFormOptions, usePlaces } from '../../data/useRegister';
import { useDetails } from '../../data/useSeeker';
import { useTeamMessage } from '../../data/useTeamMessage';
import { useVacancyForm } from '../../data/useVacancyForm';
import { pincodeOf } from '../../data/forms';
import { t } from '../../i18n';
import { back, go, reset, useParams, useScreenName } from '../../nav';
import { useSignUpDraft } from '../../state/drafts';
import { useProfile } from '../../state/session';
import { C } from '../../theme';
import { Btn, Field, Foot, Icon, IconBtn, Input, MapView, Note, Screen, Select, Sheet, Tap, Txt, useFit, useRoom, Wrong } from '../../ui';
import { Wiz } from './parts';

/** A phone that is surer than this has found the door (metres). The app's own rule. */
export const SURE_M = 40;
/** Where the map opens before anything is known: the middle of Bengaluru. */
const CITY: Pin = { latitude: 12.9716, longitude: 77.5946 };

export type Found = 'start' | 'finding' | 'found' | 'weak' | 'moved';

export interface Spot {
  pin: Pin | null;
  area: string;
  found: Found;
  metres: number;
}

export const spotReady = (spot: Spot): boolean => spot.pin !== null && (spot.found === 'found' || spot.found === 'moved');

interface MapPageProps {
  start: Spot;
  door: string;
  action: string;
  busy?: boolean;
  problem?: string | null;
  close: () => void;
  done: (spot: Spot, door: string, landmark: string) => void;
}

/** The full map: the pin stays in the middle and the streets move under it. */
function FullMap({ start, door: firstDoor, action, busy, problem, close, done }: MapPageProps) {
  const room = useRoom();
  const { height } = useWindowDimensions();
  const options = useFormOptions();
  const areas = usableAreas(options.data?.areas);
  const [spot, setSpot] = useState(start);
  const [door, setDoor] = useState(firstDoor);
  const [landmark, setLandmark] = useState('');
  const [typed, setTyped] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const places = usePlaces(typed ?? '', spot.pin);
  const suggestions = typed !== null && typed.trim().length >= 2 ? (places.data ?? []).slice(0, 4) : [];

  const here = async () => {
    setFailed(null);
    setSpot((now) => ({ ...now, found: 'finding' }));
    const got = await readPin();
    if (got.status !== 'ok') {
      setSpot((now) => ({ ...now, found: 'start' }));
      return setFailed(got.status === 'denied' ? 'Location is off. Type your area.' : 'We could not find you. Type your area.');
    }
    const metres = got.pin.accuracyM ?? 0;
    const area = areaFromLocation(areas, got.pin, got.postalCode, got.areaName).area;
    setTyped(null);
    setSpot((now) => ({ pin: got.pin, area: area ?? now.area, found: metres > SURE_M ? 'weak' : 'found', metres }));
  };
  const found8 = spot.found === 'found' ? t('Found, within {n} metres', { n: Math.max(1, spot.metres) }) : spot.found === 'weak' ? t('Weak signal, within {n} metres', { n: spot.metres }) : spot.found === 'finding' ? t('Finding you') : spot.found === 'moved' ? t('Pin is on your door') : t('Move the map');
  const tip = spot.found === 'found' ? 'Not on your door? Move the map a little.' : spot.found === 'moved' ? 'Job seekers use this to find you.' : spot.found === 'finding' ? 'Hold on, this takes a few seconds.' : 'Move the map until the pin is on your door.';
  const ready = spotReady(spot) && spot.area.trim() !== '';

  return (
    <Screen
      dark
      scroll={false}
      foot={
        <Foot plain style={{ paddingTop: 10, gap: 8, borderTopLeftRadius: 24, borderTopRightRadius: 24 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Icon n="pin" size={23} color={C.royal} />
            <View style={{ flex: 1 }}>
              <Txt raw v="b">
                {spot.area || t('Type your area')}
              </Txt>
              <Txt v="small">{tip}</Txt>
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Field label="Door number" style={{ flex: 1 }}>
              <Input label="Door number" placeholder="24, ground floor" max={40} value={door} onChange={setDoor} testID="map-door" />
            </Field>
            <Field label="Landmark" style={{ flex: 1 }}>
              <Input label="Landmark" placeholder="Near bus stop" max={60} value={landmark} onChange={setLandmark} testID="map-landmark" />
            </Field>
          </View>
          {failed ? <Wrong>{failed}</Wrong> : null}
          {problem ? <Wrong raw>{problem}</Wrong> : null}
          <Btn label={ready ? action : spotReady(spot) ? 'Type your area' : 'Put the pin on your door first'} kind={ready ? 'primary' : 'off'} busy={busy} onPress={() => (ready ? done(spot, door, landmark) : undefined)} testID="map-done" />
        </Foot>
      }
    >
      <View style={{ paddingTop: room.top, paddingHorizontal: 14, paddingBottom: 8, gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <IconBtn n="back" size={24} label="Back" onPress={close} testID="map-back" />
          <Input search icon="search" label="Search your building or street" placeholder="Search your area" style={{ flex: 1 }} value={typed ?? spot.area} onChange={(text) => setTyped(text)} testID="map-area" />
          <IconBtn n="target" label="Find me again" color={C.royal} onPress={() => void here()} testID="map-here" />
        </View>
        {suggestions.map((place) => (
          <Tap
            key={`${place.name}-${place.latitude}`}
            onPress={() => {
              setTyped(null);
              setSpot({ pin: roughPin(place), area: place.name, found: 'start', metres: 0 });
            }}
            style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 12, backgroundColor: C.sky }}
          >
            <Txt raw v="b">{`${place.name}, ${place.city}`}</Txt>
          </Tap>
        ))}
        <View style={{ alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 14, backgroundColor: spot.found === 'weak' ? C.warnBg : C.goodBg }}>
          <Txt raw style={{ fontSize: 13.5, fontWeight: '800', color: spot.found === 'weak' ? C.warnInk : C.goodInk }}>
            {found8}
          </Txt>
        </View>
      </View>
      <View style={{ flex: 1, paddingHorizontal: 10 }}>
        <MapView
          at={spot.pin ?? CITY}
          height={Math.max(150, height - 470)}
          label="Map. Move it until the pin is on your door"
          onMove={(at) => setSpot((now) => ({ ...now, pin: at, found: 'moved' }))}
          testID="map"
        />
      </View>
    </Screen>
  );
}

/** The page before the full map: "I am at my business now", or a look at the map. */
function Ask({ head, spot, open, later }: { head: Parameters<typeof Wiz>[0]['head']; spot: Spot; open: (locate: boolean) => void; later: ReactNode }) {
  const fit = useFit();
  return (
    <Wiz head={head} foot={later}>
      <Tap onPress={() => open(true)} testID="b03-here" style={{ flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 62, padding: 10, borderRadius: 18, backgroundColor: C.royal }}>
        <Icon n="target" size={26} color={C.white} />
        <View style={{ flex: 1 }}>
          <Txt style={{ color: C.white, fontWeight: '800', fontSize: 16.5 }}>I am at my business now</Txt>
          <Txt style={{ color: C.onBlue, fontSize: 13.5 }}>Use my location</Txt>
        </View>
      </Tap>
      <MapView at={spot.pin ?? CITY} height={[260, 210, 160, 130][fit]!} label="Map" button="Open the map" onPress={() => open(false)} />
      <Txt v="small" center>
        This is the address job seekers get for the interview.
      </Txt>
    </Wiz>
  );
}

const NOWHERE: Spot = { pin: null, area: '', found: 'start', metres: 0 };

/** B03 in the sign-up: the pin, or only the area for later. */
function SignUpPlace({ first }: { first: Found | null }) {
  const { draft, patch } = useSignUpDraft('business');
  const options = useFormOptions();
  const areas = usableAreas(options.data?.areas);
  const [map, setMap] = useState<Spot | null>(first ? { ...NOWHERE, area: draft.area, pin: draft.pin, found: first, metres: first === 'weak' ? 40 : 8 } : null);
  const [later, setLater] = useState(false);
  const saved: Spot = { pin: draft.pin, area: draft.area, found: draft.pin ? 'moved' : 'start', metres: 0 };
  const open = (locate: boolean) => setMap(locate ? { ...saved, found: 'finding' } : saved);

  if (map) {
    return (
      <FullMap
        key={map.found}
        start={map}
        door={draft.address}
        action="Yes, this is my door"
        close={() => setMap(null)}
        done={(spot, door, landmark) => {
          patch({ pin: spot.pin, area: spot.area, address: [door.trim(), landmark.trim()].filter(Boolean).join(', '), pinLater: false });
          go('B04-ShopPhoto');
        }}
      />
    );
  }
  return (
    <>
      <Ask
        head={{ step: 3, name: 'Your place', title: 'Where is your business?', sub: 'Stand at your main door', shape: 'spot', back: 'B02-YourBusiness' }}
        spot={saved}
        open={open}
        later={<Btn kind="ghost" label="I am not there now, do it later" onPress={() => setLater(true)} testID="b03-later" />}
      />
      <Sheet
        open={later}
        title="Which area is it in?"
        onClose={() => setLater(false)}
        foot={
          <Btn
            label="Continue"
            kind={draft.area ? 'primary' : 'wait'}
            testID="b03-later-go"
            onPress={() => {
              if (!draft.area) return;
              patch({ pin: null, pinLater: true });
              setLater(false);
              go('B04-ShopPhoto');
            }}
          />
        }
      >
        <Select label="Area" icon="pin" placeholder="Pick your area" value={draft.area || null} options={areas.map((a) => ({ value: a.name, label: a.name, raw: true }))} onChange={(area) => patch({ area, pin: null })} testID="b03-area" />
      </Sheet>
    </>
  );
}

/** B03d (from Home) and B12b (before a vacancy goes live): the pin of a business that is already with us. */
function OwnPlace({ posting }: { posting: boolean }) {
  const { profile, id } = useProfile('business');
  const details = useDetails(id ?? '');
  const options = useFormOptions();
  const team = useTeamMessage(id);
  const vacancy = useVacancyForm(profile);
  const params = useParams();
  const draftId = params.vacancy ?? params.id ?? '';
  const [map, setMap] = useState<Spot | null>(null);
  const [confirm, setConfirm] = useState(false);
  const values = details.data?.values ?? {};
  const area = typeof values.locality === 'string' ? values.locality : '';
  const locked = details.lockOf('latitude');
  const now: Spot = { pin: typeof values.latitude === 'number' && typeof values.longitude === 'number' ? { latitude: values.latitude, longitude: values.longitude } : null, area, found: 'start', metres: 0 };

  const save = async (spot: Spot, door: string, landmark: string) => {
    if (!spot.pin) return;
    const pincode = pincodeOf(options.data?.areas ?? [], spot.area, spot.pin);
    const out = await details.save.run({
      latitude: spot.pin.latitude,
      longitude: spot.pin.longitude,
      locality: spot.area,
      ...(pincode ? { pincode } : {}),
      ...(door.trim() ? { shopNumber: door.trim() } : {}),
      ...(landmark.trim() ? { landmark: landmark.trim() } : {}),
    });
    if (!out.ok) return;
    if (!posting) reset('B10-Home');
    else if (draftId) setConfirm(true);
    else back('B12-PostJobPay');
  };

  const sheet = (
    <ConfirmYou
      open={confirm}
      onClose={() => setConfirm(false)}
      purpose="confirm_vacancy"
      run={(proof) => vacancy.confirm.run(draftId, proof, false)}
      onDone={() => reset('B13-JobPosted')}
    />
  );

  if (map && !locked) {
    return (
      <>
        <FullMap
          key={map.found}
          start={map}
          door={typeof values.shopNumber === 'string' ? values.shopNumber : ''}
          action={posting ? 'Yes, post my vacancy' : 'Yes, this is my door'}
          busy={details.save.pending}
          problem={details.save.error ? say(details.save.error) : null}
          close={() => setMap(null)}
          done={(spot, door, landmark) => void save(spot, door, landmark)}
        />
        {sheet}
      </>
    );
  }
  return (
    <>
      <Ask
        head={posting ? { name: 'Post a vacancy', title: 'Where will they work?', sub: 'Your vacancy goes live after this', shape: 'spot', back: 'B12-PostJobPay' } : { name: 'Your place', title: 'Where is your business?', sub: 'Stand at your main door', shape: 'spot', back: 'B10-Home' }}
        spot={now}
        open={(locate) => !locked && setMap(locate ? { ...now, found: 'finding' } : now)}
        later={
          locked ? (
            <>
              <Note tone="info" raw>
                {say({ text: locked })}
              </Note>
              {team.available ? (
                <Btn icon="chat" label={team.send.done ? 'Sent to our team' : 'Message us'} busy={team.send.pending} onPress={() => (team.send.done ? go('H04-Chat') : void team.send.run('Please change the map pin of my business.'))} />
              ) : (
                <Btn icon="chat" label="Message us" to="H03-Contact" />
              )}
            </>
          ) : null
        }
      />
      {sheet}
    </>
  );
}

/** B03, B03b, B03c, B03d and B12b. */
export default function BizPlace() {
  const name = useScreenName();
  if (name === 'B03d-SetPinLater' || name === 'B12b-PinFirst') return <OwnPlace posting={name === 'B12b-PinFirst'} />;
  return <SignUpPlace first={name === 'B03b-PlaceFound' ? 'found' : name === 'B03c-WeakSignal' ? 'weak' : null} />;
}
