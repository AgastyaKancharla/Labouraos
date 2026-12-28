import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { FoundShop, Pin } from '@/api/types';
import { readPin } from '@/device/location';
import { roughPin } from '@/lib/areaFromLocation';
import { useLater } from '@/lib/useLater';
import { asTyped } from '../i18n';
import { Btn, C, Card, Col, Li, List, Row, Side, TileIcon, Txt, ic } from '../ui';

/**
 * The shop on Google, at the sign-up (owner, 27 Dec 2026: "if the business is in Google, it should come up"). The name is
 * looked for while it is typed, on the same page (28 Dec 2026); one tap takes the address and the pin, and he can still move the pin. Google asks
 * that its places are named as Google's and are drawn on no other company's map (see PlacePicker `googlePin`).
 * Without the search (switched off, no internet, the day's limit) nothing is drawn, and the area is picked as before.
 */

const LONGEST = 120;
const FEWEST = 3;

/** Google's name on what came from Google. Not translated: it is a name. */
export function GoogleCredit() {
  return <Txt v="cap" w={700} muted>{asTyped('Google Maps')}</Txt>;
}

export function useShopSearchOn(): boolean {
  const api = useCustomerApi();
  const config = useQuery({ queryKey: queryKeys.config, queryFn: () => api.config(), staleTime: 10 * 60_000 });
  return config.data?.shopSearch === true;
}

/** Looks for the shop while its name is typed. `usable` false: the page asks for the place as it does without Google. */
export function useShopSearch(name: string, looking: boolean, near: Pin | null, onPick: (shop: FoundShop & { name: string }) => void) {
  const api = useCustomerApi();
  const on = useShopSearchOn();
  const [session, setSession] = useState(() => Crypto.randomUUID());
  /** "Show shops near me": to about a kilometre, only to put near shops first. Nothing is kept. */
  const [here, setHere] = useState<Pin | null>(null);
  const [locating, setLocating] = useState(false);
  const [noPlace, setNoPlace] = useState(false);
  const around = here ?? near;
  const wanted = useLater(name.trim().slice(0, LONGEST), 400);
  const found = useQuery({
    queryKey: ['shop-search', wanted, around ? around.latitude.toFixed(2) : '', around ? around.longitude.toFixed(2) : ''],
    queryFn: () => api.findShops(wanted, session, around),
    enabled: on && looking && wanted.length >= FEWEST,
    staleTime: 10 * 60_000,
    retry: false,
  });
  const pick = useMutation({
    mutationFn: async (choice: { placeId: string; name: string }) => ({ ...(await api.pickShop(choice.placeId, session)), name: choice.name }),
    onSuccess: (picked) => {
      onPick(picked);
      setSession(Crypto.randomUUID());
    },
  });
  const nearMe = async () => {
    if (locating) return;
    setLocating(true);
    const result = await readPin();
    setLocating(false);
    setNoPlace(result.status !== 'ok');
    if (result.status === 'ok') setHere(roughPin(result.pin));
  };
  return {
    usable: on && !found.isError && found.data !== null,
    rows: wanted.length >= FEWEST ? (found.data ?? []) : [],
    /** The list on the screen is for the words in the box. */
    settled: found.isSuccess && wanted === name.trim().slice(0, LONGEST),
    pick,
    nearMe,
    here,
    locating,
    noPlace,
  };
}

/** The shop he picked, with Google's address. */
export function PickedShop({ shop, onClear, testID }: { shop: { name: string; address: string }; onClear: () => void; testID: string }) {
  return (
    <Card gap={10} testID={`${testID}-picked`}>
      <Row gap={12} align="flex-start">
        <TileIcon d={ic.check} tone="green" />
        <Col gap={3} grow>
          <Txt v="h2">{asTyped(shop.name)}</Txt>
          {shop.address ? <Txt v="tiny" muted>{asTyped(shop.address)}</Txt> : null}
          <GoogleCredit />
        </Col>
      </Row>
      <Txt v="link" onPress={onClear} testID={`${testID}-change`}>Not my shop? Change</Txt>
    </Card>
  );
}

interface ShopChoicesProps {
  search: ReturnType<typeof useShopSearch>;
  /** Long enough to look for. */
  typed: boolean;
  /** Continue was tapped with neither a shop nor an own address. */
  bad: boolean;
  onByHand: () => void;
  testID: string;
}

/** Right under the name box: the shops with that name, and the way on for a shop that is not on Google. */
export function ShopChoices({ search, typed, bad, onByHand, testID }: ShopChoicesProps) {
  const { rows, settled, pick } = search;
  if (!typed) return null;
  return (
    <Card gap={12} testID={testID}>
      {rows.length > 0 ? (
        <>
          <Txt v="h2">Is this your shop?</Txt>
          <List>
            {rows.map((row, i) => (
              <Li
                key={row.placeId}
                left={<TileIcon d={ic.pin} size={38} tone="blue" />}
                title={asTyped(row.name)}
                sub={row.area ? asTyped(row.area) : undefined}
                chevron
                last={i === rows.length - 1}
                onPress={pick.isPending ? undefined : () => pick.mutate(row)}
                testID={`${testID}-${i}`}
              />
            ))}
          </List>
          <View style={styles.credit}><GoogleCredit /></View>
        </>
      ) : (
        <Txt v="small" muted testID={settled ? `${testID}-none` : undefined}>{settled ? 'We did not find this name on Google Maps.' : 'Looking…'}</Txt>
      )}
      {pick.isPending ? <Txt v="small" muted>Getting the address…</Txt> : null}
      {pick.isError ? <Txt v="small" color={C.redText} testID={`${testID}-problem`}>Google did not answer. Add your address yourself.</Txt> : null}
      {search.noPlace ? <Txt v="small" muted>We could not find where you are.</Txt> : null}
      {bad ? <Txt v="small" w={700} color={C.redText} testID={`${testID}-red`}>Pick your shop, or add the address yourself.</Txt> : null}
      <Side>
        <Btn label="Not here? Add address" variant="line" size="sm" onPress={onByHand} testID={`${testID}-by-hand`} />
        {search.here === null ? <Btn label={search.locating ? 'Finding your area…' : 'Shops near me'} variant="line" size="sm" disabled={search.locating} onPress={() => void search.nearMe()} testID={`${testID}-near`} /> : null}
      </Side>
    </Card>
  );
}

/** Where a shop from Google stands while the app may not draw it (the map on the phone is not Google's): words, and the way to an own pin. */
export function OwnPinButton({ onPress, testID }: { onPress: () => void; testID: string }) {
  return <Btn label="Put the pin on the map myself" variant="line" size="sm" onPress={onPress} testID={testID} />;
}

const styles = StyleSheet.create({ credit: { alignItems: 'flex-end' } });
