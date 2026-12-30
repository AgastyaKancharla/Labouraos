import { useState } from 'react';
import { useBusinessCheckRequired } from '../../api/serverFeatures';
import { StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useI18n, type MessageKey } from '@/i18n';
import { Banner, Button, Card, ErrorState, IconTile, ListRow, LoadingState, Screen, StatusChip, Text, SendLinkButtons, type SendChannel } from '@/components';
import { useEndpoints } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { errorCode, inShortText, type AgreementStatus, type BusinessJourney, type BusinessPage } from '@/api/endpoints';
import { isApiError } from '@/api/errors';
import { useOfflineQueue } from '@/device/offline-queue';
import { formatTimeIst , shownNumber } from '@/lib/format';
import { routes } from '@/navigation/routes';
import { finishLater, useSellingRoutes } from '@/navigation/useFlow';
import { colors } from '@/theme';
import { AppHeader } from '../_shared/AppHeader';
import { FinishLaterButton } from '../_visits/FinishLater';
import { NoVisitOpenState } from '../_visits/NoVisitOpenState';
import { StepHeader } from '../_visits/StepHeader';
import { Script } from '../_selling';
import { VacancyStep, vacancyLine } from '../_business/VacancyStep';
import { OwnerPhotosCard } from './OwnerPhotosCard';

/** How often the screen asks where the owner is on his link. */
export const OWNER_LINK_POLL_MS = 10_000;

const HIDDEN_KEYS: Record<string, MessageKey> = {
  suspended: 'biz.hidden.suspended',
  paused: 'biz.hidden.paused',
  agreement_not_signed: 'ol.hiddenUntilSigned',
  visit_outside_area: 'biz.hidden.visit_outside_area',
  not_verified: 'biz.hidden.not_verified',
};

/**
 * FA07d: the owner's link, step 5 of 5 (owner decision, 16 Dec 2026). It replaces the agreement,
 * vacancies and candidates steps. The owner does his agreement, ID and proofs, vacancies and the first-hire
 * payment on ONE link on his own phone; this screen shows a checklist that ticks itself (asked every 10
 * seconds), one Resend link, the agreement's "In short" only when tapped, and the in-person options behind
 * "Owner is here with you?". Candidates are shown here once they may be (same rule as before).
 * Data: GET /businesses/:id/journey (the server's plan), GET /field-work/businesses/:id/agreement,
 * GET /field-work/businesses/:id/page, POST /field-work/businesses/:id/agreement-link.
 */
export default function OwnerLinkScreen() {
  const { t } = useI18n();
  const params = useLocalSearchParams<{ businessId?: string; visitId?: string; linkFailed?: string; accountAgent?: string }>();
  const { redesign } = useEndpoints();
  const businessId = params.businessId ?? '';
  const poll = {
    enabled: Boolean(businessId),
    // Keep asking while the owner works on his phone, even if this tab or app is in the background.
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: true,
  };
  const journey = useQuery({
    queryKey: queryKeys.journey(businessId),
    queryFn: () => redesign.journey(businessId),
    ...poll,
    refetchInterval: (query) => (query.state.data?.done ? false : OWNER_LINK_POLL_MS),
  });
  const agreement = useQuery({
    queryKey: queryKeys.agreement(businessId),
    queryFn: () => redesign.agreement(businessId),
    ...poll,
    refetchInterval: () => (journey.data?.done ? false : OWNER_LINK_POLL_MS),
  });
  const page = useQuery({
    queryKey: queryKeys.businessPage(businessId),
    queryFn: () => redesign.businessPage(businessId),
    ...poll,
    refetchInterval: () => (journey.data?.done ? false : OWNER_LINK_POLL_MS),
  });
  const refetchAll = () => void Promise.all([journey.refetch(), agreement.refetch(), page.refetch()]);
  return (
    <View style={styles.flex} testID="screen-FA07d">
      <AppHeader title={t('ol.title')} subtitle={page.data?.name} />
      <Screen onRefresh={refetchAll} refreshing={agreement.isRefetching}>
        <StepHeader step={5} />
        {params.accountAgent === 'new' ? <Banner tone="ok" message={t('fa06b.accountAgent')} testID="ol-account-agent" /> : null}
        {!businessId ? (
          <NoVisitOpenState />
        ) : agreement.isPending || page.isPending ? (
          <LoadingState />
        ) : agreement.isError ? (
          <ErrorState error={agreement.error} onRetry={() => void agreement.refetch()} />
        ) : page.isError ? (
          <ErrorState error={page.error} onRetry={() => void page.refetch()} />
        ) : (
          <OwnerLink agreement={agreement.data} page={page.data} journey={journey.data ?? null} businessId={businessId} linkFailed={params.linkFailed === '1'} />
        )}
      </Screen>
    </View>
  );
}

function OwnerLink({ agreement: a, page: b, journey, businessId, linkFailed }: { agreement: AgreementStatus; page: BusinessPage; journey: BusinessJourney | null; businessId: string; linkFailed: boolean }) {
  const { t } = useI18n();
  const checkRequired = useBusinessCheckRequired();
  const { redesign, legal } = useEndpoints();
  const sr = useSellingRoutes();
  const queue = useOfflineQueue();
  const client = useQueryClient();
  const [showShort, setShowShort] = useState(false);
  const [showHere, setShowHere] = useState(false);
  const signed = a.state === 'signed' || journey?.steps.find((s) => s.key === 'sign')?.done === true;
  const done = journey?.done === true;

  const resend = useMutation({
    mutationFn: (channel: SendChannel) => queue.live(() => redesign.resendAgreement(businessId, channel)),
    onSettled: () => void client.invalidateQueries({ queryKey: ['field-work'] }),
  });
  const inShort = useQuery({
    queryKey: ['legal-document', 'business_agreement', 'en'],
    queryFn: () => legal.document('business_agreement'),
    staleTime: 3_600_000,
    enabled: showShort,
  });
  const resendError = resend.error ? resendErrorText(resend.error, t) : null;

  // The steps come from the server's plan; before it answers, only the signature is known.
  const stepDone = (key: BusinessJourney['steps'][number]['key']) => journey?.steps.find((s) => s.key === key);
  const proofs = stepDone('proofs');
  const vacanciesStep = stepDone('vacancies');
  const payStep = stepDone('pay');
  const hire = useQuery({ queryKey: ['first-hire', businessId], queryFn: () => redesign.firstHire(businessId), enabled: Boolean(payStep) });
  const fee = hire.data ? rupees(hire.data.firstHireFeePaise) : '₹499';

  const linkText =
    a.state === 'link_expired'
      ? t('ol.linkExpired', { last4: shownNumber(a.sentToPhone, a.sentToLast4) || '—' })
      : a.linkSentAt
        ? t('ol.linkSent', { last4: shownNumber(a.sentToPhone, a.sentToLast4) || '—', time: formatTimeIst(a.linkSentAt) })
        : t('ol.notSent');
  const linkOk = Boolean(a.linkSentAt) && a.state !== 'link_expired';

  const open = b.vacancies.filter((v) => v.status === 'open');
  const drafts = b.vacancies.filter((v) => v.status === 'draft');
  const waiting = b.vacancies.filter((v) => v.status !== 'open' && v.status !== 'draft');
  const canShow = b.status.canShowCandidates;
  const cooling = !a.canResend && Boolean(a.resendAvailableAt);

  return (
    <>
      {/* 25 Nov (B1): the owner's photos first; he cannot sign before both exist. */}
      {a.ownerPhotos?.needed && (!signed || !a.ownerPhotos.selfie || !a.ownerPhotos.shop) ? <OwnerPhotosCard businessId={businessId} photos={a.ownerPhotos} /> : null}

      <Text variant="muted">{t('ol.intro')}</Text>
      <Card title={t('ol.checklist')} icon="check" accent="orange" testID="ol-checklist">
        <Row done={linkOk} title={linkText} chip={linkOk ? undefined : a.state === 'link_expired' ? 'expired' : 'not_sent'} testID="ol-link" />
        <Row done={Boolean(a.linkOpenedAt) || signed} title={a.linkOpenedAt ? t('ol.opened', { time: formatTimeIst(a.linkOpenedAt) }) : t('ol.openedNot')} testID="ol-opened" />
        <Row
          done={signed}
          title={signed && a.signedByName ? t('ol.signedBy', { name: a.signedByName }) : t('ol.signed')}
          last={!proofs && !vacanciesStep && !payStep}
          testID="ol-signed"
        />
        {proofs ? <Row done={proofs.done} title={t('ol.proofs')} last={!vacanciesStep && !payStep} testID="ol-proofs" /> : null}
        {vacanciesStep ? <Row done={vacanciesStep.done} title={t('ol.vacancies')} last={!payStep} testID="ol-vacancies" /> : null}
        {payStep ? <Row done={payStep.done} title={t('ol.paid', { fee })} last testID="ol-paid" /> : null}
      </Card>
      {done ? <Banner tone="ok" message={t('ol.allDone')} testID="ol-all-done" /> : null}
      {linkFailed && !done && !resend.isSuccess ? <Banner tone="error" message={t('fa07b.firstLinkFailed')} testID="ol-first-failed" /> : null}

      {!done ? (
        <>
          <SendLinkButtons
            label={resend.isSuccess ? t('ol.resent', { last4: shownNumber(resend.data.sentToPhone, resend.data.sentToLast4) }) : a.linkSentAt ? t('ol.resend') : t('ol.send')}
            disabled={cooling || resend.isPending}
            run={(channel) => resend.mutateAsync(channel)}
            onError={() => undefined}
            testID="ol-resend"
          />
          {cooling && a.resendAvailableAt && !resend.isSuccess ? <Text variant="muted" testID="ol-resend-at">{t('ol.resendAt', { time: formatTimeIst(a.resendAvailableAt) })}</Text> : null}
          {resendError ? <Banner tone="error" message={resendError} testID="ol-resend-error" /> : null}
        </>
      ) : null}

      {/* Vacancies the agent has still to check and send: the owner's link can only ask about what was sent. */}
      {drafts.length > 0 && b.canAct ? (
        <Card title={t('ol.sendDrafts')} icon="briefcase" accent="navy" testID="ol-drafts">
          <Text variant="muted">{t('ol.sendDraftsBody')}</Text>
          {drafts.map((v, i) => (
            <VacancyStep key={v.id} vacancy={v} businessId={businessId} sr={sr} canAct={b.canAct} last={i === drafts.length - 1} />
          ))}
        </Card>
      ) : null}

      <Button label={showShort ? t('ol.hideShort') : t('ol.readShort')} variant="secondary" onPress={() => setShowShort((v) => !v)} testID="ol-read-short" />
      {showShort ? (
        <Card testID="ol-summary">
          {inShort.data ? (
            <Script testID="ol-in-short">{inShortText(inShort.data)}</Script>
          ) : inShort.isError ? (
            <ErrorState compact error={inShort.error} onRetry={() => void inShort.refetch()} />
          ) : (
            <LoadingState compact />
          )}
        </Card>
      ) : null}

      {b.canAct && !done ? (
        <>
          <Button label={showHere ? t('ol.hereHide') : t('ol.hereTitle')} variant="secondary" onPress={() => setShowHere((v) => !v)} testID="ol-here-toggle" />
          {showHere ? (
            <Card testID="ol-here">
              <Text variant="muted">{t('ol.hereBody')}</Text>
              {waiting.length > 0 ? (
                <>
                  <Text variant="bodyStrong">{t('ol.hereVacancies')}</Text>
                  {waiting.map((v, i) => (
                    <VacancyStep key={v.id} vacancy={v} businessId={businessId} sr={sr} canAct={b.canAct} last={i === waiting.length - 1} />
                  ))}
                </>
              ) : null}
              {payStep && !payStep.done ? <FeeQr businessId={businessId} fee={fee} /> : null}
            </Card>
          ) : null}
        </>
      ) : null}

      {signed && !canShow ? (
        <Banner tone="info" message={t(!checkRequired && b.status.candidatesHiddenReason === 'not_verified' ? 'biz.hidden.not_shown' : HIDDEN_KEYS[b.status.candidatesHiddenReason ?? 'agreement_not_signed'] ?? 'biz.hidden.not_verified')} testID="ol-hidden" />
      ) : null}
      {canShow && open.length === 0 && signed ? <Banner tone="info" message={t('ol.noOpenVacancy')} testID="ol-no-open" /> : null}
      {canShow
        ? open.map((v) => (
            <Button key={v.id} label={t('ol.showCandidates', { vacancy: vacancyLine(v, t) })} onPress={() => router.push(sr.matches(businessId, v.id))} testID={`ol-show-${v.id}`} />
          ))
        : null}
      {done ? (
        <Button label={t('ol.done')} variant="secondary" onPress={() => finishLater(routes.visits)} testID="ol-done" />
      ) : (
        <>
          <FinishLaterButton />
          <Text variant="muted">{t('ol.finishLaterHint')}</Text>
        </>
      )}
    </>
  );
}

function Row({ done, title, chip, last, testID }: { done: boolean; title: string; chip?: 'expired' | 'not_sent'; last?: boolean; testID: string }) {
  const { t } = useI18n();
  return (
    <ListRow
      title={title}
      leading={<IconTile icon="check" accent={done ? 'green' : chip ? 'red' : 'gold'} size={34} />}
      trailing={<StatusChip tone={done ? 'green' : chip ? 'tomato' : 'amber'} label={done ? t('ol.chipDone') : t('ol.chipWaiting')} />}
      last={last}
      testID={testID}
    />
  );
}

/** The ₹499 QR for an owner standing in the shop: the same request the business page makes. */
function FeeQr({ businessId, fee }: { businessId: string; fee: string }) {
  const { t } = useI18n();
  const { redesign } = useEndpoints();
  const queue = useOfflineQueue();
  const qr = useMutation({ mutationFn: () => queue.live(() => redesign.requestFirstHirePayment(businessId)) });
  const svg = qr.data?.qrSvg ?? null;
  return (
    <View style={styles.qr}>
      <Button label={t('ol.hereQr', { fee })} variant="secondary" loading={qr.isPending} onPress={() => qr.mutate()} testID="ol-qr-button" />
      {qr.error ? <Banner tone="error" message={isApiError(qr.error) ? qr.error.message : t('common.error')} /> : null}
      {svg ? (
        <View style={styles.qr} testID="ol-qr">
          <Text variant="small" color={colors.soft}>{t('ol.hereQrHint')}</Text>
          <SvgXml xml={svg} width={200} height={200} />
        </View>
      ) : null}
    </View>
  );
}

const rupees = (paise: number) => `₹${Math.round(paise / 100).toLocaleString('en-IN')}`;

function resendErrorText(error: unknown, t: (key: MessageKey, params?: Record<string, string | number>) => string): string {
  const code = errorCode(error);
  const body = (error as { body?: { retryAt?: string; details?: { retryAt?: string } } }).body;
  const retryAt = body?.details?.retryAt ?? body?.retryAt;
  switch (code) {
    case 'AGREEMENT_RESEND_TOO_SOON':
    case 'AGREEMENT_RESEND_LIMIT':
      return retryAt ? t('fa07b.err.tooSoon', { time: formatTimeIst(retryAt) }) : t('fa07b.err.tooSoonNoTime');
    case 'AGREEMENT_SMS_FAILED':
      return t('fa07b.err.smsFailed');
    case 'AGREEMENT_ALREADY_SIGNED':
      return t('fa07b.err.alreadySigned');
    case 'NOT_YOUR_BUSINESS':
      return t('biz.err.notYours');
    default:
      return isApiError(error) ? error.message : t('common.error');
  }
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  qr: { alignItems: 'center', gap: 8, paddingVertical: 4 },
});
