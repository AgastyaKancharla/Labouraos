import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import type { ProfileKind } from '@/api/types';
import { box } from '../../css';
import { useFlags } from '../../data/useFlags';
import { useFormOptions } from '../../data/useRegister';
import { back, go, type ScreenName } from '../../nav';
import { useRole } from '../../state/session';
import { C, G } from '../../theme';
import { Avatar, Card, ErrorBox, Icon, IconBtn, Loading, Row, Skyline, Tap, Tile, Txt, useRoom, type IconName, type Tone } from '../../ui';

/** What the account, help and partner pages share. */

/** The side that is open. Signed out: everything null or empty. */
export function useWho() {
  const { active, role, side, all } = useRole();
  return { active, role, side, all, profileId: active?.id ?? '', name: active?.displayName ?? '', code: active?.code ?? null };
}

export const ROLE_WORDS: Readonly<Record<ProfileKind, string>> = { job_seeker: 'Job seeker', business: 'Business', referral_partner: 'Referral partner' };
export const EDIT_OF: Readonly<Record<ProfileKind, ScreenName>> = { job_seeker: 'J46-EditProfile', business: 'B35-Details', referral_partner: 'R02-AboutYou' };

/** "Message us": the chat, or Contact Us on a server without a chat. `about`: a small word the chat page knows. */
export function useMessageUs(): (about?: string) => void {
  const { flags, ready } = useFlags();
  return (about) => go(ready && !flags.chat ? 'H03-Contact' : 'H04-Chat', about ? { about } : undefined);
}

/** What a partner earns, in paise; null until the server says. */
export const useRewardPaise = (): number | null => useFormOptions().data?.referral?.rewardPaise ?? null;

interface Loadable {
  loading: boolean;
  error: Parameters<typeof ErrorBox>[0]['error'] | null;
  retry: () => void;
}
/** Loading and error of one or more things; the page itself when all are there. */
export function Loaded({ of, rows = 3, children }: { of: readonly Loadable[]; rows?: number; children: ReactNode }) {
  const failed = of.find((x) => x.error);
  if (failed) return <ErrorBox error={failed.error!} onRetry={failed.retry} />;
  if (of.some((x) => x.loading)) return <Loading rows={rows} />;
  return <>{children}</>;
}

/** The small grey heading above a group. */
export const Cap = ({ children }: { children: string }) => (
  <Txt v="small" style={{ fontWeight: '700', marginBottom: -6, marginLeft: 4 }}>
    {children}
  </Txt>
);

/** A square tile of a 2 × 2 menu. */
export function MenuTile({ icon, tone, title, sub, raw, to, onPress, testID }: { icon: IconName; tone?: Tone | 'navy'; title: string; sub: string; raw?: boolean; to?: ScreenName; onPress?: () => void; testID?: string }) {
  return (
    <Card to={to} onPress={onPress} gap={10} label={title} style={{ padding: 14, borderRadius: 20, flexGrow: 1 }} testID={testID}>
      <Row between>
        <Tile n={icon} tone={tone} />
        <Icon n="chev" size={18} color={C.arrow} />
      </Row>
      <View>
        <Txt style={{ fontSize: 15.5, fontWeight: '800', letterSpacing: -0.2, lineHeight: 1.3 }}>{title}</Txt>
        <Txt v="small" raw={raw}>
          {sub}
        </Txt>
      </View>
    </Card>
  );
}

export interface Stat {
  value: string;
  label: string;
  to: ScreenName;
}
/** The white strip of numbers over a blue head. */
export function Stats({ stats }: { stats: readonly Stat[] }) {
  return (
    <Card kind="up" row gap={0} style={{ paddingVertical: 14, paddingHorizontal: 4, alignItems: 'stretch' }}>
      {stats.map((stat, i) => (
        <Tap key={stat.label} to={stat.to} style={{ flex: 1, alignItems: 'center', paddingHorizontal: 2, borderLeftWidth: i ? 1 : 0, borderLeftColor: C.line }}>
          <Txt raw exact style={{ fontSize: 23, fontWeight: '800', color: C.deep, lineHeight: 1.25 }}>
            {stat.value}
          </Txt>
          <Txt v="small" center>
            {stat.label}
          </Txt>
        </Tap>
      ))}
    </Card>
  );
}

interface ProfileHeadProps {
  name: string;
  line: string;
  photo?: string | null;
  verified?: boolean;
  back: ScreenName;
  edit: ScreenName;
  onPhoto?: () => void;
  children?: ReactNode;
}
/** The tall blue head of a profile: face, name, one line and tags. */
export function ProfileHead({ name, line, photo, verified, back: home, edit, onPhoto, children }: ProfileHeadProps) {
  const room = useRoom();
  const face = (
    <View style={{ width: 98, height: 98, borderRadius: 49, backgroundColor: 'rgba(255,255,255,.2)', alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ backgroundColor: C.white, borderRadius: 43 }}>
        <Avatar name={name} uri={photo} size={86} verified={verified} />
      </View>
      {onPhoto ? (
        <View style={{ position: 'absolute', right: 0, bottom: 2, width: 32, height: 32, borderRadius: 16, backgroundColor: C.royal, borderWidth: 3, borderColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
          <Icon n="camera" size={15} color={C.white} />
        </View>
      ) : null}
    </View>
  );
  return (
    <View style={[box('.hero'), { height: 'auto', paddingTop: room.top, paddingBottom: 56, backgroundImage: G.blue }]}>
      <Skyline opacity={0.24} />
      <View style={box('.hero-row')}>
        <IconBtn n="back" size={24} color={C.white} label="Back" onPress={() => back(home)} testID="back" />
        <Txt center accessibilityRole="header" style={{ flex: 1, fontSize: 20, fontWeight: '800', color: C.white }}>
          My Profile
        </Txt>
        <IconBtn n="edit" color={C.white} label="Edit profile" to={edit} testID="edit-profile" />
      </View>
      <View style={{ alignItems: 'center', gap: 3, paddingHorizontal: 20 }}>
        {onPhoto ? (
          <Tap onPress={onPhoto} label="Change photo" testID="change-photo">
            {face}
          </Tap>
        ) : (
          face
        )}
        <Txt raw center lines={2} style={{ fontSize: 24, fontWeight: '800', color: C.white, marginTop: 6 }}>
          {name}
        </Txt>
        <Txt raw center style={{ fontSize: 14.5, color: C.onBlue }}>
          {line}
        </Txt>
        <Row gap={6} wrap style={{ marginTop: 5, justifyContent: 'center' }}>
          {children}
        </Row>
      </View>
    </View>
  );
}

/** A pale tag on a blue head. */
export const BlueTag = ({ text }: { text: string }) => (
  <View style={{ paddingHorizontal: 10, paddingVertical: 3, borderRadius: 13, backgroundColor: 'rgba(255,255,255,.18)' }}>
    <Txt raw style={{ color: C.white, fontSize: 13, fontWeight: '700' }}>
      {text}
    </Txt>
  </View>
);

/** A white round picture and words on a blue block: the "it is done" head of a partner. */
export function DoneHead({ icon, tone = C.royal, title, sub, subRaw, children }: { icon: IconName; tone?: string; title: string; sub: string; subRaw?: boolean; children?: ReactNode }) {
  const room = useRoom();
  return (
    <View style={{ alignItems: 'center', gap: 10, paddingTop: room.top + 24, paddingBottom: 84, paddingHorizontal: 20, borderBottomLeftRadius: 28, borderBottomRightRadius: 28, backgroundImage: G.blue }}>
      {([[34, 70, '#7FB0FF'], [52, 190, '#FFD36B'], [318, 152, '#FFFFFF'], [292, 52, '#7FB0FF'], [340, 96, '#FFD36B']] as const).map(([left, top, color], i) => (
        <View key={i} aria-hidden style={{ position: 'absolute', left: `${left / 3.9}%`, top, width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />
      ))}
      <View style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
        <Icon n={icon} size={40} color={tone} />
      </View>
      <Txt v="h1" center accessibilityRole="header" style={{ color: C.white }}>
        {title}
      </Txt>
      <Txt center raw={subRaw} style={{ color: C.onBlue, fontSize: 16 }}>
        {sub}
      </Txt>
      {children}
    </View>
  );
}

export const cardSet: StyleProp<ViewStyle> = { paddingHorizontal: 16 };
