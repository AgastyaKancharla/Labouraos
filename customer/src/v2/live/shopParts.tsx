import { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import * as Crypto from 'expo-crypto';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { isApiError } from '@/api/errors';
import { shopCheckKey, type ShopCheck, type ShopPlace, type ShopPlaceChoice } from '@/api/shopCheck';
import { readPin } from '@/device/location';
import { useI18n } from '@/i18n';
import { LiveCapture } from '@/verify/LiveCapture';
import type { PhotoFile } from '@/verify/types';
import { asTyped, t2 } from '../i18n';
import { formatShiftTime } from '../i18n/format';
import { useNav } from '../nav';
import { BigIcon, Btn, C, Card, Col, Input, Li, List, Note, NOTE_FG, Num, Row, TileIcon, Txt, ic, type Tone } from '../ui';
import { ErrorBody, LoadingBody } from './accountParts';
import { plainError } from './jobSeekerForm';
import { useMeetingsOn, usePaySwitch } from './payParts';
import { ProofSteps } from './proofParts';

/**
 * The shop check (contract §27; the owner's decision of 26 Dec 2026): at the first job the owner picks his shop on Google Maps
 * and takes one live photo there. The server passes it by itself; only what it cannot pass is a call from Laboura. It never
 * stops the business from posting, looking or tapping Interested, only from paying for its first interview.
 */

export function useShopCheck(profileId: string) {
  const api = useCustomerApi();
  const on = useMeetingsOn();
  const check = useQuery({ queryKey: shopCheckKey(profileId), queryFn: () => api.shopCheck(profileId), enabled: on && profileId !== '', refetchOnMount: 'always', retry: false });
  return { on, check, data: on ? (check.data ?? null) : null };
}

/** "We call Monday to Saturday, 9:00 AM to 7:00 PM": the office's hours, and no promise of a day. */
export function callHours(c: ShopCheck): string {
  return t2('We call Monday to Saturday, {from} to {to}.', { from: formatShiftTime(c.calls.from), to: formatShiftTime(c.calls.to) });
}

const SHOP = 'M3 9l1.5-5h15L21 9M4 9v11h16V9M3 9h18M10 20v-5h4v5';

/** A picture, a title and a line under it: the top of every card of the shop check. */
function ShopLine({ d, tone, title, body }: { d: string; tone: Tone; title: string; body: string }) {
  return (
    <Row gap={12} align="flex-start">
      <TileIcon d={d} tone={tone} />
      <Col gap={4} grow>
        <Txt v="h2">{title}</Txt>
        <Txt v="small" muted>{body}</Txt>
      </Col>
    </Row>
  );
}

/** One of the two things to do, with its number. */
function ShopStep({ n, label }: { n: number; label: string }) {
  return (
    <Row gap={10}>
      <Num>{String(n)}</Num>
      <Txt v="lbl" style={{ flex: 1 }}>{label}</Txt>
    </Row>
  );
}

/** On the business home: the step is due, or Laboura calls. Nothing at any other time. */
export function ShopNews({ profileId }: { profileId: string }) {
  const nav = useNav();
  const { data } = useShopCheck(profileId);
  if (!data) return null;
  if (data.state === 'failed') {
    return (
      <Card variant="focus" tone="due" gap={12} testID="b2-shop-failed">
        <ShopLine d={SHOP} tone="orange" title="We could not confirm your shop" body="Your vacancies are not shown now. Talk to Laboura in Help." />
        <Btn label="Open Help" onPress={() => nav.go('X2Help')} testID="b2-shop-help" />
      </Card>
    );
  }
  // A newer server: the steps stand in "Your business", in one row.
  if (data.proofKinds || data.state !== 'photo' || !data.asked || !data.canDo) return null;
  return (
    <Card variant="flat" gap={12} testID="b2-shop">
      <ShopLine d={SHOP} tone="blue" title="Show us your shop" body="One photo at your shop. It takes a minute, and you need it before you fix your first interview." />
      <Btn label="Show my shop" size="sm" variant="line" block onPress={() => nav.go('B8Setup', { shop: '1' })} testID="b2-shop-go" />
    </Card>
  );
}

const WHY = {
  too_far: 'The photo was not taken near the place you picked. Stand at your shop and take it again.',
  no_location: "Your phone did not give its location. Switch location on and allow it for Laboura, stand at your shop and take the photo again.",
  no_place: null,
  same_shop: null,
  no_proof: null,
} as const;

/** Said with the distance: a wrong shop picked on Google Maps is seen at once. */
const farWords = (km: number) => t2('Your photo was taken {km} km away from the shop you picked on Google Maps. Is it the right shop? If yes, stand at the shop and take the photo there.', { km });

/** What is asked now, wherever the shop check stands. */
export function ShopCheckSteps({ profileId, onDone }: { profileId: string; onDone?: () => void }) {
  const nav = useNav();
  const { check, data } = useShopCheck(profileId);
  const payOn = usePaySwitch() === 'on';
  /** Waiting for the call, he may still show the shop himself: the server takes the photo either way. */
  const [again, setAgain] = useState(false);
  const api = useCustomerApi();
  const config = useQuery({ queryKey: queryKeys.config, queryFn: () => api.config(), staleTime: 10 * 60_000 });
  // Switched off, or the switches could not be read: the check is never asked for, so this must not wait for it.
  const off = config.data !== undefined && config.data.appInterviews !== true;
  if (!data && !off) {
    const failed = config.data === undefined && config.isError ? config : check.isError ? check : null;
    return failed ? <ErrorBody error={failed.error} onRetry={() => void failed.refetch()} /> : <LoadingBody />;
  }
  if (data?.state === 'done') {
    return (
      <>
        <BigIcon bg={C.green100} d={ic.check} color={C.green} />
        <Note tone="ok"><Txt v="note" color={NOTE_FG.ok} testID="shop-done">Your shop is confirmed. You can fix interviews.</Txt></Note>
        {onDone ? <Btn label="Continue" onPress={onDone} testID="shop-continue" /> : null}
      </>
    );
  }
  if (!data || data.state === 'failed' || data.state === 'blocked') {
    return (
      <>
        <Note tone="warn"><Txt v="note" color={NOTE_FG.warn} testID="shop-stopped">This cannot be done here now. Talk to Laboura in Help.</Txt></Note>
        <Btn label="Open Help" variant="line" onPress={() => nav.go('X2Help')} testID="shop-help" />
      </>
    );
  }
  if (data.state === 'proof' && data.canDo) {
    return (
      <>
        <Note tone="ok"><Txt v="note" color={NOTE_FG.ok} testID="shop-photo-ok">Your shop photo is done. One last thing: a proof of your business.</Txt></Note>
        <ProofSteps profileId={profileId} data={data} />
      </>
    );
  }
  if (!data.canDo) return <Note tone="info">Only the owner of the business can do this.</Note>;
  if (data.state === 'call' && !again) {
    return (
      <Card variant="focus" gap={12} testID="shop-call">
        <ShopLine d={ic.phone} tone="blue" title="Laboura will call you about your shop" body={callHours(data)} />
        {data.reason === 'too_far' && data.photoKm ? <Txt v="small" testID="shop-call-why">{farWords(data.photoKm)}</Txt> : null}
        <Txt v="small" muted>{payOn ? 'You can keep looking at people and tapping Interested. You pay for your first interview after this call.' : 'You can keep looking at people and tapping Interested.'}</Txt>
        <Btn label="Do not wait: take the photo again" variant="line" size="sm" onPress={() => setAgain(true)} testID="shop-again" />
      </Card>
    );
  }
  return <ShopPhoto profileId={profileId} data={data} />;
}

function ShopPhoto({ profileId, data }: { profileId: string; data: ShopCheck }) {
  const api = useCustomerApi();
  const client = useQueryClient();
  const { t } = useI18n();
  // Picked at the sign-up: he only checks the name and takes the photo.
  const [place, setPlace] = useState<ShopPlace | null>(data.placeName ? { samePlace: true } : null);
  const [placeName, setPlaceName] = useState(data.placeName ?? '');
  const save = (next: ShopCheck) => {
    client.setQueryData(shopCheckKey(profileId), next);
    void client.invalidateQueries({ queryKey: ['meeting-plans', profileId] });
  };
  const send = useMutation({
    mutationFn: async (photo: PhotoFile) => {
      const pin = await readPin();
      const where = pin.status === 'ok'
        ? { latitude: pin.pin.latitude, longitude: pin.pin.longitude, ...(pin.pin.accuracyM !== null ? { accuracyMeters: pin.pin.accuracyM } : {}) }
        : { locationStatus: pin.status === 'denied' ? ('refused' as const) : ('unavailable' as const) };
      return api.sendShopCheck(profileId, photo, where, place!);
    },
    onSuccess: save,
  });
  const call = useMutation({ mutationFn: () => api.askShopCall(profileId), onSuccess: save });
  const why = data.reason === 'too_far' && data.photoKm && data.photoKm > 1 ? farWords(data.photoKm) : data.reason ? WHY[data.reason] : null;
  const problem = send.error;
  const badPlace = isApiError(send.error) && send.error.code === 'VALIDATION_FAILED';
  // Beside the camera once a shop is picked: a person who just sent a photo is looking there, not at the top of the page.
  const said = (
    <>
      {why && !send.isPending ? <Note tone="warn"><Txt v="note" color={NOTE_FG.warn} testID="shop-why">{why}</Txt></Note> : null}
      {why && data.reason === 'too_far' && place && !send.isPending ? <Btn label="Pick another shop" variant="line" size="sm" onPress={() => setPlace(null)} testID="shop-other" /> : null}
      {why && data.reason === 'no_location' && !send.isPending ? <Btn label="Open phone settings" variant="line" size="sm" onPress={() => void Linking.openSettings()} testID="shop-settings" /> : null}
      {problem ? (
        <Note tone="bad"><Txt v="note" color={NOTE_FG.bad} testID="shop-problem">{badPlace ? 'This link did not open a shop on Google Maps. Pick your shop again.' : plainError(t, problem)}</Txt></Note>
      ) : null}
    </>
  );
  return (
    <Col gap={14}>
      {place ? null : said}
      {place || why ? null : <Note tone="info">Why this photo? It shows that your shop is real, so workers can trust it.</Note>}
      <ShopStep n={1} label={place && 'noPlace' in place ? 'Not on Google Maps' : place ? 'Your shop on Google Maps' : 'Find your shop on Google Maps'} />
      {place ? (
        <List>
          <Li left={<TileIcon d={ic.pin} size={38} tone="green" />} title={'noPlace' in place ? 'My shop is not on Google Maps' : placeName ? asTyped(placeName) : 'Your Google Maps link'} sub="Tap to change" last onPress={() => setPlace(null)} testID="shop-place" />
        </List>
      ) : (
        <PlacePicker profileId={profileId} search={data.placeSearch} onPick={(next, name) => { setPlace(next); setPlaceName(name); }} />
      )}
      {place ? (
        <>
          <ShopStep n={2} label="Take a photo of the front of your shop" />
          <Txt v="note">Stand outside, so that the name board shows. When you send it, the app asks for your location once, to see that the photo was taken at your shop. Your location is not followed.</Txt>
          {said}
          <LiveCapture kind="card" tips={t('owner.shopTips')} takeLabel={t('owner.take')} savingLabel={t('owner.saving')} onCapture={async (photo) => { await send.mutateAsync(photo).catch(() => undefined); return 'retry'; }} testID="shop-photo" />
        </>
      ) : null}
      <Btn label={call.isPending ? 'Sending…' : place && 'noPlace' in place ? 'Skip the photo and call me' : 'My shop is not on Google Maps'} variant="ghost" disabled={call.isPending || send.isPending} onPress={() => (data.proofKinds && !(place && 'noPlace' in place) ? setPlace({ noPlace: true }) : call.mutate())} testID="shop-no-place" />
      {call.error ? <Note tone="bad"><Txt v="note" color={NOTE_FG.bad} testID="shop-call-problem">{plainError(t, call.error)}</Txt></Note> : null}
      <Txt v="tiny" muted center>For a home, a new shop, or if you want us to call you instead.</Txt>
    </Col>
  );
}

const TYPE_PAUSE_MS = 400;

function PlacePicker({ profileId, search, onPick }: { profileId: string; search: boolean; onPick: (place: ShopPlace, name: string) => void }) {
  const api = useCustomerApi();
  const [session] = useState(() => Crypto.randomUUID());
  const [text, setText] = useState('');
  const [found, setFound] = useState<ShopPlaceChoice[]>([]);
  const [asked, setAsked] = useState('');
  const [broken, setBroken] = useState(false);
  const [byLink, setByLink] = useState(!search);
  const [link, setLink] = useState('');
  const typed = text.trim();

  useEffect(() => {
    if (byLink || typed.length < 3) return;
    let gone = false;
    const timer = setTimeout(() => {
      api.shopPlaces(profileId, typed, session).then(
        (rows) => {
          if (gone) return;
          setBroken(rows === null);
          if (rows === null) setByLink(true);
          setFound(rows ?? []);
          setAsked(typed);
        },
        () => { if (!gone) { setBroken(true); setByLink(true); } },
      );
    }, TYPE_PAUSE_MS);
    return () => { gone = true; clearTimeout(timer); };
  }, [api, profileId, typed, session, byLink]);

  if (byLink) {
    const ready = /^https:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps)\/\S+$/i.test(link.trim());
    return (
      <Col gap={10}>
        {broken ? <Note tone="info">The search is not working now. Use the link of your shop instead.</Note> : null}
        <Txt v="note">Open your shop in Google Maps, tap Share, copy the link and paste it here.</Txt>
        <Input label="Google Maps link" value={link} onChangeText={setLink} testID="shop-link" />
        {link.trim() && !ready ? <Txt v="note">The link starts with https://maps.app.goo.gl</Txt> : null}
        <Btn label="Use this link" disabled={!ready} onPress={() => onPick({ mapsLink: link.trim() }, '')} testID="shop-link-use" />
      </Col>
    );
  }
  const rows = typed.length >= 3 ? found : [];
  return (
    <Col gap={10}>
      <Input label="Type the name of your shop" value={text} onChangeText={setText} testID="shop-search" />
      {rows.length > 0 ? (
        <List>
          {rows.map((r, i) => (
            <Li key={r.placeId} left={<TileIcon d={ic.pin} size={38} tone="blue" />} title={asTyped(r.name)} sub={r.area ? asTyped(r.area) : undefined} chevron last={i === rows.length - 1} onPress={() => onPick({ placeId: r.placeId, placeName: r.name, sessionToken: session }, r.name)} testID={`shop-place-${i}`} />
          ))}
        </List>
      ) : null}
      {typed.length >= 3 && asked === typed && rows.length === 0 ? <Txt v="note" testID="shop-none">No shop with this name. Add the area, like Jayanagar.</Txt> : null}
      <Btn label="Paste a Google Maps link instead" variant="ghost" size="sm" onPress={() => setByLink(true)} testID="shop-by-link" />
    </Col>
  );
}
