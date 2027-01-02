import { View } from 'react-native';
import { go, reset } from '../../nav';
import { HOME, useMe, useRole } from '../../state/session';
import { say } from '../../data/core';
import { t } from '../../i18n';
import { C } from '../../theme';
import { Btn, ErrorBox, Icon, Loading, Tap, Txt } from '../../ui';
import { problemOf } from '../../data/core';
import { Wiz } from './parts';

const KIND = { job_seeker: 'Job seeker', business: 'Business', referral_partner: 'Partner' } as const;
const ICON = { job_seeker: 'user', business: 'shop', referral_partner: 'gift' } as const;

/** S07c: one number with several profiles. */
export default function S07cPickProfile() {
  const { me, error, retry } = useMe();
  const { open } = useRole();
  const profiles = me?.profiles ?? [];
  return (
    <Wiz
      few
      head={{ name: 'Welcome back', title: 'Which one now?', sub: t('You have {n} profiles on this number', { n: profiles.length }), shape: 't2', back: 'S04-Mobile' }}
      foot={<Btn kind="ghost" icon="plus" label="Add another" onPress={() => go('S08-WhoAreYou')} testID="s07c-add" />}
    >
      {!me && error ? <ErrorBox words={say(problemOf(error))} onRetry={retry} /> : null}
      {!me && !error ? <Loading rows={2} /> : null}
      {profiles.map((profile) => (
        <Tap
          key={profile.id}
          testID={`profile-${profile.kind}`}
          onPress={() => {
            open(profile.id);
            reset(HOME[profile.kind]);
          }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 13, padding: 13, borderRadius: 18, borderWidth: 1.5, borderColor: C.edge }}
        >
          <View style={{ width: 52, height: 52, borderRadius: 16, backgroundColor: C.sky, alignItems: 'center', justifyContent: 'center' }}>
            <Icon n={ICON[profile.kind]} size={27} color={C.royal} />
          </View>
          <View style={{ flex: 1 }}>
            <Txt v="h3">{KIND[profile.kind]}</Txt>
            <Txt raw>{profile.displayName}</Txt>
            {profile.code ? <Txt v="small">{t('ID {code}', { code: profile.code })}</Txt> : null}
          </View>
          <Icon n="chev" size={20} color={C.arrow} />
        </Tap>
      ))}
      <Txt v="small" center>
        You can switch any time in your profile.
      </Txt>
    </Wiz>
  );
}
