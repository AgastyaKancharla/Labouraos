import { useState } from 'react';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { ProfileDetails, TradeYears } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { useI18n } from '@/i18n';
import { routes } from '@/navigation/routes';
import { useUnreadCount } from '@/push/unread';
import { asTyped, t2, t2Join } from '../i18n';
import { useNav } from '../nav';
import { Btn, Card, DL, Header, Li, List, Note, Pill, Screen, Tabs, Txt } from '../ui';
import { OtherProfiles } from './accountParts';
import { maskedPhone, plainError, useMyJobSeeker } from './jobSeekerForm';
import { LanguageRow } from './LanguageRow';

/**
 * "Me", connected (the remade J8Me on Laboura's real server): who is signed in, their saved details to
 * read, the way to change them (Edit my details) and to their payments, the remade Alerts, Help and Delete my
 * account screens, Privacy, and Log out. Nothing is changed on this page itself, so it has no switches or steppers.
 */

/** A saved detail as text, or null when the server sent none. */
const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);

/** "Cook · 5 years, Kitchen helper · new" from the saved work rows. */
export function workLine(details: ProfileDetails | undefined): string | null {
  const trades = details?.values.trades;
  if (!Array.isArray(trades)) return null;
  const parts = (trades as (string | TradeYears)[])
    .filter((row): row is TradeYears => typeof row === 'object' && row !== null && typeof row.trade === 'string')
    .map((row) => {
      const name = row.trade === 'other' ? (row.otherName ?? '').trim() || t2('Other work') : t2(row.trade);
      return `${name} · ${t2(row.years === 0 ? 'new' : row.years === 1 ? '1 year' : '{n} years', { n: row.years ?? '' })}`;
    });
  return parts.length > 0 ? parts.join(', ') : null;
}

export default function LiveJ8Me() {
  const router = useRouter();
  const nav = useNav();
  const { t } = useI18n();
  const api = useCustomerApi();
  const { signOut } = useAuth();
  const me = useMyJobSeeker();
  // The real number of messages not read yet (GET /me/inbox).
  const unread = useUnreadCount();
  const profileId = me.profile?.id ?? '';
  const details = useQuery({ queryKey: ['details', profileId], queryFn: () => api.profileDetails(profileId), enabled: profileId !== '' });
  const [leaving, setLeaving] = useState(false);

  const profile = me.profile;
  const values = details.data?.values;
  const name = text(values?.name) ?? profile?.displayName ?? '';
  const phone = maskedPhone(me.account);
  const code = profile?.code ?? details.data?.code ?? null;
  const area = [text(values?.locality), text(values?.pincode)].filter(Boolean).join(' · ');
  const work = workLine(details.data);
  const spoken = values?.spokenLanguages;
  const languages = Array.isArray(spoken) ? t2Join((spoken as unknown[]).filter((x): x is string => typeof x === 'string')) : '';

  const logOut = async (): Promise<void> => {
    if (leaving) return;
    setLeaving(true);
    // The real sign-out: the server session ends and this phone forgets the account and any unsent form.
    await signOut();
    router.replace(routes.start);
  };

  return (
    <Screen testID="j8-me" header={<Header title="Me" />} tabs={<Tabs kind="js" active="me" plain />}>
      {me.loading ? <Txt v="note" testID="j8-loading">Loading…</Txt> : null}

      {me.error !== null ? (
        <>
          <Note tone="bad">{plainError(t, me.error)}</Note>
          <Btn label="Try again" variant="line" onPress={me.retry} testID="j8-retry" />
        </>
      ) : null}

      {profile ? (
        <>
          <Card variant="lift" gap={0} testID="j8-who">
            <Txt v="title" testID="j8-name" style={{ marginBottom: 6 }}>{asTyped(name)}</Txt>
            {phone ? <DL k="Mobile number" v={phone} last={!code} /> : null}
            {code ? <DL k="Laboura ID" v={code} last /> : null}
          </Card>

          {details.isLoading ? <Txt v="note">Loading your details…</Txt> : null}
          {details.isError ? (
            <>
              <Note tone="bad">{plainError(t, details.error)}</Note>
              <Btn label="Try again" variant="line" size="sm" onPress={() => void details.refetch()} testID="j8-details-retry" />
            </>
          ) : null}
          {work || area || languages ? (
            <Card gap={0} testID="j8-details">
              <Txt v="lbl" style={{ marginBottom: 4 }}>Your details</Txt>
              {work ? <DL k="Work" v={work} /> : null}
              {area ? <DL k="Area" v={area} /> : null}
              {languages ? <DL k="Languages" v={languages} /> : null}
            </Card>
          ) : null}

          <List>
            <Li title="Edit my details" sub="Work, area, salary, languages" chevron onPress={() => nav.go('J2fSalaryNudge')} testID="j8-edit" />
            <Li title="My photo and ID check" sub="What is done and what is left" chevron onPress={() => nav.go('J9Verify')} testID="j8-checks" />
            <Li title="My payments" sub="What you paid, and your receipts" chevron onPress={() => nav.go('Q1Payment')} testID="j8-payments" />
            <Li title="Alerts" sub="Messages from Laboura" chevron right={unread > 0 ? <Pill tone="red">{t2('{n} new', { n: unread })}</Pill> : undefined} onPress={() => nav.go('X1Alerts')} testID="j8-alerts" />
            <LanguageRow testID="j8-language" />
            <Li title="Help" sub="Talk to Laboura" chevron onPress={() => nav.go('X2Help')} testID="j8-help" />
            <Li title="Privacy" sub="How Laboura uses your details" chevron onPress={() => nav.go('X4Privacy')} testID="j8-privacy" />
            <Li title="Delete my account" chevron last onPress={() => nav.go('X3Delete')} testID="j8-delete" />
          </List>

          <OtherProfiles current={profile} />
          <Btn label={leaving ? 'Logging out…' : 'Log out'} variant="lineDanger" disabled={leaving} onPress={() => void logOut()} testID="j8-logout" />
        </>
      ) : null}
    </Screen>
  );
}
