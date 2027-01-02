import { View } from 'react-native';
import { useMe } from '../../data/useMe';
import { useReferral } from '../../data/useReferral';
import { t } from '../../i18n';
import { reset } from '../../nav';
import { Btn, Foot, Note, Screen, TextBtn } from '../../ui';
import { DoneHead, Loaded } from './parts';
import { PartnerCard, shareOnWhatsApp } from './partner';
import { C } from '../../theme';

/** R03: the link and code of a new partner, from the server. */
export default function R03Ready() {
  const me = useMe('referral_partner');
  const ref = useReferral(me.profileId);
  const share = ref.share;
  return (
    <Screen
      foot={
        <Foot plain>
          {share?.link ? <Btn label="Share on WhatsApp" icon="share" onPress={() => shareOnWhatsApp(share)} testID="r03-share" /> : null}
          <TextBtn label="Go to Home" onPress={() => reset('R10-Home')} testID="r03-home" />
        </Foot>
      }
    >
      <DoneHead icon="check" tone={C.good} title="Your link is ready" sub="Share it and start earning" />
      <View style={{ marginTop: -66, paddingHorizontal: 20, paddingBottom: 16, gap: 12 }}>
        <Loaded of={[me, ref.home]}>
          {share ? <PartnerCard name={ref.home.data?.name ?? ''} share={share} /> : null}
          {ref.checksLeft ? (
            <>
              <Note tone="warn">{t('Finish {n} short checks to get your money.', { n: ref.checksLeft })}</Note>
              <Btn label="Do the checks" kind="soft" to="R16-PayoutAccount" testID="r03-checks" />
            </>
          ) : null}
        </Loaded>
      </View>
    </Screen>
  );
}
