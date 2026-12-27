import { useState } from 'react';
import { Linking } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { ProfileKind } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { PRIVACY_URL } from '@/screens/Privacy';
import { callUrl, openUrl, useSupport } from '@/screens/shared/useSupport';
import { openSecureSheet } from '@/sheet/openSheet';
import { t2 } from '../i18n';
import { formatDayIst } from '../i18n/format';
import { useNav } from '../nav';
import { Btn, Card, Col, Header, Li, List, Note, Screen, Sec, Txt, ic } from '../ui';
import { CompanyCard } from './accountParts';
import { MyPermissions } from './MyPermissions';

/**
 * Privacy, in the connected build: opens without signing in, and again from Me or Account. It says only what this
 * app really does and sends the person to Laboura's public privacy policy (the same address the old app opens).
 * Signed in, it also gives the copies of what the person agreed to (GET /me/profiles/:id/signed-copies).
 * Drawn as the design's X4Privacy: read in full, in short, your choices, who we are. Only the privacy policy has a public
 * page the app knows; the terms show as the exact copies the person agreed to.
 */
const IN_THIS_APP: readonly { title: string; text: string }[] = [
  { title: 'What this app takes', text: 'Your mobile number, and the answers you type when you sign up: your name, date of birth, gender, work, area, salary and languages, or your business details. Also a random ID for this app on your phone, and your notification address.' },
  { title: 'For your checks', text: 'With your permission: a selfie and your government ID. A business may be asked for a photo of the shop and its place on the map. The camera and your location are used only when you tap for them.' },
  { title: 'What it is used for', text: 'To register you with Laboura, to check that it is really you, to show your profile to the right businesses or people, and to call or message you about jobs or staff.' },
  { title: 'Who gets it', text: 'The businesses or people you are matched with, and the companies that run our servers, calls, WhatsApp, notifications and bank. We never sell it.' },
  { title: 'Payments', text: 'If you pay Laboura, you pay by UPI from your own UPI app. This app never asks for your UPI PIN, card number or bank password.' },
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
            sub={copy.signedAt ? t2('You agreed on {day}', { day: formatDayIst(copy.signedAt) }) : undefined}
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

const DETAILS_FOR: Record<ProfileKind, Record<string, string> | undefined> = { job_seeker: undefined, business: { for: 'business' }, referral_partner: { for: 'referral_partner' } };

export default function LiveX4Privacy() {
  const nav = useNav();
  const phone = useSupport().phone;
  const { status, activeProfile } = useAuth();
  const signedIn = status === 'signed_in';
  const profile = signedIn ? activeProfile : null;
  const api = useCustomerApi();
  const deletion = useQuery({ queryKey: ['deletion-info'], queryFn: () => api.deletionInfo(), enabled: profile !== null });
  // Only a server that can delete at once says so; with the request-only one the old line stays true.
  const atOnce = deletion.data?.canDeleteNow !== undefined;
  return (
    <Screen header={<Header back title="Privacy and terms" sub={signedIn ? undefined : 'You can read this before you sign up'} />} testID="x4-privacy-live">
      {signedIn ? null : <Note tone="info">This page opens without logging in, and shows in the language you chose.</Note>}

      <Card>
        <Txt v="h2">Read in full</Txt>
        <List flat>
          <Li title="Privacy policy" sub="On Laboura's website. It opens in your browser." chevron last onPress={() => void Linking.openURL(PRIVACY_URL)} testID="x4-privacy-open" />
        </List>
      </Card>

      {profile ? <SignedDocuments profileId={profile.id} /> : null}
      {profile?.kind === 'job_seeker' ? <MyPermissions profileId={profile.id} /> : null}

      <Card variant="soft">
        <Txt v="h2">In short</Txt>
        <Col gap={8}>
          {IN_THIS_APP.map((row) => (
            <Col key={row.title} gap={4}>
              <Txt v="small" w={700}>{row.title}</Txt>
              <Txt v="tiny" muted>{row.text}</Txt>
            </Col>
          ))}
        </Col>
      </Card>

      <Card>
        <Txt v="h2">Your choices</Txt>
        {profile ? (
          <List flat>
            <Li title="Choose your alerts" sub="Offers and news are optional" chevron onPress={() => nav.go('X1Alerts')} testID="x4-alerts" />
            <Li title="Correct my details" sub="Change what is wrong or old" chevron onPress={() => nav.go('J2fSalaryNudge', DETAILS_FOR[profile.kind])} testID="x4-details" />
            <Li title="Ask for a copy of my data" sub="Ask from Help. We send it within 30 days" chevron onPress={() => nav.go('X2Help')} testID="x4-copy" />
            <Li title="Delete my account" sub={atOnce ? 'Deleted at once when nothing is waiting' : 'Our team finishes it within 30 days'} chevron last onPress={() => nav.go('X3Delete')} testID="x4-delete" />
          </List>
        ) : (
          <Txt v="small" muted>You can ask us to delete your account from the Me or Account page, or by calling Laboura.</Txt>
        )}
      </Card>

      <CompanyCard testID="x4-company" title="Who we are" />
      <Txt v="tiny" muted>Area names: © OpenStreetMap contributors (openstreetmap.org/copyright).</Txt>
      {signedIn ? (
        <Btn label="Talk to Laboura" variant="line" onPress={() => nav.go('X2Help')} testID="x4-help" />
      ) : phone ? (
        <Btn label={t2('Call Laboura · {phone}', { phone })} variant="line" d={ic.phone} onPress={() => openUrl(callUrl(phone))} testID="x4-call" />
      ) : null}
    </Screen>
  );
}
