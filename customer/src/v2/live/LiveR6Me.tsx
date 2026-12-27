import { useState } from 'react';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { useAuth } from '@/auth/AuthProvider';
import { routes } from '@/navigation/routes';
import { useUnreadCount } from '@/push/unread';
import { asTyped, t2 } from '../i18n';
import { useNav } from '../nav';
import { Avatar, Btn, C, Card, Header, Li, List, Pill, Row, Screen, Sec, Tabs, Tile, TileIcon, Txt } from '../ui';
import { ErrorBody, LoadingBody, OtherProfiles, maskedMobile, useMyProfile } from './accountParts';
import { OFFICE_HOURS, usePartnerDetails } from './designPartner';
import { LanguageRow } from './LanguageRow';
import { partnerChecks } from './partnerParts';

/**
 * The partner's Me page, drawn as the design's R6Me: who is signed in, the saved details (GET /me/profiles/:id/details)
 * with the way to change them, the four checks before being paid (GET …/home), the other pages, Delete my account and
 * Log out. When the details or the checks cannot be read, that list is left out and everything else still works.
 * A date of birth is not asked of a partner, so none is shown.
 */

const DETAILS = { for: 'referral_partner' } as const;

export default function LiveR6Me() {
  const router = useRouter();
  const nav = useNav();
  const api = useCustomerApi();
  const { signOut } = useAuth();
  const mine = useMyProfile('referral_partner');
  const profileId = mine.profile?.id ?? '';
  const details = usePartnerDetails(profileId);
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: profileId !== '' });
  // The real number of messages not read yet (GET /me/inbox).
  const unread = useUnreadCount();
  const [leaving, setLeaving] = useState(false);

  const partner = home.data?.kind === 'referral_partner' ? home.data : null;
  const checks = partner ? partnerChecks(partner) : [];
  const ready = checks.every((check) => check.state === 'done');
  const mobile = maskedMobile(mine.account);

  const logOut = async () => {
    if (leaving) return;
    setLeaving(true);
    await signOut();
    router.replace(routes.start);
  };
  const edit = () => nav.go('J2fSalaryNudge', DETAILS);

  const profile = mine.profile;
  const name = details?.name ?? profile?.displayName ?? '';
  const rows = [
    { key: 'name', label: 'Name', value: name ? asTyped(name) : null, fixed: !!details?.locked.name },
    { key: 'role', label: 'You are a', value: details?.role ?? null, fixed: false },
    { key: 'area', label: 'Area', value: details?.area ?? null, fixed: !!details?.locked.locality },
  ].filter((row) => row.value !== null);

  return (
    <Screen testID="r6-me" header={<Header title="Me" />} tabs={<Tabs kind="ref" active="me" plain />}>
      {mine.error ? <ErrorBody error={mine.error} onRetry={mine.retry} /> : null}
      {!mine.error && !profile ? <LoadingBody /> : null}
      {!mine.error && profile ? (
        <>
          <Card variant="lift" gap={6} style={{ alignItems: 'center' }}>
            <Avatar w={80} h={80} radius={40} ring={C.white} />
            <Txt v="big" center testID="r6-me-name">
              {asTyped(name)}
            </Txt>
            <Txt v="small" muted center testID="r6-me-code">
              {profile.code ? t2('Referral partner · code {code}', { code: profile.code }) : 'Referral partner'}
            </Txt>
            {mobile ? (
              <Txt v="small" muted center testID="r6-me-mobile">
                {t2('Mobile {number}', { number: mobile })}
              </Txt>
            ) : null}
            {partner ? (
              <Row wrap style={{ justifyContent: 'center' }}>
                <Pill tone={partner.paused || !ready ? 'amber' : 'green'}>{partner.paused ? 'Paused' : ready ? 'Your four checks are done' : 'Finish your checks to be paid'}</Pill>
              </Row>
            ) : null}
          </Card>

          <Sec title="My details" />
          <List>
            {rows.map((row) => (
              <Li key={row.key} right={row.fixed ? undefined : <Txt v="link">Change</Txt>} onPress={edit} testID={`r6-detail-${row.key}`}>
                <Txt v="tiny" muted>{row.label}</Txt>
                <Txt v="small" w={700}>{row.value}</Txt>
              </Li>
            ))}
            <Li title="Edit my details" sub="Your name, what you do and your area" chevron last onPress={edit} testID="r6-me-details" />
          </List>

          {checks.length > 0 ? (
            <>
              <Sec title="Get paid" />
              <List>
                {checks.map((check, i) => {
                  const isDone = check.state === 'done';
                  return (
                    <Li
                      key={check.key}
                      left={
                        isDone ? (
                          <TileIcon pic="done" size={38} />
                        ) : (
                          <Tile small tone="orange">
                            {String(i + 1)}
                          </Tile>
                        )
                      }
                      title={check.title}
                      sub={isDone ? undefined : check.why}
                      right={<Pill tone={isDone ? 'green' : 'grey'}>{isDone ? 'Done' : 'To do'}</Pill>}
                      last={i === checks.length - 1}
                      onPress={() => nav.go('R5Ready')}
                      testID={`r6-check-${check.key}`}
                    />
                  );
                })}
              </List>
            </>
          ) : null}

          <Sec title="More pages" />
          <List>
            <Li left={<TileIcon pic="refer" size={38} />} title="Refer someone" sub="Share your code or QR" chevron onPress={() => nav.go('R3Refer')} testID="r6-refer" />
            <Li left={<TileIcon pic="payouts" size={38} />} title="Payouts" sub="Money Laboura sent you" chevron onPress={() => nav.go('R4Payouts')} testID="r6-me-payouts" />
            <Li left={<TileIcon pic="alerts" size={38} />} title="Alerts" chevron right={unread > 0 ? <Pill tone="red">{t2('{n} new', { n: unread })}</Pill> : undefined} onPress={() => nav.go('X1Alerts')} testID="r6-me-alerts" />
            <Li left={<TileIcon pic="talk" size={38} />} title="Help and talk to Laboura" sub={OFFICE_HOURS} chevron onPress={() => nav.go('X2Help')} testID="r6-me-help" />
            <LanguageRow testID="r6-me-language" />
            <Li left={<TileIcon pic="privacy" size={38} />} title="Privacy and my data" chevron last onPress={() => nav.go('X4Privacy')} testID="r6-me-privacy" />
          </List>
          <OtherProfiles current={profile} />

          <Txt v="link" center color={C.redText} onPress={() => nav.go('X3Delete')} style={{ paddingVertical: 12 }} testID="r6-me-delete">
            Delete my account
          </Txt>
          <Btn label={leaving ? 'Logging out…' : 'Log out'} variant={leaving ? 'dis' : 'line'} onPress={leaving ? undefined : () => void logOut()} testID="r6-me-logout" />
        </>
      ) : null}
    </Screen>
  );
}
