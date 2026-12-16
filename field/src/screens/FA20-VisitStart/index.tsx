import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useI18n } from '@/i18n';
import { LinearGradient } from 'expo-linear-gradient';
import { Banner, Button, Card, Icon, IconTile, PlaceLine, Screen, StatusChip, Text } from '@/components';
import { useEndpoints } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { isApiError } from '@/api/errors';
import { useOfflineQueue } from '@/device/offline-queue';
import { useLocation } from '@/device/location/useLocation';
import type { CapturedPhoto } from '@/device/camera';
import { formatDayIst, formatStampIst } from '@/lib/format';
import { newId } from '@/lib/uuid';
import { routes } from '@/navigation/routes';
import { colors, heroGradient, radius } from '@/theme';
import { AppHeader } from '../_shared/AppHeader';
import { CameraSheet } from '../_visits/CameraSheet';
import { StepHeader } from '../_visits/StepHeader';
import { formatDistance } from '../_visits/format';
import { photoRequest } from '../_visits/photo';
import { saveDraft } from '../_visits/visitDraft';
import { visitPaths, type ShopPoint } from '@/api/endpoints';
import { statusKey } from '../_visits/labels';
import { PhotoPreview } from '../_visits/PhotoPreview';

/** How many shops around the agent are listed before "and N more on the Map". */
const NEARBY_SHOWN = 8;

/**
 * FA20 — Visit a shop, step 1 (outside, before going in). GPS is read, the
 * agent takes a live photo of the shop with its name board (camera only,
 * stamped with time and place; a photo used before is refused by the
 * server), and the visit timer starts. Shops already in Laboura within the
 * duplicate radius are offered: picking one records this as a revisit.
 * The photo goes through the offline queue (Idempotency-Key).
 */
export default function VisitStartScreen() {
  const { t } = useI18n();
  const params = useLocalSearchParams<{ businessId?: string; revisitOf?: string; name?: string; lastNote?: string; lastAt?: string }>();
  const { fieldWork } = useEndpoints();
  const queue = useOfflineQueue();
  const client = useQueryClient();
  const location = useLocation();
  const { read } = location;
  const [cameraOpen, setCameraOpen] = useState(false);
  // 22 Nov (rev 207): the board photo is shown back (Retake / Continue) before the visit starts.
  const [taken, setTaken] = useState<CapturedPhoto | null>(null);
  const [sameShop, setSameShop] = useState<ShopPoint | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openedAt] = useState(() => Date.now());

  useEffect(() => {
    void read();
  }, [read]);

  const fix = location.fix;
  const nearby = useQuery({
    queryKey: fix ? [...queryKeys.fieldMap(fix.latitude, fix.longitude), 'nearby'] : ['field-work', 'map', 'none'],
    queryFn: () => fieldWork.map(fix!.latitude, fix!.longitude, 150),
    enabled: Boolean(fix) && !params.businessId && !params.revisitOf,
  });
  // 16 Dec 2026 (owner): every shop already in Laboura around the agent, nearest first, not just the closest one,
  // in plain words, so an agent new to the area sees at once what is already registered here.
  const around = [...(nearby.data?.shops ?? [])].sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0));
  const shown = around.slice(0, NEARBY_SHOWN);

  async function onPhoto(photo: CapturedPhoto) {
    setError(null);
    setBusy(true);
    const id = newId();
    const businessId = params.businessId ?? sameShop?.businessId ?? undefined;
    const revisitOf = params.revisitOf ?? (sameShop && !sameShop.businessId ? sameShop.visitId ?? undefined : undefined);
    const fields: Record<string, string> = { id };
    if (businessId) fields.businessId = businessId;
    if (revisitOf) fields.revisitOfVisitId = revisitOf;
    const name = params.name ?? sameShop?.name ?? '';
    try {
      await queue.submit(`${t('fa20.queueLabel')}${name ? ` · ${name}` : ''}`, photoRequest(visitPaths.start, photo, fields, 'shop.jpg'));
      saveDraft({
        id,
        startedAt: photo.stamp.takenAt,
        latitude: photo.stamp.latitude ?? fix?.latitude ?? 0,
        longitude: photo.stamp.longitude ?? fix?.longitude ?? 0,
        accuracy: photo.stamp.accuracy,
        shopName: name,
        businessId: businessId ?? null,
        businessName: businessId ? name : null,
        spokeTo: '',
        contactPhone: '',
        endedAt: null,
        proofDistance: null,
        proofAt: null,
      });
      void client.invalidateQueries({ queryKey: ['field-work'] });
      setTaken(null);
      router.replace({ pathname: routes.visitTalk, params: { id } });
    } catch (e) {
      setError(isApiError(e) ? e.message : t('common.error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.flex} testID="screen-FA20">
      <AppHeader title={t('fa20.title')} />
      <Screen>
        <StepHeader step={1} revisit={Boolean(params.businessId ?? sameShop?.businessId)} />
        {/* 22 Nov: a revisit starts at step 1 (fresh photo and GPS) with the last visit's note on top. */}
        {params.lastAt ? (
          <Banner
            tone="info"
            message={params.lastNote ? t('revisit.last', { date: formatDayIst(params.lastAt), note: params.lastNote }) : t('revisit.lastNoNote', { date: formatDayIst(params.lastAt) })}
            testID="fa20-last-visit"
          />
        ) : null}
        <Card title={t('fa20.photoTitle')} icon="camera" accent="royal">
          <View style={styles.gps} testID="fa20-gps">
            <IconTile icon="location" accent={fix ? 'green' : 'navy'} size={30} />
            <View style={styles.flex1}>
              {fix ? (
                <>
                  <Text variant="small">{t('fa20.gpsFound')}</Text>
                  {/* 22 Nov (rev 207): the area in words, never raw latitude and longitude. */}
                  <PlaceLine latitude={fix.latitude} longitude={fix.longitude} variant="bodyStrong" testID="fa20-place" />
                </>
              ) : (
                <Text variant="small">{location.errorKey ? t(location.errorKey) : t('fa20.gpsFinding')}</Text>
              )}
            </View>
            {fix ? <StatusChip tone={fix.level === 'good' ? 'green' : 'amber'} label={t('device.location.accuracy', { meters: Math.round(fix.accuracy) })} /> : null}
          </View>
          {location.errorKey ? <Button label={t('common.retry')} variant="secondary" onPress={() => void read()} /> : null}
          {taken ? (
            <PhotoPreview photo={taken} busy={busy} onRetake={() => setCameraOpen(true)} onContinue={() => void onPhoto(taken)} testID="fa20-preview" />
          ) : (
          <LinearGradient colors={heroGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.photoBox}>
            <IconTile icon="camera" accent="cyan" size={60} />
            <Text variant="h2" align="center" color={colors.white}>
              {t('fa20.pointAt')}
            </Text>
            <Text variant="small" align="center" color={colors.navSoft}>
              {t('fa20.cameraOnly')}
            </Text>
            {fix ? (
              <Text variant="tiny" align="center" color={colors.navSoft}>
                {formatStampIst(openedAt)}
              </Text>
            ) : null}
          </LinearGradient>
          )}
          {params.name ? <Text variant="small">{t('fa20.visiting', { name: params.name })}</Text> : null}
        </Card>

        {shown.length > 0 ? (
          <Card testID="fa20-nearby">
            <Text variant="bodyStrong">
              {t('fa20.nearbyCount', {
                registered: around.filter((x) => x.kind === 'business').length,
                visited: around.filter((x) => x.kind !== 'business').length,
                radius: nearby.data?.radiusMeters ?? 150,
              })}
            </Text>
            <Text variant="small">{t('fa20.nearbyHint')}</Text>
            {shown.map((shop) => {
              const picked = sameShop?.id === shop.id;
              return (
                <View key={shop.id} style={styles.nearbyRow} testID={`fa20-nearby-${shop.id}`}>
                  <Text variant="body">{shop.name}</Text>
                  <Text variant="small">
                    {t('fa20.nearbyLine', {
                      distance: formatDistance(shop.distanceMeters),
                      status: t(statusKey(shop.status)),
                      whose: t(shop.kind === 'business' ? (shop.isMine ? 'fa20.whoseMine' : 'fa20.whoseOther') : shop.isMine ? 'fa20.whoseMineVisit' : 'fa20.whoseOtherVisit'),
                    })}
                  </Text>
                  {/* Another agent's shop is view-only: the visit cannot be recorded as its revisit (server: NOT_YOUR_VISIT / NOT_YOUR_BUSINESS). */}
                  {shop.canAct === false ? (
                    <Text variant="small" testID={`fa20-not-yours-${shop.id}`}>{t(shop.kind === 'business' ? 'fa20.notYours' : 'fa20.notYoursVisit')}</Text>
                  ) : (
                    <Button
                      label={picked ? t('fa20.isThatShop') : t('fa20.markThatShop')}
                      variant={picked ? 'success' : 'secondary'}
                      onPress={() => setSameShop(picked ? null : shop)}
                      testID={`fa20-same-shop-${shop.id}`}
                    />
                  )}
                </View>
              );
            })}
            {around.length > shown.length ? (
              <Text variant="small" testID="fa20-nearby-more">{t('fa20.nearbyMore', { count: around.length - shown.length })}</Text>
            ) : null}
          </Card>
        ) : null}
        {error ? <Banner tone="error" message={error} testID="fa20-error" /> : null}
        {taken ? null : (
          <Button
            label={t('fa20.takePhoto')}
            icon={<Icon name="camera" color={colors.white} />}
            loading={busy}
            onPress={() => setCameraOpen(true)}
            testID="fa20-take-photo"
          />
        )}
      </Screen>
      <CameraSheet open={cameraOpen} facing="back" label={params.name} onCapture={(p) => setTaken(p)} onClose={() => setCameraOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  nearbyRow: { gap: 4, paddingTop: 10, marginTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  flex: { flex: 1, backgroundColor: colors.bg },
  flex1: { flex: 1 },
  gps: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10, padding: 10, borderRadius: radius.md, backgroundColor: colors.green100 },
  photoBox: {
    alignItems: 'center',
    gap: 6,
    padding: 18,
    paddingVertical: 40,
    borderRadius: radius.card,
    overflow: 'hidden',
  },
});
