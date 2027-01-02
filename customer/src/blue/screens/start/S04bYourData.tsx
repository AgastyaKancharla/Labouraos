import { useState } from 'react';
import { View } from 'react-native';
import { say } from '../../data/core';
import { useFlags } from '../../data/useFlags';
import { useLegal } from '../../data/useLegal';
import { t } from '../../i18n';
import { C, G } from '../../theme';
import { BlueTop, ErrorBox, Icon, IconBtn, Loading, Screen, Seg, Tap, TextBtn, Txt, type IconName } from '../../ui';
import { back } from '../../nav';

interface Perm {
  icon: IconName;
  title: string;
  when: string;
  parts: readonly (readonly [head: string, words: string])[];
}

/** The design's list: true only on a server that asks the permissions one by one. */
const SEEKER: readonly Perm[] = [
  { icon: 'search', title: 'Use my details to run my account', when: 'We ask now', parts: [['We use', 'Name, birth date, gender, mobile number, work, experience, languages, area, pay and work time. Your photo, if you add one.'], ['Why', 'To match jobs, fix interviews and send you updates by call, SMS and WhatsApp.']] },
  { icon: 'users', title: 'Show my profile to businesses', when: 'We ask when your profile is ready', parts: [['They see', 'First name, age, work, experience, languages and distance, and your photo blurred. After they pay: full name and clear photo.'], ['Never shown', 'Your mobile number and your ID.']] },
  { icon: 'id', title: 'Check my ID', when: 'We ask before you pay', parts: [['We use', 'Your selfie, and the name, birth date and last 4 digits from your ID.'], ['Why', 'To show businesses that you are a real person. We never keep your full Aadhaar number.']] },
  { icon: 'phone', title: 'Record calls', when: 'We ask before your first call', parts: [['We use', 'Recordings of your calls with Laboura and businesses.'], ['Why', 'To solve a problem or a complaint.']] },
  { icon: 'gift', title: 'Offers and news', when: 'Off. Switch on in Settings', parts: [['We use', 'Your mobile number.'], ['Why', 'To tell you about new things.']] },
];
const BUSINESS: readonly Perm[] = [
  { icon: 'bag', title: 'Use my details to run my account', when: 'We ask now', parts: [['We use', 'Your name, role and mobile number. Business name, kind, address, map pin and photo.'], ['Why', 'To post vacancies, fix interviews, make bills and send updates by call, SMS and WhatsApp.']] },
  { icon: 'eye', title: 'What job seekers see', when: 'When you post a vacancy', parts: [['They see', 'Kind of business, area, pay and work. After the interview is booked: name, photo, address and who to ask for.'], ['Never shown', 'Your mobile number.']] },
  { icon: 'phone', title: 'Record calls', when: 'We ask before your first call', parts: [['We use', 'Recordings of your calls with Laboura and job seekers.'], ['Why', 'To solve a problem or a complaint.']] },
  SEEKER[4]!,
];
const RIGHTS: readonly (readonly [string, string])[] = [
  ['Change your mind any time', 'Settings, then My permissions. Stopping is as easy as saying yes.'],
  ['See, correct or delete your details', 'We delete them when they are no longer needed. The law may make us keep some records.'],
  ['Only what is needed goes out', 'Payment, call, SMS and WhatsApp companies get only what they need to help us.'],
];

function PermCard({ perm }: { perm: Perm }) {
  return (
    <View style={{ borderWidth: 1, borderColor: C.line, borderRadius: 18, padding: 13, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: C.sky, alignItems: 'center', justifyContent: 'center' }}>
          <Icon n={perm.icon} size={21} color={C.royal} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt v="b">{perm.title}</Txt>
          {perm.when ? <Txt v="small">{perm.when}</Txt> : null}
        </View>
      </View>
      {perm.parts.map(([head, words]) => (
        <View key={head + words}>
          <Txt style={{ fontSize: 13, fontWeight: '800', color: C.royal }}>{head}</Txt>
          <Txt style={{ fontSize: 14.5, lineHeight: 1.42 }}>{words}</Txt>
        </View>
      ))}
    </View>
  );
}

/** S04b: what we take and why. */
export default function S04bYourData() {
  const [side, setSide] = useState<'job' | 'staff'>('job');
  const { flags, ready, support } = useFlags();
  const staged = flags.stagedPermissions;
  // Until the server asks in stages, its own list is what is shown.
  const live = useLegal(side === 'job' ? 'job_seeker_terms' : 'business_agreement', { page: true, wanted: ready && !staged });
  const asked = side === 'job' ? live.data?.ticks : live.data?.signupTicks;
  const list: readonly Perm[] = staged
    ? side === 'job'
      ? SEEKER
      : BUSINESS
    : (asked ?? []).map((tick) => ({ icon: 'check' as const, title: tick.title, when: '', parts: tick.description ? [['Why', tick.description] as const] : [] }));

  return (
    <Screen testID="s04b">
      <BlueTop>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8 }}>
          <IconBtn n="back" size={24} color={C.white} label="Back" onPress={() => back('S04-Mobile')} testID="back" />
          <Txt accessibilityRole="header" style={{ flex: 1, color: C.white, fontSize: 21, lineHeight: 1.25, fontWeight: '800' }}>
            What we take, and why
          </Txt>
        </View>
        <View style={{ paddingHorizontal: 20, paddingBottom: 16 }}>
          <Seg options={[{ value: 'job', label: 'I want a job' }, { value: 'staff', label: 'I need staff' }]} value={side} onChange={setSide} />
        </View>
      </BlueTop>
      <View style={{ gap: 12, padding: 20 }}>
        {!staged && live.loading ? <Loading rows={3} kind="card" /> : null}
        {!staged && live.error ? <ErrorBox words={say(live.error)} onRetry={live.retry} /> : null}
        {list.map((perm) => (
          <PermCard key={perm.title} perm={perm} />
        ))}
        <View style={{ borderRadius: 20, padding: 16, gap: 12, backgroundImage: G.cardb }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
            <Icon n="shield" size={22} color={C.white} />
            <Txt v="h3" style={{ color: C.white }}>
              Your rights
            </Txt>
          </View>
          {RIGHTS.map(([head, words]) => (
            <View key={head}>
              <Txt v="b" style={{ color: C.white }}>
                {head}
              </Txt>
              <Txt style={{ color: C.onBlue, fontSize: 14 }}>{words}</Txt>
            </View>
          ))}
          <View>
            <Txt v="b" style={{ color: C.white }}>
              Question or complaint?
            </Txt>
            {support?.email ? <Txt style={{ color: C.onBlue, fontSize: 14 }}>{t('Write to {email}.', { email: support.email })}</Txt> : null}
            <Txt style={{ color: C.onBlue, fontSize: 14 }}>Not solved? You can complain to the Data Protection Board of India.</Txt>
          </View>
          <TextBtn tone="white" label="Read privacy policy" to="H08-Privacy" style={{ alignSelf: 'flex-start' }} />
        </View>
        <Tap to="L01-DataNotice" testID="s04b-notice" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 14, borderRadius: 16, backgroundColor: C.sky }}>
          <Icon n="doc" size={19} color={C.royal} />
          <Txt style={{ flex: 1, fontWeight: '800', color: C.royal }}>Full data notice</Txt>
          <Icon n="chev" size={17} color={C.royal} />
        </Tap>
      </View>
    </Screen>
  );
}
