import { useState } from 'react';
import { Linking } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { useAuth } from '@/auth/AuthProvider';
import { formatDayIst } from '@/lib/format';
import { PRIVACY_URL } from '@/screens/Privacy';
import { openSecureSheet } from '@/sheet/openSheet';
import { isPayOn } from '../connected';
import { useNav } from '../nav';
import { Btn, Card, Col, Header, Li, List, Note, Screen, Sec, Txt } from '../ui';
import { CompanyCard } from './accountParts';

/**
 * Privacy, in the connected build: opens without signing in, and again from Me or Account. It says only what this
 * app really does and sends the person to Laboura's public privacy policy (the same address the old app opens).
 * Signed in, it also gives the copies of what the person agreed to (GET /me/profiles/:id/signed-copies).
 */
const inThisApp = (payOn: boolean): readonly { title: string; text: string }[] => [
  { title: 'What this app takes', text: 'Your mobile number, and the answers you type when you sign up: your name, date of birth, gender, work, area, salary and languages, or your business details.' },
  { title: 'For your checks', text: 'With your permission: a selfie and your government ID. A business may be asked for a photo of the shop and its place on the map. The camera and your location are used only when you tap for them.' },
  { title: 'What it is used for', text: 'To register you with Laboura, to check that it is really you, and to let our team call you about jobs or staff.' },
  { title: 'Payments', text: payOn ? 'You pay Laboura from your own UPI app. This app never asks for your UPI PIN or a card number.' : 'No payment is taken in this app.' },
  { title: 'Your choices', text: 'You can ask us to delete your account from the Me or Account page, or by calling Laboura.' },
];

/** The terms or agreement the person said yes to, each opening the exact text from the server's own fresh link. */
function SignedDocuments({ profileId }: { profileId: string }) {
  const api = useCustomerApi();
  const copies = useQuery({ queryKey: ['signed-copies', profileId], queryFn: () => api.signedCopies(profileId), staleTime: 60_000 });
  const [failed, setFailed] = useState(false);
  const list = (copies.data ?? []).filter((copy) => copy.copyUrl);
  if (list.length === 0) return null;
  const open = (url: string) => {
    setFailed(false);
    void openSecureSheet(url).catch(() => setFailed(true));
  };
  return (
    <>
      <Sec title="What you agreed to" />
      <List>
        {list.map((copy, i) => (
          <Li
            key={copy.kind}
            title={copy.title}
            sub={copy.signedAt ? `You agreed on ${formatDayIst(copy.signedAt)}` : undefined}
            chevron
            last={i === list.length - 1}
            onPress={() => open(copy.copyUrl!)}
            testID={`x4-signed-${copy.kind}`}
          />
        ))}
      </List>
      {failed ? <Note tone="bad">Could not open this page. Please try again.</Note> : null}
    </>
  );
}

export default function LiveX4Privacy() {
  const nav = useNav();
  const { status, activeProfile } = useAuth();
  const profileId = status === 'signed_in' ? (activeProfile?.id ?? null) : null;
  return (
    <Screen header={<Header back title="Privacy" sub={status === 'signed_in' ? undefined : 'You can read this before you sign up'} />} testID="x4-privacy-live">
      <Card variant="soft">
        <Txt v="h2">In this app</Txt>
        <Col gap={8}>
          {inThisApp(isPayOn()).map((row) => (
            <Col key={row.title} gap={4}>
              <Txt v="small" w={700}>{row.title}</Txt>
              <Txt v="tiny" muted>{row.text}</Txt>
            </Col>
          ))}
        </Col>
      </Card>
      {profileId ? <SignedDocuments profileId={profileId} /> : null}
      <Note tone="info">{"The full privacy policy is on Laboura's website. It opens in your browser."}</Note>
      <Btn label="Read the privacy policy" onPress={() => void Linking.openURL(PRIVACY_URL)} testID="x4-privacy-open" />
      <CompanyCard testID="x4-company" />
      {profileId ? (
        <Txt v="link" onPress={() => nav.go('X3Delete')} testID="x4-delete">
          Delete my account
        </Txt>
      ) : null}
    </Screen>
  );
}
