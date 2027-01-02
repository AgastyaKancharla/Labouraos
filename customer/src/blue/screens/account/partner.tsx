import { useState } from 'react';
import { Linking, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import QRCode from 'react-native-qrcode-svg';
import { shared } from '../../data/core';
import { t } from '../../i18n';
import { money } from '../../i18n/format';
import { C } from '../../theme';
import { Avatar, Btn, Card, Logo, Row, Txt, toast } from '../../ui';

/** What the partner pages share: the link with its code and QR, and the name of the number just sent. */

export interface Share {
  code: string | null;
  link: string | null;
  text: string | null;
}

/** R13 says who we will call. In memory only: a name never goes into an address. */
export const lastLead = shared<{ name: string; at: string | null }>({ name: '', at: null });

const shareText = (share: Share): string => share.text || t('Looking for a job? Join Laboura with my link: {link}', { link: share.link ?? '' });

export const shareOnWhatsApp = (share: Share): void => {
  void Linking.openURL(`https://wa.me/?text=${encodeURIComponent(shareText(share))}`).catch(() => undefined);
};

export function Qr({ link, size }: { link: string; size: number }) {
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={t('QR code of your link')} style={{ padding: 12, borderRadius: 18, backgroundColor: C.white }}>
      <QRCode value={link} size={size} color={C.navy} backgroundColor={C.white} />
    </View>
  );
}

const Code = ({ code }: { code: string }) => (
  <View style={{ alignItems: 'center' }}>
    <Txt v="small">Your code</Txt>
    <Txt raw exact style={{ fontSize: 24, fontWeight: '800', color: C.deep, letterSpacing: 2 }}>
      {code}
    </Txt>
  </View>
);

/** R03: the partner's card. */
export function PartnerCard({ name, share }: { name: string; share: Share }) {
  return (
    <Card kind="up" center gap={12} style={{ padding: 20 }}>
      <Row style={{ alignSelf: 'stretch' }}>
        <Avatar name={name || '?'} size={52} />
        <View style={{ flex: 1 }}>
          <Txt v="h3" raw>
            {name}
          </Txt>
          <Txt v="small">Laboura partner</Txt>
        </View>
        <Logo width={40} />
      </Row>
      {share.link ? <Qr link={share.link} size={150} /> : <Txt v="sub">Your link is not ready yet.</Txt>}
      {share.code ? <Code code={share.code} /> : null}
    </Card>
  );
}

/** R11: scan, code and the link to copy. */
export function ScanCard({ share }: { share: Share }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await Clipboard.setStringAsync(share.link ?? '');
    setCopied(true);
    toast('Link copied');
  };
  return (
    <>
      <Card kind="tint" center gap={12} style={{ padding: 20 }}>
        <Txt v="h3">Ask them to scan this</Txt>
        {share.link ? <Qr link={share.link} size={170} /> : <Txt v="sub">Your link is not ready yet.</Txt>}
        {share.code ? <Code code={share.code} /> : null}
      </Card>
      {share.link ? (
        <Card row gap={8}>
          <Txt raw lines={2} style={{ flex: 1, fontWeight: '700', fontSize: 14 }}>
            {share.link.replace(/^https?:\/\//, '')}
          </Txt>
          <Btn sm kind="ghost" label={copied ? 'Copied' : 'Copy link'} onPress={() => void copy()} testID="r11-copy" />
        </Card>
      ) : null}
    </>
  );
}

export const Initial = ({ name }: { name: string }) => <Avatar name={name || '?'} size={44} />;
export const amountOf = (paise: number | null): string => (paise === null ? '–' : money(paise));
