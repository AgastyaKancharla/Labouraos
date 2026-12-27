import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { Area, Pin, Place } from '@/api/types';
import { postalCodeAt, readPin } from '@/device/location';
import { areaFromLocation, roughPin } from '@/lib/areaFromLocation';
import { useLater } from '@/lib/useLater';
import { isPincode } from '@/lib/validate';
import { t2 } from '../i18n';
import { Pic } from '../pictures';
import { Btn, C, Card, Chip, Col, Grid, Icon, Input, Note, NOTE_FG, Row, Txt, ic } from '../ui';
import { SearchField } from './designForms';
import { RealMap } from './RealMap';
import { OwnPinButton } from './shopFinder';

/**
 * Where a person lives, a shop stands or a partner works: one picker for the three sign-ups (owner, 27 Dec 2026). "Use my
 * location", or type an area or PIN code (Laboura's own list first, then every area of India the server knows), its phases
 * and parts, the PIN code, and a real map of it.
 *
 * `exact`: a shop. The phone's own place is kept and the owner moves the map until the pin is on the shop. Without it only
 * a place to about a kilometre is ever kept: nobody's home.
 */
export interface PlaceValue {
  area: string;
  pincode: string;
  pin: Pin | null;
}

const LOCATE_ICON = 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v4M12 18v4M2 12h4M18 12h4';

interface PlacePickerProps {
  areas: readonly Area[];
  value: PlaceValue;
  onChange: (change: (old: PlaceValue) => PlaceValue) => void;
  exact?: boolean;
  /** "Your area" over the picked one. */
  title?: string;
  /** How many times the button was tapped with something missing here: it turns red. */
  tries?: number;
  /** The kept pin came from Google's search: it is drawn on Google's map only. */
  googlePin?: boolean;
  /** j1, b1 or r1. */
  testPrefix: string;
  children?: ReactNode;
}

/** Most areas shown before anything is typed. */
const AREAS_SHOWN = 8;

/** How far apart two points are, only to put the list in order. */
function away(from: Pin, area: Area): number {
  return Math.hypot(area.latitude - from.latitude, (area.longitude - from.longitude) * Math.cos((from.latitude * Math.PI) / 180));
}

/** One area: a small picture of a place, its name, and the PIN code under it. */
function AreaTile({ name, under, on = false, onPress, testID }: { name: string; under: string; on?: boolean; onPress: () => void; testID: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.tile, on ? styles.tileOn : null]} testID={testID}>
      <Pic name="place" size={32} />
      <Col style={{ flex: 1 }}>
        <Txt v="small" w={600} size={14}>{name}</Txt>
        <Txt v="cap" muted>{under}</Txt>
      </Col>
    </Pressable>
  );
}

/** The point that stands for the picked place: the kept one, or the listed area's middle. */
export function placePoint(areas: readonly Area[], value: PlaceValue): { latitude: number; longitude: number } | null {
  return value.pin ?? areas.find((a) => a.name === value.area) ?? null;
}

export function PlacePicker({ areas, value, onChange, exact = false, title = 'Your area', tries = 0, googlePin = false, testPrefix, children }: PlacePickerProps) {
  const api = useCustomerApi();
  const [q, setQ] = useState('');
  const [locating, setLocating] = useState(false);
  const [note, setNote] = useState('');
  /** Where "Use my location" found the person, to about a kilometre, when no area of ours matched it. */
  const [located, setLocated] = useState<Pin | null>(null);
  const keep = (at: { latitude: number; longitude: number }): Pin => (exact ? { latitude: Number(at.latitude.toFixed(6)), longitude: Number(at.longitude.toFixed(6)) } : roughPin(at));

  const pick = (area: string, pincode: string, pin: Pin | null = null) => {
    onChange(() => ({ area, pincode, pin }));
    setQ('');
    setNote('');
  };
  const locate = async (): Promise<void> => {
    if (locating) return;
    setLocating(true);
    setNote('');
    const result = await readPin();
    if (result.status !== 'ok') {
      setLocating(false);
      setNote(result.status === 'denied' ? 'Location is switched off for Laboura. Pick your area from the list.' : 'We could not find where you are. Pick your area from the list.');
      return;
    }
    setLocated(roughPin(result.pin));
    const around = await api.placesAround(roughPin(result.pin)).catch(() => []);
    setLocating(false);
    // The server's own small areas first ("JP Nagar 8th Phase"), then what the phone calls the place.
    const closest = around.find((place) => place.km <= 1) ?? null;
    const where = areaFromLocation([...areas], result.pin, result.postalCode, result.areaName ?? closest?.name);
    const found = where.area ?? closest?.name ?? null;
    // Measured from the person, never from the middle of the area: two phases of one area can be 4 km apart.
    const pin = exact ? result.pin : roughPin(result.pin);
    if (found) pick(found, where.pincode ?? '', pin);
    else {
      if (exact) onChange((old) => ({ ...old, pin }));
      setNote('We could not match your place to an area in our list. Pick the nearest area from the list.');
    }
  };

  const config = useQuery({ queryKey: queryKeys.config, queryFn: () => api.config(), staleTime: 10 * 60_000 });
  const point = placePoint(areas, value);
  const near = point ? { latitude: point.latitude, longitude: point.longitude } : null;
  const wanted = useLater(q.trim(), 300);
  const found = useQuery({
    queryKey: queryKeys.places(wanted),
    queryFn: () => api.places(wanted, near),
    enabled: wanted.length > 2 && !/^\d+$/.test(wanted),
    staleTime: 10 * 60_000,
  });
  // "JP Nagar" alone can be 4 km away from the right phase: its parts are offered at once.
  const partsOf = useQuery({ queryKey: queryKeys.places(value.area), queryFn: () => api.places(value.area, near), enabled: value.area.length > 2, staleTime: 10 * 60_000 });
  const parts = (partsOf.data ?? []).filter((place) => place.name.toLowerCase().startsWith(`${value.area.toLowerCase()} `)).slice(0, 12);
  const pickPlace = async (place: Place, keepPincode = '') => {
    // A shop whose place is known already keeps it: only the area's name gets closer.
    pick(place.name, keepPincode, exact && keepPincode && value.pin ? value.pin : keep(place));
    if (keepPincode) return;
    const code = await postalCodeAt(place.latitude, place.longitude);
    if (code) onChange((old) => (old.area === place.name && !old.pincode ? { ...old, pincode: code } : old));
  };

  const low = q.trim().toLowerCase();
  // Nearest first when we know where the person is, else the list's own order. A few tiles; typing shows the rest.
  const here = value.pin ?? located;
  const matching = areas.filter((a) => !low || a.name.toLowerCase().includes(low) || a.pincode.includes(low));
  const listed = (here ? [...matching].sort((a, b) => away(here, a) - away(here, b)) : matching).slice(0, low ? 40 : AREAS_SHOWN);
  // An area that is in no list of the phone's own has its middle from the server's areas.
  const middle = placePoint(areas, { ...value, pin: null }) ?? (partsOf.data ?? []).find((place) => place.name.toLowerCase() === value.area.toLowerCase()) ?? null;
  const noMap = googlePin && config.data?.map?.google !== true;
  const more = low.length > 2 ? (found.data ?? []).filter((place) => !listed.some((a) => a.name.toLowerCase() === place.name.toLowerCase())) : [];
  /** Laboura works all over India: an area that is in no list can be typed. */
  const typed = q.trim().replace(/\s+/g, ' ').slice(0, 120);
  const own = typed.length > 2 && !/^\d+$/.test(typed) && !areas.some((a) => a.name.toLowerCase() === typed.toLowerCase()) ? typed : '';

  return (
    <>
      <Btn label={locating ? 'Finding your area…' : 'Use my location'} d={LOCATE_ICON} variant={value.pin ? 'line' : 'primary'} disabled={locating} onPress={() => void locate()} testID={`${testPrefix}-locate`} />
      {note ? (
        <Note tone="warn">
          <Txt v="note" color={NOTE_FG.warn} testID={`${testPrefix}-place-note`}>{note}</Txt>
        </Note>
      ) : null}
      {value.area ? (
        <Card gap={8}>
          {near && noMap ? (
            middle ? <OwnPinButton onPress={() => onChange((old) => ({ ...old, pin: keep(middle) }))} testID={`${testPrefix}-own-pin`} /> : null
          ) : near ? (
            <>
              <RealMap
                at={near}
                km={exact ? null : 1}
                height={exact ? 260 : 190}
                onMove={exact ? (at) => onChange((old) => ({ ...old, pin: keep(at) })) : undefined}
                label={t2('Map of {area}', { area: value.area })}
                testID={`${testPrefix}-map`}
              />
              {exact ? <Txt v="small" w={700}>Move the map until the pin is on your shop.</Txt> : null}
            </>
          ) : null}
          <Txt v="tiny" muted>{title}</Txt>
          <Txt v="h2" testID={`${testPrefix}-area`}>{value.area}</Txt>
          {parts.length > 0 ? (
            <Col gap={8}>
              <Txt v="small" w={700}>{t2('Which part of {area}?', { area: value.area })}</Txt>
              <Row wrap gap={8}>
                {parts.map((place) => (
                  <Chip key={place.name} label={place.name.slice(value.area.length + 1)} on={false} onPress={() => void pickPlace(place, value.pincode)} />
                ))}
              </Row>
            </Col>
          ) : null}
          <Input label="PIN code" value={value.pincode} onChangeText={(text) => onChange((old) => ({ ...old, pincode: text.replace(/\D/g, '').slice(0, 6) }))} keyboardType="number-pad" maxLength={6} bad={value.area !== '' && !isPincode(value.pincode) && tries} testID={`${testPrefix}-pincode`} />
        </Card>
      ) : null}
      <SearchField label="Type your area" placeholder={value.area ? 'Not right? Type another area' : 'Type your area or PIN code'} value={q} onChangeText={setQ} bad={!value.area && tries} testID={`${testPrefix}-area-search`} />
      {low.length > 0 || !value.area ? (
        <Col gap={8}>
          <Grid cols={2} gap={8}>
            {listed.map((a) => (
              <AreaTile key={`${a.name}-${a.pincode}`} name={a.name} under={a.pincode} on={a.name === value.area} onPress={() => pick(a.name, a.pincode)} testID={`${testPrefix}-area-${a.name}`} />
            ))}
            {more.map((place) => (
              <AreaTile key={`${place.name}-${place.city}-${place.latitude}`} name={place.name} under={place.city} onPress={() => void pickPlace(place)} testID={`${testPrefix}-place-${place.name}`} />
            ))}
          </Grid>
          {own ? (
            <Pressable onPress={() => pick(own, value.pincode, exact ? value.pin : null)} accessibilityRole="button" style={styles.own} testID={`${testPrefix}-area-own`}>
              <Icon d={ic.plus} size={20} color={C.orangeText} />
              <Txt v="small" w={600} color={C.orangeText} style={{ flex: 1 }}>{t2('Use "{words}" as my area', { words: own })}</Txt>
            </Pressable>
          ) : null}
          {listed.length === 0 && !own ? <Txt v="small" muted>We do not have this area in our list yet. Pick the nearest one.</Txt> : null}
        </Col>
      ) : null}
      {children}
    </>
  );
}

const styles = StyleSheet.create({
  tile: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 60, paddingVertical: 8, paddingHorizontal: 8, borderRadius: 16, borderWidth: 2, borderColor: '#E3E9F5', backgroundColor: C.white },
  tileOn: { borderColor: C.blue, backgroundColor: '#EAF2FF' },
  own: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, borderRadius: 14, paddingVertical: 8, paddingHorizontal: 14, backgroundColor: C.orange100 },
});
