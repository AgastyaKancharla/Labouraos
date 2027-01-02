import { useState } from 'react';
import { View } from 'react-native';
import type { FoundProfile } from '@/api/types';
import { useFormOptions } from '../../data/useRegister';
import { useShopCheck } from '../../data/useShopCheck';
import { useDetails, useHome } from '../../data/useSeeker';
import { useSignIn } from '../../data/useSignIn';
import { t } from '../../i18n';
import { go, reset, type ScreenName } from '../../nav';
import { useProfile, useSession } from '../../state/session';
import { C } from '../../theme';
import { Btn, ErrorBox, Icon, Loading, Sheet, TextBtn, Txt, type IconName } from '../../ui';
import { say } from '../../data/core';
import { Steps, Wiz } from './parts';

export interface Row {
  icon: IconName;
  label: string;
  value: string | null | undefined;
}

function Rows({ rows }: { rows: readonly Row[] }) {
  return (
    <View>
      {rows
        .filter((row) => row.value)
        .map((row, i) => (
          <View key={row.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
            <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: C.sky, alignItems: 'center', justifyContent: 'center' }}>
              <Icon n={row.icon} size={22} color={C.royal} />
            </View>
            <View style={{ flex: 1 }}>
              <Txt v="small">{row.label}</Txt>
              <Txt raw v="b">
                {row.value}
              </Txt>
            </View>
            <Icon n="check" size={16} color={C.good} />
          </View>
        ))}
    </View>
  );
}

interface CardProps {
  business: boolean;
  name: string;
  rows: readonly Row[];
  steps?: readonly string[];
  change?: ScreenName;
  yes: () => void;
  /** Leaves this record alone and goes to "Message us". */
  leave: () => Promise<void> | void;
  asking?: boolean;
}

/** The card "Hello, …" with what our team already has, and the "Not you?" sheet (S07, S07b, S07d). */
function Card({ business, name, rows, steps = [], change, yes, leave, asking = false }: CardProps) {
  const [ask, setAsk] = useState(asking);
  return (
    <Wiz
      few
      head={{ name: 'Welcome back', title: name ? t('Hello, {name}', { name }) : 'Welcome back', sub: business ? 'Your business is already with us' : 'You told us this on the call', shape: business ? 'store' : 'me', back: 'S04-Mobile' }}
      foot={
        <>
          <Btn label="Yes, this is me" onPress={yes} testID="welcome-yes" />
          <TextBtn label="This is not me" onPress={() => setAsk(true)} testID="welcome-no" />
        </>
      }
      over={
        <Sheet
          open={ask}
          title="Not you?"
          onClose={() => setAsk(false)}
          foot={
            <>
              <Btn icon="chat" label="Message us" testID="not-me-message" onPress={() => void leave()} />
              <TextBtn label="Go back" onPress={() => setAsk(false)} />
            </>
          }
        >
          <Txt v="sub">Sometimes a number gets a new owner. Our team checks and gives you a clean start.</Txt>
        </Sheet>
      }
    >
      <Rows rows={rows} />
      {change ? <TextBtn icon="edit" label="Change my details" to={change} /> : null}
      {steps.length ? <Steps title={steps.length === 1 ? 'Only 1 step left' : t('Only {n} steps left', { n: steps.length })} steps={steps} /> : null}
    </Wiz>
  );
}

/** Before the PIN is made: what the server told after the right code. */
export function Welcome({ found }: { found: FoundProfile }) {
  const signIn = useSignIn();
  const business = found.kind === 'business';
  return (
    <Card
      business={business}
      name={business ? '' : (found.name ?? '').split(' ')[0]!}
      rows={[
        { icon: business ? 'shop' : 'user', label: business ? 'Business' : 'Name', value: found.name },
        { icon: 'bag', label: business ? 'Kind of business' : 'Work', value: found.work ? t(found.work) : null },
        { icon: 'pin', label: 'Area', value: found.area },
      ]}
      yes={() => {
        signIn.goOn();
        go('S05p-MakePin');
      }}
      leave={() => {
        signIn.restart();
        reset('H03-Contact');
      }}
    />
  );
}

function useLeave() {
  const { signOut } = useSession();
  // The right code already joined the record to this account, so the person is signed out.
  return async () => {
    await signOut();
    reset('H03-Contact');
  };
}

/** S07: a job seeker our team added on a call. */
export function WelcomeSeeker({ asking }: { asking?: boolean }) {
  const { id } = useProfile('job_seeker');
  const home = useHome(id ?? '', 'job_seeker');
  const details = useDetails(id ?? '');
  const leave = useLeave();
  if (!home.data) return <Wait load={home} />;
  const values = details.data?.values ?? {};
  const trades = values.trades as unknown as { trade: string }[] | undefined;
  const steps = [home.data.steps.profile === 'done' ? null : 'Your details', home.data.steps.consent === 'done' ? null : 'Your permission'].filter((s): s is string => s !== null);
  return (
    <Card
      business={false}
      asking={asking}
      name={home.data.firstName}
      rows={[
        { icon: 'user', label: 'Name', value: typeof values.name === 'string' ? values.name : home.data.firstName },
        { icon: 'bag', label: 'Work', value: trades?.[0]?.trade ? t(trades[0].trade) : null },
        { icon: 'pin', label: 'Area', value: typeof values.locality === 'string' ? values.locality : null },
      ]}
      steps={steps}
      change="J46-EditProfile"
      yes={() => reset(home.data!.steps.consent === 'done' ? 'J10-Home' : 'J07-ProfileReady')}
      leave={leave}
    />
  );
}

/** S07b: a business our team added on a call or a visit. */
export function WelcomeBusiness() {
  const { id } = useProfile('business');
  const home = useHome(id ?? '', 'business');
  const details = useDetails(id ?? '');
  const shop = useShopCheck(id ?? '');
  const options = useFormOptions();
  const leave = useLeave();
  if (!home.data) return <Wait load={home} />;
  const values = details.data?.values ?? {};
  const noPin = details.data !== null && !values.latitude;
  const noPhoto = shop.next === 'photo';
  const steps = [noPin ? 'Your place on the map' : null, noPhoto ? 'Photo of your place' : null, home.data.tracker.agreement === 'signed' ? null : 'Agreement'].filter((s): s is string => s !== null);
  const kind = options.data?.business?.businessTypeGroups?.flatMap((g) => g.types).find((x) => x.value === values.businessType)?.label;
  return (
    <Card
      business
      name=""
      rows={[
        { icon: 'shop', label: 'Business', value: home.data.name },
        { icon: 'grid', label: 'Kind of business', value: kind ? t(kind) : null },
        { icon: 'pin', label: 'Area', value: typeof values.locality === 'string' ? values.locality : null },
      ]}
      steps={steps}
      change="B35-Details"
      yes={() => reset(noPin ? 'B03d-SetPinLater' : noPhoto ? 'B04-ShopPhoto' : 'B10-Home')}
      leave={leave}
    />
  );
}

function Wait({ load }: { load: ReturnType<typeof useHome> }) {
  return (
    <Wiz few head={{ name: 'Welcome back', title: 'Welcome back', shape: 'me', back: 'S04-Mobile' }}>
      {load.error ? <ErrorBox words={say(load.error)} onRetry={load.retry} /> : <Loading rows={3} />}
    </Wiz>
  );
}
