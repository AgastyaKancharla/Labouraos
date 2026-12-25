import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import QRCode from 'react-native-qrcode-svg';
import { router } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { errorText } from '@/api/errorText';
import { queryKeys } from '@/api/queryClient';
import type { LeadKind, ReferralLead } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Banner, Button, Card, EmptyState, ListRow, LoadingState, Screen, StatusChip, Text, TextField } from '@/components';
import { Checkbox, MobileField, SelectField } from '@/components/form';
import { useI18n } from '@/i18n';
import { formatDayIst } from '@/lib/format';
import { colors, radius, type Tone } from '@/theme';
import { ChipRow, FilterChip, kitStyles } from '../bp/kit';
import { PartnerPausedCard } from '../partner/PartnerHome';
import { shareOnWhatsApp } from '../partner/share';

const STAGE_TONE: Record<ReferralLead['stage'], Tone> = { with_team: 'amber', registered: 'green', closed: 'neutral' };

/**
 * Redesign (7 Dec 2026), partner "Share & send a lead": his own link (WhatsApp, QR, copy) and, when
 * the server switches leads on (`config.referralLeads`, contract 7.3b), the send-a-lead form — name
 * and mobile, the required "This person agreed to get a call from Laboura" tick, who they are and
 * the area optional — and the leads he sent (first name and stage only). Off: only the sharing part.
 */
export default function ReferralLeadScreen() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const client = useQueryClient();
  const { activeProfile } = useAuth();
  const profileId = activeProfile?.kind === 'referral_partner' ? activeProfile.id : null;
  const config = useQuery({ queryKey: queryKeys.config, queryFn: () => api.config(), staleTime: 10 * 60_000 });
  const leadsOn = config.data?.referralLeads === true;
  const leads = useQuery({ queryKey: queryKeys.referralLeads(profileId ?? ''), queryFn: () => api.referralLeads(profileId!), enabled: Boolean(profileId) && leadsOn });
  const options = useQuery({ queryKey: queryKeys.formOptions, queryFn: () => api.formOptions(), staleTime: 60 * 60_000, enabled: leadsOn });
  // The server takes leads only from a partner who finished registering (terms, selfie, ID, UPI).
  const home = useQuery({ queryKey: queryKeys.home(profileId ?? ''), queryFn: () => api.home(profileId!), enabled: Boolean(profileId) });
  const partner = home.data?.kind === 'referral_partner' ? home.data : null;
  const unfinished = partner ? Object.values(partner.steps).some((s) => s !== 'done') : false;
  const [kind, setKind] = useState<LeadKind | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [area, setArea] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [copied, setCopied] = useState(false);

  const submit = async () => {
    if (!profileId) return;
    if (name.trim().length < 2 || phone.length !== 10 || !agreed) {
      setProblem(t('form.fixMarked'));
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      await api.sendReferralLead(profileId, { name: name.trim(), phone, personAgreed: true, ...(kind ? { kind } : {}), ...(area ? { area } : {}) });
      setSent(true);
      setKind(null);
      setName('');
      setPhone('');
      setArea('');
      setAgreed(false);
      await client.invalidateQueries({ queryKey: queryKeys.referralLeads(profileId) });
    } catch (e) {
      setProblem(errorText(t, e));
    } finally {
      setBusy(false);
    }
  };

  const link = partner?.shareLink ?? null;
  const shareText = partner?.shareText || (link ? t('refHome.shareText', { link }) : '');
  const header = <AppHeader title={t('bp.lead.title')} onBack={() => router.back()} showAccountActions />;

  let body;
  if (!profileId) body = <EmptyState message={t('leads.partnerOnly')} />;
  else if (home.isLoading) body = <LoadingState />;
  else {
    const data = leads.data;
    body = (
      <View style={kitStyles.gap}>
        {partner?.paused ? <PartnerPausedCard reason={partner.pausedReason} /> : null}
        {link && !partner?.paused ? (
          <Card testID="ref-share">
            <View style={kitStyles.gap}>
              <Text variant="muted">{t('bp.lead.yourLink')}</Text>
              <Text variant="bodyStrong" selectable testID="ref-share-link">
                {link.replace(/^https?:\/\//, '')}
              </Text>
              <View style={styles.pair}>
                <Button label={t('bp.lead.whatsapp')} variant="success" style={kitStyles.flex} onPress={() => void shareOnWhatsApp(shareText)} testID="ref-share-whatsapp" />
                <Button label={showQr ? t('bp.lead.hideQr') : t('bp.lead.showQr')} variant="secondary" style={kitStyles.flex} onPress={() => setShowQr((v) => !v)} testID="ref-share-qr-toggle" />
              </View>
              {showQr ? (
                <View style={styles.qr} testID="ref-share-qr" accessible accessibilityLabel={t('bp.lead.qrLabel')}>
                  <QRCode value={link} size={180} color={colors.navy} backgroundColor={colors.white} />
                </View>
              ) : null}
              <Button
                label={copied ? t('refHome.copied') : t('refHome.copy')}
                variant="secondary"
                onPress={async () => {
                  await Clipboard.setStringAsync(link);
                  setCopied(true);
                }}
                testID="ref-share-copy"
              />
            </View>
          </Card>
        ) : null}
        {!link && !partner?.paused ? <Banner tone="info" message={t('leads.finishFirst')} testID="ref-share-none" /> : null}

        {leadsOn && !partner?.paused ? (
          <>
            {sent ? <Banner tone="ok" title={t('leads.sentTitle')} message={t('leads.sent')} testID="leads-sent" /> : null}
            {leads.isLoading || options.isLoading ? <LoadingState /> : null}
            {data && !data.open ? <Banner tone="info" message={t('leads.notOpen')} testID="leads-closed" /> : null}
            {data?.open && unfinished ? <Banner tone="info" message={t('leads.finishFirst')} testID="leads-finish-first" /> : null}
            {data?.open && !unfinished && options.data ? (
              <Card testID="leads-form">
                <View style={kitStyles.gap}>
                  <Text variant="h2">{t('bp.lead.formTitle')}</Text>
                  <Text variant="muted">{t('bp.lead.formIntro')}</Text>
                  <ChipRow>
                    <FilterChip label={t('leads.kindJob')} selected={kind === 'job_seeker'} onPress={() => setKind(kind === 'job_seeker' ? null : 'job_seeker')} testID="leads-kind-job_seeker" />
                    <FilterChip label={t('leads.kindStaff')} selected={kind === 'business'} onPress={() => setKind(kind === 'business' ? null : 'business')} testID="leads-kind-business" />
                  </ChipRow>
                  <TextField label={kind === 'business' ? t('leads.nameBusiness') : t('leads.name')} value={name} onChangeText={setName} maxLength={80} required testID="leads-name" />
                  <MobileField label={t('leads.phone')} value={phone} onChange={setPhone} required testID="leads-phone" />
                  <SelectField label={t('leads.area')} value={area} choices={options.data.areas.map((a) => ({ value: a.name, label: a.name }))} onChange={setArea} testID="leads-area" />
                  <Checkbox label={t('leads.agreed')} checked={agreed} onChange={setAgreed} testID="leads-agreed" />
                  {problem ? <Banner tone="error" message={problem} testID="leads-problem" /> : null}
                  <Button label={t('bp.lead.send')} onPress={() => void submit()} loading={busy} testID="leads-submit" />
                  <Text variant="muted">{t('leads.reward')}</Text>
                </View>
              </Card>
            ) : null}
            {data ? (
              <Card title={t('leads.listTitle')} testID="leads-list">
                {data.leads.length === 0 ? <EmptyState compact emoji="🙂" message={t('leads.none')} /> : null}
                {data.leads.map((l, i) => (
                  <ListRow
                    key={l.id}
                    title={l.firstName ?? '—'}
                    subtitle={[l.kind === 'business' ? t('leads.kindStaffShort') : l.kind === 'job_seeker' ? t('leads.kindJobShort') : null, formatDayIst(l.sentAt)].filter(Boolean).join(' · ')}
                    trailing={<StatusChip label={t(`leads.stage.${l.stage}`)} tone={STAGE_TONE[l.stage]} />}
                    last={i === data.leads.length - 1}
                    testID={`leads-row-${l.id}`}
                  />
                ))}
              </Card>
            ) : null}
          </>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.flex} testID="leads">
      {header}
      <Screen>{body}</Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pair: { flexDirection: 'row', gap: 10 },
  qr: { alignSelf: 'center', padding: 12, backgroundColor: colors.white, borderRadius: radius.lg, borderWidth: 2, borderColor: colors.goldRaw },
});
