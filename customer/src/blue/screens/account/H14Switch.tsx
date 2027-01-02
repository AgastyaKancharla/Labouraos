import { View } from 'react-native';
import type { ProfileKind, ProfileSummary } from '@/api/types';
import { HOME, useMe, useRole } from '../../state/session';
import { t } from '../../i18n';
import { reset } from '../../nav';
import { C } from '../../theme';
import { Avatar, Btn, Card, Foot, Hero, Icon, Lift, Screen, Tag, Tile, Txt, type IconName } from '../../ui';
import { ROLE_WORDS, useWho } from './parts';

const LOOK: Record<ProfileKind, { icon: IconName; sub: string }> = {
  job_seeker: { icon: 'user', sub: 'Find a job' },
  business: { icon: 'shop', sub: 'Find staff for your business' },
  referral_partner: { icon: 'gift', sub: 'Earn when a person joins a job' },
};

/** H14: every profile of this number; a tap opens that side. */
export default function H14Switch() {
  const { me } = useMe();
  const { active, all, name, role } = useWho();
  const { open } = useRole();
  const pick = (profile: ProfileSummary) => {
    open(profile.id);
    reset(HOME[profile.kind]);
  };
  return (
    <Screen
      foot={
        <Foot>
          <Btn label="Add another" icon="plus" kind="ghost" to="S08-WhoAreYou" testID="h14-add" />
        </Foot>
      }
    >
      <Hero title="Switch profile" back="J49-Settings" />
      <Lift gap={14}>
        <Card kind="up" center gap={6}>
          <Avatar name={name || '?'} size={84} />
          <Txt v="h2" center>
            {all.length === 1 ? 'One number, one profile' : t('One number, {n} profiles', { n: all.length })}
          </Txt>
          {me?.phoneLast4 ? <Txt v="sub" raw center>{`+91 ••••••${me.phoneLast4}`}</Txt> : null}
        </Card>
        {all.map((profile) => {
          const now = profile.id === active?.id && profile.kind === role;
          return (
            <Card key={profile.id} row gap={14} onPress={() => pick(profile)} label={ROLE_WORDS[profile.kind]} style={[{ paddingVertical: 18 }, now ? { borderWidth: 2, borderColor: C.royal, backgroundColor: C.sky } : null]} testID={`h14-${profile.kind}`}>
              <Tile n={LOOK[profile.kind].icon} size={56} style={now ? { backgroundColor: C.white } : null} />
              <View style={{ flex: 1 }}>
                <Txt v="h3">{ROLE_WORDS[profile.kind]}</Txt>
                <Txt v="small" raw>
                  {all.filter((p) => p.kind === profile.kind).length > 1 ? profile.displayName : t(LOOK[profile.kind].sub)}
                </Txt>
              </View>
              {now ? (
                <Tag tone="good" icon="check">
                  Now
                </Tag>
              ) : (
                <Icon n="chev" size={20} color={C.arrow} />
              )}
            </Card>
          );
        })}
      </Lift>
    </Screen>
  );
}
