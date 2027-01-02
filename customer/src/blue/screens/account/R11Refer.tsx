import { useMe } from '../../data/useMe';
import { useReferral } from '../../data/useReferral';
import { Body, Btn, Foot, Li, Note, Screen, Top } from '../../ui';
import { Loaded } from './parts';
import { ScanCard, shareOnWhatsApp } from './partner';

/** R11: the link, the QR and the code; or send us their number. */
export default function R11Refer() {
  const me = useMe('referral_partner');
  const ref = useReferral(me.profileId);
  const share = ref.share;
  const numbers = ref.leads.available && ref.leads.data?.open === true && !ref.paused;
  return (
    <Screen
      top={<Top title="Refer someone" back="R10-Home" />}
      foot={
        share?.link ? (
          <Foot>
            <Btn label="Share on WhatsApp" icon="share" onPress={() => shareOnWhatsApp(share)} testID="r11-share" />
          </Foot>
        ) : null
      }
    >
      <Body gap={14}>
        <Loaded of={[me, ref.home]}>
          {ref.paused ? <Note tone="warn">Your partner account is paused. New people are not taken now. Money you already earned is still paid.</Note> : share ? <ScanCard share={share} /> : null}
          {ref.canSendNumber ? <Li icon="phone" title="Send their number" sub="Our team will call them" to="R12-SendNumber" last testID="r11-send" /> : null}
          {numbers && ref.checksLeft ? <Li icon="phone" title="Send their number" sub="First finish your short checks" to="R16-PayoutAccount" last testID="r11-checks" /> : null}
        </Loaded>
      </Body>
    </Screen>
  );
}
