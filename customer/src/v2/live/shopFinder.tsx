import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { FoundShop, Pin } from '@/api/types';
import { useLater } from '@/lib/useLater';
import { asTyped } from '../i18n';
import { Btn, C, Card, Col, Icon, Li, List, Row, Tile, Txt, ic, tileFg } from '../ui';
import { SearchField } from './designForms';

/**
 * The shop on Google, at the sign-up (owner, 27 Dec 2026: "if the business is in Google, it should come up"). The name the
 * owner just typed is looked for at once; one tap takes the address and the pin, and he can still move the pin. Google asks
 * that its places are named as Google's and are drawn on no other company's map (see PlacePicker `googlePin`).
 * Without the search (switched off, no internet, the day's limit) nothing is drawn, and the area is picked as before.
 */

const LONGEST = 120;
const FEWEST = 3;

/** Google's name on what came from Google. Not translated: it is a name. */
export function GoogleCredit() {
  return <Txt v="cap" w={700} muted>{asTyped('Google Maps')}</Txt>;
}

interface ShopFinderProps {
  /** The name on the board, typed a step before. */
  name: string;
  /** Where the shop roughly is, once the owner said it: shops near it come first. */
  near: Pin | null;
  shop: { name: string; address: string } | null;
  onPick: (shop: FoundShop & { name: string }) => void;
  onClear: () => void;
  testID: string;
}

export function useShopSearchOn(): boolean {
  const api = useCustomerApi();
  const config = useQuery({ queryKey: queryKeys.config, queryFn: () => api.config(), staleTime: 10 * 60_000 });
  return config.data?.shopSearch === true;
}

export function ShopFinder({ name, near, shop, onPick, onClear, testID }: ShopFinderProps) {
  const api = useCustomerApi();
  const on = useShopSearchOn();
  const [session, setSession] = useState(() => Crypto.randomUUID());
  const [text, setText] = useState(name.trim().slice(0, LONGEST));
  const wanted = useLater(text.trim(), 400);
  const found = useQuery({
    queryKey: ['shop-search', wanted, near ? near.latitude.toFixed(2) : '', near ? near.longitude.toFixed(2) : ''],
    queryFn: () => api.findShops(wanted, session, near),
    enabled: on && shop === null && wanted.length >= FEWEST,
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
  if (!on) return null;
  if (shop) {
    return (
      <Card gap={10} testID={`${testID}-picked`}>
        <Row gap={12} align="flex-start">
          <Tile tone="green">
            <Icon d={ic.check} size={22} color={tileFg('green')} sw={3} />
          </Tile>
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
  // The search does not work now: the page is as it is without it.
  if (found.isError || found.data === null) return null;
  const rows = wanted.length >= FEWEST ? (found.data ?? []) : [];
  return (
    <Card gap={12} testID={testID}>
      <Txt v="h2">{rows.length > 0 ? 'Is this your shop?' : 'Find your shop on Google Maps'}</Txt>
      <SearchField label="Name of your shop" placeholder="Name of your shop and area" value={text} onChangeText={(next) => setText(next.slice(0, LONGEST))} testID={`${testID}-search`} />
      {found.isLoading ? <Txt v="small" muted>Looking…</Txt> : null}
      {rows.length > 0 ? (
        <>
          <List>
            {rows.map((row, i) => (
              <Li
                key={row.placeId}
                left={<Tile small tone="blue"><Icon d={ic.pin} size={18} color={tileFg('blue')} sw={2} /></Tile>}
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
      ) : found.isSuccess && wanted.length >= FEWEST ? (
        <Txt v="small" muted testID={`${testID}-none`}>Not on Google Maps? No problem. Use your location below.</Txt>
      ) : null}
      {pick.isPending ? <Txt v="small" muted>Getting the address…</Txt> : null}
      {pick.isError ? <Txt v="small" color={C.redText} testID={`${testID}-problem`}>Google did not answer. Use your location below.</Txt> : null}
    </Card>
  );
}

/** Where a shop from Google stands while the app may not draw it (the map on the phone is not Google's): words, and the way to an own pin. */
export function OwnPinButton({ onPress, testID }: { onPress: () => void; testID: string }) {
  return <Btn label="Put the pin on the map myself" variant="line" size="sm" onPress={onPress} testID={testID} />;
}

const styles = StyleSheet.create({ credit: { alignItems: 'flex-end' } });
