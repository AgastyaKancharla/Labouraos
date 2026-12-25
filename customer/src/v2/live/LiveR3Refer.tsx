import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import QRCode from 'react-native-qrcode-svg';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { CustomerApi } from '@/api/customerApi';
import { isApiError } from '@/api/errors';
import { errorText } from '@/api/errorText';
import { queryKeys } from '@/api/queryClient';
import type { Area, LeadKind, ReferralHome, ReferralLead } from '@/api/types';
import { v3bQueryKeys } from '@/api/v3b';
import { useI18n } from '@/i18n';
import { rupees } from '@/lib/money';
import { shareOnWhatsApp } from '@/screens/partner/share';
import { asTyped, t2, t2Join } from '../i18n';
import { Btn, C, Card, Chip, Header, Input, Li, List, NOTE_FG, Note, Pill, Row, Screen, Sec, Tick, Txt, type Tone } from '../ui';
import { ErrorBody, LoadingBody } from './accountParts';
import { HelpNote, PAUSED_TEXT, dayOf, rewardOf, usePartner } from './partnerParts';

/**
 * Partner "Refer someone", connected to Laboura's server. The partner's own code and link are the server's
 * (GET /me/profiles/:id/home `share`), with a real QR of the link. "Send us their number" is the server's
 * lead form (POST /me/profiles/:id/referral-leads): name, mobile and the person's yes are enough; who they
 * are and the area are optional. The server takes a lead only when leads are switched on, the partner is
 * not paused and the partner's four checks are done; the screen says which of these is in the way.
 * The leads sent (GET …/referral-leads) show a first name and the server's stage only.
 */

type Translate = Parameters<typeof errorText>[0];
type LeadBody = Parameters<CustomerApi['sendReferralLead']>[1];

export const LEADS_OFF_TEXT = "Sending a person's number to Laboura from this app is not switched on yet. Share your code or link instead.";
export const LEADS_UNFINISHED_TEXT = "You can send a person's number after your four partner checks are done.";
const LEADS_WHERE_TEXT = "Do your terms, photo and ID check under Before you can be paid. Your payout details need a 6-digit code that this app cannot send yet, so Laboura's team will help you with them.";
const OWN_NUMBER_TEXT = 'This is your own number. Type the number of the person you are referring.';
const PHONE_TEXT = 'Type their 10-digit mobile number.';
const NAME_TEXT = "Type their name: 2 to 80 letters, with no phone or ID number in it. A person's name has no numbers.";
const AGREED_TEXT = 'Tick that this person agreed that Laboura can call them.';

/** Ten bare digits from what was typed or pasted ("+91 98765 43210" → "9876543210"). */
export function tenDigits(text: string): string {
  const digits = text.replace(/\D/g, '');
  const bare = digits.length > 10 && digits.startsWith('91') ? digits.slice(2) : digits.length > 10 && digits.startsWith('0') ? digits.slice(1) : digits;
  return bare.slice(0, 10);
}

/** A name as the server keeps it: trimmed, single spaces. */
function cleanName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

export interface LeadDraft {
  name: string;
  phone: string;
  kind: LeadKind | null;
  area: string;
  agreed: boolean;
}

/** What is wrong with a lead before it is sent (the server's own rules, checked on the phone first); null when nothing is. */
export function checkLead(draft: LeadDraft, ownPhone: string | null): string | null {
  const name = cleanName(draft.name);
  if (name.length < 2 || name.length > 80 || /\d{5,}/.test(name.replace(/[\s-]/g, '')) || (draft.kind === 'job_seeker' && /\d/.test(name))) return NAME_TEXT;
  if (!/^[6-9]\d{9}$/.test(draft.phone)) return PHONE_TEXT;
  if (ownPhone && tenDigits(ownPhone) === draft.phone) return OWN_NUMBER_TEXT;
  if (!draft.agreed) return AGREED_TEXT;
  return null;
}

/** The request for a lead: name, number and the person's yes; who they are and the area only when given. */
export function toLeadBody(draft: LeadDraft): LeadBody {
  return { name: cleanName(draft.name), phone: draft.phone, personAgreed: true, ...(draft.kind ? { kind: draft.kind } : {}), ...(draft.area ? { area: draft.area } : {}) };
}

/** Why the server refused a lead, in the partner's words. The server's own wording (written for staff) is never shown. */
export function leadProblem(t: Translate, err: unknown): string {
  if (!isApiError(err) || err.isNetworkError) return errorText(t, err);
  const code = err.code;
  if (code === 'NOT_IMPLEMENTED' || err.status === 501) return LEADS_OFF_TEXT;
  if (code === 'REFERRAL_PAUSED') return PAUSED_TEXT;
  if (code === 'NOT_ALLOWED') {
    return err.field<string>('reason') === 'registration_unfinished'
      ? t2Join([LEADS_UNFINISHED_TEXT, LEADS_WHERE_TEXT], ' ')
      : 'This is not open for your partner account. Ask Laboura in Help.';
  }
  if (code === 'VALIDATION_FAILED' || (code === null && err.status === 400)) {
    const field = err.field<string>('field');
    if (field === 'phone') return /own number/i.test(err.message) ? OWN_NUMBER_TEXT : PHONE_TEXT;
    if (field === 'name') return NAME_TEXT;
    if (field === 'area') return "Pick their area from Laboura's list, or leave it empty.";
    if (field === 'personAgreed') return AGREED_TEXT;
    if (field === 'kind') return 'Choose again whether they need a job or need staff.';
    return 'Some details were not accepted. Check the name and the number and try again.';
  }
  return errorText(t, err);
}

function leadStage(stage: ReferralLead['stage']): { words: string; tone: Tone } {
  if (stage === 'registered') return { words: 'Registered', tone: 'green' };
  if (stage === 'closed') return { words: 'Closed', tone: 'grey' };
  return { words: 'With our team', tone: 'amber' };
}

// ------------------------------------------------------------------ the partner's own code and link

function ShareCard({ home }: { home: ReferralHome }) {
  const [showQr, setShowQr] = useState(false);
  const [copied, setCopied] = useState(false);
  const code = home.code;
  const link = home.shareLink;
  if (!code && !link) return <HelpNote tone="info" text="Your code and link are not ready yet." testID="r3-share-none" />;
  // The server's own ready WhatsApp text when it sends one, else the app's words with the server's link.
  const shareText = link ? home.shareText || t2('Looking for a job in Bengaluru? Register with Laboura: {link}', { link }) : '';
  return (
    <>
      <Card gap={10} style={styles.share} testID="r3-share">
        {code ? (
          <>
            <Txt v="small" color={C.white}>
              Your code
            </Txt>
            <Txt v="title" size={30} color={C.white} style={{ letterSpacing: 2.4 }} testID="r3-code">
              {code}
            </Txt>
          </>
        ) : null}
        {link ? (
          <>
            <Txt v="small" color={C.white}>
              Your link
            </Txt>
            <Txt v="small" w={700} color={C.white} center testID="r3-link">
              {link.replace(/^https?:\/\//, '')}
            </Txt>
          </>
        ) : null}
        {link && showQr ? (
          <View accessible accessibilityRole="image" accessibilityLabel={t2('QR code of your link')} style={styles.qr} testID="r3-qr">
            <QRCode value={link} size={168} color={C.navy} backgroundColor={C.white} />
          </View>
        ) : null}
        {link && showQr ? (
          <Txt v="tiny" color={C.white} center>
            Let them scan this with their phone camera
          </Txt>
        ) : null}
      </Card>
      {link ? (
        <>
          <Btn label="Share on WhatsApp" variant="green" onPress={() => void shareOnWhatsApp(shareText)} testID="r3-share-whatsapp" />
          <Row gap={8}>
            <Btn label={showQr ? 'Hide QR' : 'Show QR'} variant="line" flex onPress={() => setShowQr(!showQr)} testID="r3-qr-toggle" />
            <Btn
              label={copied ? 'Link copied' : 'Copy link'}
              variant="line"
              flex
              onPress={() =>
                void Clipboard.setStringAsync(link)
                  .then(() => setCopied(true))
                  .catch(() => undefined)
              }
              testID="r3-copy"
            />
          </Row>
        </>
      ) : null}
      <Txt v="note">{"The person must register with your code or your link. Laboura's records decide who referred whom."}</Txt>
    </>
  );
}

// ------------------------------------------------------------------ send a lead

/** The optional area, from Laboura's own list (the server refuses any other). */
function AreaChoice({ areas, area, onPick }: { areas: readonly Area[]; area: string; onPick: (area: string) => void }) {
  const [q, setQ] = useState('');
  if (area) {
    return (
      <Row wrap gap={8}>
        <Txt v="small" muted w={600}>
          Their area:
        </Txt>
        <Chip label={area} on />
        <Txt v="link" onPress={() => onPick('')} testID="r3-area-change">
          Change
        </Txt>
      </Row>
    );
  }
  const qq = q.trim().toLowerCase();
  const names = Array.from(new Set(areas.map((a) => a.name)));
  const hits = qq ? names.filter((name) => name.toLowerCase().includes(qq)).slice(0, 12) : [];
  return (
    <>
      <Input label="Their area (optional)" placeholder="Type the area" value={q} onChangeText={setQ} testID="r3-area" />
      {hits.length > 0 ? (
        <Row wrap gap={8}>
          {hits.map((name) => (
            <Chip
              key={name}
              label={name}
              onPress={() => {
                onPick(name);
                setQ('');
              }}
            />
          ))}
        </Row>
      ) : null}
      {qq && hits.length === 0 ? (
        <Txt v="tiny" muted>
          No area matches. You can leave this empty.
        </Txt>
      ) : null}
    </>
  );
}

const EMPTY: LeadDraft = { name: '', phone: '', kind: null, area: '', agreed: false };

function LeadForm({ profileId, ownPhone, areas }: { profileId: string; ownPhone: string | null; areas: readonly Area[] }) {
  const api = useCustomerApi();
  const client = useQueryClient();
  const { t } = useI18n();
  const [draft, setDraft] = useState<LeadDraft>(EMPTY);
  const [problem, setProblem] = useState<string | null>(null);
  const [sentStage, setSentStage] = useState<string | null>(null);
  const change = (patch: Partial<LeadDraft>) => {
    setDraft({ ...draft, ...patch });
    setSentStage(null);
    setProblem(null);
  };

  const send = useMutation({
    mutationFn: (body: LeadBody) => api.sendReferralLead(profileId, body),
    onSuccess: (answer) => {
      setSentStage(answer.stage);
      setDraft(EMPTY);
      void client.invalidateQueries({ queryKey: queryKeys.referralLeads(profileId) });
      void client.invalidateQueries({ queryKey: v3bQueryKeys.referrals(profileId) });
    },
    onError: (err) => setProblem(leadProblem(t, err)),
  });

  const submit = () => {
    const wrong = checkLead(draft, ownPhone);
    setProblem(wrong);
    setSentStage(null);
    if (!wrong) send.mutate(toLeadBody(draft));
  };

  const isBusiness = draft.kind === 'business';
  return (
    <Card gap={10} testID="r3-form">
      <Txt v="small" muted>
        {"Ask the person first. A name and a mobile number are enough. Laboura's team calls them."}
      </Txt>
      <Txt v="lbl">They… (optional)</Txt>
      <Row wrap gap={8}>
        <Chip label="Need a job" on={draft.kind === 'job_seeker'} onPress={() => change({ kind: draft.kind === 'job_seeker' ? null : 'job_seeker' })} />
        <Chip label="Need staff for a business" on={isBusiness} onPress={() => change({ kind: isBusiness ? null : 'business' })} />
      </Row>
      {isBusiness ? <Note tone="warn">The reward is only for a person who joins a job. A business lead has no reward today.</Note> : null}
      <Input label={isBusiness ? 'Business or owner name' : 'Their name'} value={draft.name} onChangeText={(name) => change({ name })} maxLength={80} testID="r3-name" />
      <Input label="Their mobile number" prefix="+91" value={draft.phone} onChangeText={(text) => change({ phone: tenDigits(text) })} keyboardType="number-pad" testID="r3-phone" />
      <AreaChoice areas={areas} area={draft.area} onPick={(area) => change({ area })} />
      <Tick on={draft.agreed} onPress={() => change({ agreed: !draft.agreed })} warn={problem === AGREED_TEXT} warnText={AGREED_TEXT}>
        This person agreed that Laboura can call them
      </Tick>
      {problem && problem !== AGREED_TEXT ? (
        <Note tone="bad">
          <Txt v="note" color={NOTE_FG.bad} testID="r3-problem">
            {problem}
          </Txt>
        </Note>
      ) : null}
      <Btn label={send.isPending ? 'Sending…' : 'Send to Laboura'} variant={send.isPending ? 'dis' : 'primary'} onPress={send.isPending ? undefined : submit} testID="r3-send" />
      {sentStage !== null ? (
        <Note tone="ok">
          <Txt v="note" color={NOTE_FG.ok} testID="r3-sent">
            {sentStage === 'with_team' ? 'Laboura has this number. Our team will call them. Its state is in the list below.' : 'Laboura has this number. Its state is in the list below.'}
          </Txt>
        </Note>
      ) : null}
      <Txt v="tiny" muted>
        A number you send is not a registration. The person becomes your referral when they register with Laboura.
      </Txt>
    </Card>
  );
}

function LeadList({ leads }: { leads: readonly ReferralLead[] }) {
  return (
    <>
      <Sec title="People you sent" />
      {leads.length === 0 ? (
        <Txt v="note" testID="r3-leads-none">
          You have not sent anyone yet.
        </Txt>
      ) : (
        <>
          <List>
            {leads.map((lead, i) => {
              const stage = leadStage(lead.stage);
              const day = dayOf(lead.sentAt);
              const sub = t2Join([lead.kind === 'business' ? 'Needs staff' : lead.kind === 'job_seeker' ? 'Needs a job' : null, day ? t2('Sent {day}', { day }) : null], ' · ');
              return <Li key={lead.id} title={lead.firstName !== null ? asTyped(lead.firstName) : 'Name not shown'} sub={sub || undefined} right={<Pill tone={stage.tone}>{stage.words}</Pill>} last={i === leads.length - 1} testID={`r3-lead-${lead.id}`} />;
            })}
          </List>
          <Txt v="tiny" muted>
            First names only. Closed means this lead will not go further; Laboura does not say why.
          </Txt>
        </>
      )}
    </>
  );
}

// ------------------------------------------------------------------ the screen

export default function LiveR3Refer() {
  const api = useCustomerApi();
  const partner = usePartner();
  const profileId = partner.profile?.id ?? '';
  const home = partner.home;
  const config = useQuery({ queryKey: queryKeys.config, queryFn: () => api.config(), staleTime: 10 * 60_000 });
  const leadsOn = config.data?.referralLeads === true;
  const leads = useQuery({ queryKey: queryKeys.referralLeads(profileId), queryFn: () => api.referralLeads(profileId), enabled: !!profileId && leadsOn });
  const options = useQuery({ queryKey: queryKeys.formOptions, queryFn: () => api.formOptions(), staleTime: 60 * 60_000, enabled: leadsOn });
  const reward = rewardOf(home);
  const unfinished = home ? Object.values(home.steps).some((step) => step !== 'done') : false;

  return (
    <Screen testID="r3-refer" header={<Header back title="Refer someone" sub={reward !== null ? t2('{amount} when they join a job', { amount: rupees(reward) }) : undefined} />}>
      {partner.error ? <ErrorBody error={partner.error} onRetry={partner.retry} /> : null}
      {!partner.error && !home ? <LoadingBody /> : null}
      {!partner.error && home ? (
        <>
          {home.paused ? <HelpNote tone="warn" text={PAUSED_TEXT} testID="r3-paused" /> : <ShareCard home={home} />}

          <Sec title="Or send us their number" />
          {config.isError ? <ErrorBody error={config.error} onRetry={() => void config.refetch()} /> : null}
          {!config.isError && !config.data ? <LoadingBody /> : null}
          {config.data && !leadsOn ? (
            <Note tone="info">
              <Txt v="note" color={NOTE_FG.info} testID="r3-leads-off">
                {LEADS_OFF_TEXT}
              </Txt>
            </Note>
          ) : null}
          {leadsOn && leads.isError ? <ErrorBody error={leads.error} onRetry={() => void leads.refetch()} /> : null}
          {leadsOn && !leads.isError && !leads.data ? <LoadingBody /> : null}
          {leadsOn && leads.data ? (
            <>
              {home.paused ? null : !leads.data.open ? (
                <Note tone="info">
                  <Txt v="note" color={NOTE_FG.info} testID="r3-leads-closed">
                    Laboura is not taking new numbers from partners right now. Share your code or link instead.
                  </Txt>
                </Note>
              ) : unfinished ? (
                <>
                  <HelpNote tone="warn" text={t2Join([LEADS_UNFINISHED_TEXT, LEADS_WHERE_TEXT], ' ')} testID="r3-leads-unfinished" />
                  <Btn label="See what is left" variant="line" to="R5Ready" testID="r3-ready" />
                </>
              ) : (
                <LeadForm profileId={profileId} ownPhone={partner.account?.phone ?? null} areas={options.data?.areas ?? []} />
              )}
              <LeadList leads={leads.data.leads} />
            </>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  share: { alignItems: 'center', backgroundColor: C.green, borderWidth: 0 },
  qr: { padding: 12, borderRadius: 14, backgroundColor: C.white },
});
