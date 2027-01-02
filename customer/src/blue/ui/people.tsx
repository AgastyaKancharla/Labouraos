import { Image, View } from 'react-native';
import { initials } from '@/lib/format';
import { all, box } from '../css';
import { images, type DotShape } from '../images';
import { C } from '../theme';
import { workLook } from '../work';
import { Dots, Icon, type IconName } from './marks';
import { Gold, NotYetVerified } from './cards';
import { Tap, type Press } from './Tap';
import { Txt } from './Txt';
import { t } from '../i18n';

interface AvatarProps {
  /** For the first letters when there is no photo. */
  name: string;
  uri?: string | null;
  /**
   * A business that has not paid: `uri` must be the blurred picture the server made (the app never gets the clear one) and a
   * lock lies over it. Without a picture: an empty face with the lock.
   */
  hidden?: boolean;
  /** 52 in lists, 92 on a profile. */
  size?: number;
  /** The seal of a verified person (the server says so). */
  verified?: boolean;
  /** A person who applied is a rounded square in some lists. */
  square?: boolean;
}

/** A face: photo, first letters, or a blurred photo with a lock. */
export function Avatar({ name, uri, hidden = false, size = 52, verified = false, square = false }: AvatarProps) {
  const radius = square ? size * 0.22 : size / 2;
  const seal = Math.max(21, Math.min(34, size * 0.42));
  const lock = Math.max(22, size * 0.5);
  return (
    <View style={{ width: size, height: size, flexShrink: 0 }} accessible accessibilityRole="image" accessibilityLabel={hidden ? t('Photo hidden until you pay') : name}>
      <View style={{ width: size, height: size, borderRadius: radius, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: C.sky2 }}>
        {uri || hidden ? (
          <Image source={uri ? { uri } : images.pics['card-me']} style={{ width: '100%', height: '100%' }} resizeMode="cover" accessibilityIgnoresInvertColors />
        ) : (
          <Txt raw exact style={{ fontSize: size * 0.35, lineHeight: 1.3, fontWeight: '800', color: C.deep }}>
            {initials(name)}
          </Txt>
        )}
        {hidden ? (
          <View style={{ position: 'absolute', width: lock, height: lock, borderRadius: lock / 2, backgroundColor: 'rgba(3,12,38,.62)', alignItems: 'center', justifyContent: 'center' }}>
            <Icon n="lock" size={lock * 0.55} color={C.white} />
          </View>
        ) : null}
      </View>
      {verified ? <Image source={images.pics['card-seal']} style={{ position: 'absolute', right: -4, bottom: -3, width: seal, height: seal }} /> : null}
    </View>
  );
}

interface IdCardProps extends Press {
  name: string;
  /** "Delivery", or the kind of business. */
  work: string;
  workIcon?: IconName;
  /** "1 year", or "1 to 5 staff". */
  chip?: string | null;
  area?: string | null;
  /** JS-01234. Null: not given yet. */
  code: string | null;
  verified: boolean;
  /** Their own photo; without it the dot-art picture of the work. */
  photoUri?: string | null;
  shape?: DotShape;
  label?: string;
}

/** The Laboura card of a person or a business, as on Home and Profile. */
export function IdCard({ name, work, workIcon = 'bag', chip, area, code, verified, photoUri, shape, label = 'Open my profile', ...press }: IdCardProps) {
  const inside = (
    <View style={box('.in16')}>
      {photoUri ? (
        <Image source={{ uri: photoUri }} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, width: '62%', height: '100%' }} resizeMode="cover" accessibilityIgnoresInvertColors />
      ) : null}
      {photoUri ? <View style={{ position: 'absolute', top: 0, bottom: 0, right: 0, width: '62%', backgroundImage: 'linear-gradient(90deg, #08246E 0%, rgba(8,36,110,0) 46%)' }} /> : null}
      <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundImage: 'linear-gradient(180deg, rgba(4,13,48,.55) 0%, rgba(4,13,48,0) 32%, rgba(4,13,48,.62) 56%, rgba(4,13,48,.96) 100%)' }} />
      {photoUri ? null : <Dots shape={shape ?? workLook(work).shape} size={150} style={{ position: 'absolute', right: 2, top: 24 }} />}
      {photoUri ? null : <View style={{ position: 'absolute', right: 0, bottom: 20, width: 170, height: 66, backgroundImage: 'linear-gradient(180deg, rgba(5,16,56,0), rgba(5,16,56,.88))' }} />}
      <View style={box('.up16')}>
        <Txt lines={1} style={{ fontSize: 13, lineHeight: 1.2, fontWeight: '800', color: C.white, flexShrink: 0 }}>
          <Txt style={{ fontSize: 15.4 }}>Laboura</Txt> ID
        </Txt>
        {verified ? <Gold /> : <NotYetVerified />}
      </View>
      <View style={box('.low16')}>
        <Txt raw lines={2} style={[all('.low16 b'), { color: C.white }, photoUri ? null : { maxWidth: 218 }]}>
          {name}
        </Txt>
        <View style={box('.ln20')}>
          <View style={[box('.lf20'), { flex: 1 }]}>
            <View style={[box('.wk20'), { alignItems: 'center' }]}>
              <Icon n={workIcon} size={19} color="#9CC2FF" />
              <Txt lines={1} style={{ fontSize: 18, fontWeight: '800', lineHeight: 1.2, letterSpacing: -0.2, color: C.white }}>
                {work}
              </Txt>
              {chip ? (
                <View style={{ marginLeft: 2, paddingHorizontal: 10, borderRadius: 12, backgroundColor: C.white }}>
                  <Txt style={{ fontSize: 14, fontWeight: '800', lineHeight: 24, color: C.deep }}>{chip}</Txt>
                </View>
              ) : null}
            </View>
            {area ? (
              <View style={box('.ar20')}>
                <Icon n="pin" size={16} color="#9CC2FF" />
                <Txt lines={1} style={{ fontSize: 15.5, fontWeight: '700', color: C.onBlue }}>
                  {area}
                </Txt>
              </View>
            ) : null}
          </View>
          {code ? (
            <View style={box('.id20')}>
              <Txt style={{ fontSize: 11.5, fontWeight: '700', lineHeight: 1.25, color: '#BFD3FA' }}>ID number</Txt>
              <Txt raw lines={1} style={{ fontSize: 17, fontWeight: '800', lineHeight: 1.2, letterSpacing: 0.2, color: C.white }}>
                {code}
              </Txt>
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
  const frame = { borderRadius: 26, boxShadow: '0px 24px 36px -18px rgba(0,3,20,.95)' } as const;
  return press.to || press.onPress ? (
    <Tap {...press} label={label} style={frame}>
      {inside}
    </Tap>
  ) : (
    <View style={frame}>{inside}</View>
  );
}
