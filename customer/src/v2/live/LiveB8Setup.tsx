import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { isApiError } from '@/api/errors';
import { queryKeys } from '@/api/queryClient';
import { legalMinimumOf, type BusinessHome, type OtpProof, type VacancyDraft, type VacancyStatus, type VacancySummary } from '@/api/types';
import { v3bQueryKeys } from '@/api/v3b';
import { todayKeyIst } from '@/components/form';
import { useI18n } from '@/i18n';
import { clearDraft, useDraft } from '@/lib/drafts';
import { rupees } from '@/lib/money';
import { experienceYears } from '@/screens/shared/choices';
import { t2 } from '../i18n';
import { formatDayIst, formatTimeIst } from '../i18n/format';
import { useNav, useParams } from '../nav';
import { workPic } from '../pictures';
import { Btn, C, Card, Chip, Col, Header, Li, List, NOTE_FG, Note, Pill, Row, Screen, Sec, Side, Tick, Txt, ic, type Tone } from '../ui';
import { AskForCall, ErrorBody, LoadingBody, OwnerMustSign, isBusinessOwner, useMyProfile } from './accountParts';
import { Ask, FirstHireNote, PinConfirm, VacancyFieldsForm, belowMinimum, bizProblem, emptyFields, fieldsMissing, payLine, shownStatus, type VacancyFields } from './bizParts';
import { CalmCard, IconTile, SearchField, StepTile, VacancyCard, pic, workIcon } from './designBusiness';
import { businessStatus } from './LiveB2Home';
import { useJobsAndPeople, usePeopleCounts } from './interestParts';
import { useMeetingsOn, usePaySwitch } from './payParts';
import { ProofSteps, paperName } from './proofParts';
import { ShopCheckSteps, useShopCheck } from './shopParts';

import { findWork, WorkList } from './workSearch';

/**
 * "Complete your profile", connected to Laboura's server, with only what can really be done today.
 * - The owner's selfie, the shop photo and the agreement are done in J9Verify (`?for=business`); this screen
 *   shows where the business check stands from the server's own tracker (GET …/home).
 * - A vacancy is real: it is saved as a draft (POST …/vacancy-drafts) with the work from the server's list, the
 *   people, the pay, one of the business's own shifts, the start and the experience, then confirmed with the
 *   PIN as the proof (POST …/vacancy-drafts/:id/confirm), as the old app's Add vacancy does call for call.
 * - Below the legal minimum wage is allowed with the tick "I know the legal minimum wage"; when the server
 *   asks for the tick on confirm (409), it is shown and the confirm is sent again without a new proof.
 * - The list under it is the server's: drafts from the home answer, the rest from GET …/hiring.
 */

type View = 'steps' | 'form' | 'confirm' | 'shop';

/** What the vacancy form keeps on the phone until it is saved. */
interface TypedVacancy {
  trade: string;
  fields: VacancyFields;
}
const emptyTyped = (): TypedVacancy => ({ trade: '', fields: emptyFields() });

/** The draft that waits for its confirmation. */
interface Pending {
  id: string;
  trade: string;
}

interface Confirmed {
  trade: string;
  code: string | null;
  status: VacancyStatus;
  id: string | null;
}

const AGREEMENT_WORDS: Record<BusinessHome['tracker']['agreement'], { pill: string; tone: Tone }> = {
  signed: { pill: 'Signed', tone: 'green' },
  not_signed: { pill: 'Not signed', tone: 'grey' },
};

/** The visit to the shop, as the server's tracker has it. */
export function visitWords(tracker: BusinessHome['tracker']): { pill: string; tone: Tone; sub?: string } {
  if (tracker.visit === 'done') return { pill: 'Done', tone: 'green' };
  if (tracker.visit === 'booked') {
    return { pill: 'Booked', tone: 'blue', sub: tracker.visitAt ? `${formatDayIst(tracker.visitAt)}, ${formatTimeIst(tracker.visitAt)}` : undefined };
  }
  if (tracker.visit === 'requested') return { pill: 'Asked for', tone: 'blue' };
  return { pill: 'Not booked', tone: 'grey' };
}

export default function LiveB8Setup() {
  const nav = useNav();
  const p = useParams();
  const api = useCustomerApi();
  const client = useQueryClient();
  const { t } = useI18n();
  const mine = useMyProfile('business');
  const profileId = mine.profile?.id ?? '';
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: !!profileId });
  const hiring = useQuery({ queryKey: v3bQueryKeys.hiring(profileId), queryFn: () => api.hiring(profileId), enabled: !!profileId });
  const options = useQuery({ queryKey: queryKeys.formOptions, queryFn: () => api.formOptions(), staleTime: 60 * 60_000 });

  const lists = useJobsAndPeople();
  const counts = usePeopleCounts(profileId, lists === 'on');
  const [view, setView] = useState<View>(p.add === '1' ? 'form' : p.shop === '1' ? 'shop' : 'steps');
  const meetings = useMeetingsOn();
  const payOn = usePaySwitch() === 'on';
  const shop = useShopCheck(profileId);
  // Kept on this phone while it is being typed, so going to Help or answering a call loses nothing.
  const [typed, setTyped, draftReady] = useDraft<TypedVacancy>('vacancy_v2', emptyTyped());
  const { trade } = typed;
  // A form saved by an older version of the app has not every answer of this one.
  const fields: VacancyFields = { ...emptyFields(), ...typed.fields };
  const setTrade = (name: string) => setTyped((x) => ({ ...x, trade: name }));
  const [tradeQ, setTradeQ] = useState('');
  const [tries, setTries] = useState(0);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  /** The tick "I know the legal minimum wage", as it goes with the confirmation. */
  const [told, setTold] = useState(false);
  /** The server wants the tick: the legal minimum to show with it (0 = it gave no figure). */
  /** Tapped with the tick still missing: it turns red. */
  const [unticked, setUnticked] = useState(false);
  const [tickFor, setTickFor] = useState<number | null>(null);
  /** The PIN was accepted for this confirmation; only the tick is missing. */
  const [proved, setProved] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [confirmed, setConfirmed] = useState<Confirmed | null>(null);

  const today = todayKeyIst();
  const biz = home.data?.kind === 'business' ? home.data : null;
  const code = biz?.code ?? mine.profile?.code ?? null;
  const zone = mine.profile?.minimumWageZone ?? null;
  const trades = options.data?.trades ?? [];
  const picked = trades.find((tr) => tr.name === trade);
  const legalMinimum = picked ? legalMinimumOf(picked, zone) : null;
  const missing = [...(trade ? [] : ['the work']), ...fieldsMissing(fields, legalMinimum)];

  const help = (
    <Txt v="tiny" w={600} color={C.white} onPress={() => nav.go('X2Help')} testID="b8-help">
      Need help?
    </Txt>
  );

  const toSteps = () => {
    setView('steps');
    setProblem(null);
  };
  const startAdd = () => {
    setConfirmed(null);
    setProblem(null);
    setTries(0);
    setView('form');
  };
  /** A draft already on the server (made here earlier, or with the sign-up): go to its confirmation. */
  const openDraft = (draft: VacancySummary) => {
    setPending({ id: draft.id, trade: draft.trade });
    setTold(false);
    setTickFor(draft.belowLegalMinimum ? (draft.legalMinimumPaise ?? 0) : null);
    setProved(false);
    setProblem(null);
    setConfirmed(null);
    setView('confirm');
  };

  // Straight from the sign-up or the home ("Open my vacancy"): the only draft opens by itself, once.
  const [arrived, setArrived] = useState(p.open !== '1');
  if (!arrived && biz) {
    setArrived(true);
    const waiting = biz.vacancies.filter((v) => v.status === 'draft');
    const only = waiting.length === 1 ? waiting[0] : undefined;
    if (only) openDraft(only);
  }

  const save = async () => {
    if (saving || !profileId) return;
    setTries((n) => n + 1);
    if (missing.length > 0) return;
    const knows = fields.ownerTold && belowMinimum(fields, legalMinimum);
    const draft: VacancyDraft = {
      trade,
      roleTitle: null,
      openings: fields.openings,
      salaryMinPaise: fields.salaryMinPaise ?? 0,
      salaryMaxPaise: fields.salaryMaxPaise,
      salaryPeriod: fields.salaryPeriod,
      businessShiftId: fields.shiftId,
      startDate: fields.startDate,
      experienceYears: experienceYears(fields.experience),
      description: fields.description.trim(),
      ...(fields.extras?.length ? { extras: fields.extras } : {}),
      legalMinimumAcknowledged: knows,
    };
    setSaving(true);
    setProblem(null);
    try {
      const made = await api.createVacancy(profileId, draft);
      setPending({ id: made.id, trade });
      setTold(knows);
      // The server's own check of the pay (its figure for this business's zone) decides whether the tick is asked.
      setTickFor(made.belowLegalMinimum && !knows ? (made.legalMinimumPaise ?? 0) : null);
      setProved(false);
      setConfirmed(null);
      setTyped(emptyTyped());
      setTradeQ('');
      void clearDraft('vacancy_v2').catch(() => undefined);
      setTries(0);
      setView('confirm');
      await client.invalidateQueries({ queryKey: queryKeys.home(profileId) });
    } catch (err) {
      setProblem(bizProblem(t, err));
    } finally {
      setSaving(false);
    }
  };

  /** Confirm the draft. `proof` null = again after the tick, with the PIN already accepted (as the old screen does). */
  const confirm = async (proof: OtpProof | null, knows: boolean) => {
    if (!pending || !profileId) return;
    try {
      const result = await api.confirmVacancy(profileId, pending.id, { otp: proof, ownerToldMinimumWage: knows });
      setConfirmed({ trade: pending.trade, code: result.code, status: result.status, id: result.id ?? null });
      setPending(null);
      setTickFor(null);
      setProved(false);
      setProblem(null);
      setView('steps');
      await Promise.all([client.invalidateQueries({ queryKey: queryKeys.home(profileId) }), client.invalidateQueries({ queryKey: v3bQueryKeys.hiring(profileId) })]);
    } catch (err) {
      if (isApiError(err) && err.code === 'BELOW_MINIMUM_WAGE_TICK_REQUIRED') {
        const minimum = err.field<number>('legalMinimumPaise');
        setTickFor(typeof minimum === 'number' ? minimum : 0);
        setProved(true);
        return;
      }
      // The accepted PIN was used up or ran out: it is asked again.
      if (isApiError(err) && err.code === 'STEP_UP_REQUIRED') setProved(false);
      throw err;
    }
  };

  const confirmAfterTick = async () => {
    if (finishing || !told) return;
    setFinishing(true);
    setProblem(null);
    try {
      await confirm(null, true);
    } catch (err) {
      setProblem(bizProblem(t, err));
    } finally {
      setFinishing(false);
    }
  };

  // ---------------------------------------------------------------- confirm a draft

  if (view === 'confirm' && pending) {
    const draftNow = biz?.vacancies.find((v) => v.id === pending.id && v.status === 'draft') ?? null;
    return (
      <Screen testID="b8-setup" header={<Header back onBack={toSteps} kicker="Vacancy" title="Make your vacancy live" progress={90} right={help} />}>
        <Note tone="info">
          <Txt v="note" color={NOTE_FG.info} testID="b8-draft-saved">
            {meetings
              ? 'Not live yet. No one can see it. Type your PIN to make it live.'
              : pending.trade
              ? t2('Your {work} vacancy is saved. It is not live yet. Confirm it to show that this vacancy is real.', { work: t2(pending.trade) })
              : t2('Your vacancy is saved. It is not live yet. Confirm it to show that this vacancy is real.')}
          </Txt>
        </Note>
        {draftNow ? <VacancyCard trade={draftNow.trade} openings={draftNow.openings} pay={payLine(draftNow)} status="draft" testID="b8-confirm-card" /> : null}
        {tickFor !== null ? (
          <Col gap={8}>
            <Note tone="warn">
              <Txt v="note" color={NOTE_FG.warn} testID="b8-tick-note">
                {tickFor > 0
                  ? t2('The pay is below the legal minimum wage. The legal minimum for this work is about {amount} a month. You are the employer and must pay at least the legal minimum wage, PF and ESI.', { amount: rupees(tickFor) })
                  : 'The pay is below the legal minimum wage. You are the employer and must pay at least the legal minimum wage, PF and ESI.'}
              </Txt>
            </Note>
            <Tick on={told} warn={!told && unticked} onPress={() => setTold(!told)}>
              I know the legal minimum wage
            </Tick>
          </Col>
        ) : null}
        {proved ? (
          <Btn label={finishing ? 'Saving…' : 'Make it live'} variant={finishing || !told ? 'dis' : 'primary'} onPress={() => (told ? void confirmAfterTick() : setUnticked(true))} testID="b8-confirm-ticked" />
        ) : (
          <PinConfirm label="Make it live" disabled={tickFor !== null && !told} onBlocked={() => setUnticked(true)} onConfirm={(proof) => confirm(proof, told)} testID="b8-confirm" />
        )}
        {problem ? (
          <Note tone="bad">
            <Txt v="note" color={NOTE_FG.bad} testID="b8-problem">
              {problem}
            </Txt>
          </Note>
        ) : null}
        <Btn variant="line" label="Do it later" onPress={toSteps} testID="b8-later" />
      </Screen>
    );
  }

  // ---------------------------------------------------------------- show the shop

  if (view === 'shop') {
    return (
      <Screen testID="b8-setup" header={<Header back onBack={p.shop === '1' ? () => nav.back() : toSteps} kicker="Business" title="Show us your shop" right={help} />}>
        {profileId ? <ShopCheckSteps profileId={profileId} onDone={() => nav.replace('B2Home')} /> : mine.error ? <ErrorBody error={mine.error} onRetry={mine.retry} /> : <LoadingBody />}
      </Screen>
    );
  }

  // ---------------------------------------------------------------- one proof of the business

  if (p.proof === '1' && view !== 'form' && view !== 'confirm') {
    const given = shop.data?.proof ?? null;
    return (
      <Screen testID="b8-setup" header={<Header back onBack={() => nav.back()} kicker="Business" title="Business proof" sub="With this we know that your business is real." right={help} />}>
        {!shop.data ? (mine.error ? <ErrorBody error={mine.error} onRetry={mine.retry} /> : <ShopCheckSteps profileId={profileId} />) : given || shop.data.state === 'done' ? (
          <>
            <Note tone="ok"><Txt v="note" color={NOTE_FG.ok} testID="proof-done">{given ? t2('{paper}: we have it. Thank you.', { paper: paperName(given.kind) }) : 'Your business is confirmed.'}</Txt></Note>
            <Btn label="Go to Home" onPress={() => nav.replace('B2Home')} testID="proof-home" />
          </>
        ) : <ProofSteps profileId={profileId} data={shop.data} />}
      </Screen>
    );
  }

  // ---------------------------------------------------------------- add a vacancy

  if (view === 'form' && !biz?.suspension) {
    const tradeHits = findWork(trades, tradeQ);
    const ready = !!profileId && !!options.data && draftReady;
    // How many of the six questions have their answer: the bar in the header (the last tenth is the confirmation).
    const answered = Math.round(([trade !== '', fields.openings > 0, !!fields.salaryMinPaise, fields.shiftId !== '', fields.startDate !== '', fields.experience !== ''].filter(Boolean).length / 6) * 90);
    return (
      <Screen
        testID="b8-setup"
        header={<Header back onBack={toSteps} kicker="Vacancy" title="Add a vacancy" progress={answered} right={help} />}
        footer={
          ready ? (
            <>
              {problem ? (
                <Note tone="bad">
                  <Txt v="note" color={NOTE_FG.bad} testID="b8-problem">
                    {problem}
                  </Txt>
                </Note>
              ) : null}
              <Btn label={saving ? 'Saving…' : 'Save this vacancy'} variant={saving ? 'dis' : 'primary'} onPress={() => void save()} testID="b8-save" />
            </>
          ) : undefined
        }
      >
        {mine.error ? <ErrorBody error={mine.error} onRetry={mine.retry} /> : null}
        {!mine.error && options.isError ? <ErrorBody error={options.error} onRetry={() => void options.refetch()} /> : null}
        {!mine.error && !options.isError && !ready ? <LoadingBody /> : null}
        {ready ? (
          <>
            <Ask n={1} label="Which work?" />
            {trade ? (
              <Row wrap gap={10}>
                <IconTile small d={workIcon(trade)} pic={workPic(trade)} />
                <Chip label={trade} on />
                <Txt v="link" onPress={() => setTrade('')} style={{ paddingVertical: 10 }} testID="b8-trade-change">
                  Change
                </Txt>
              </Row>
            ) : (
              <>
                <SearchField placeholder="Type the work: cook, driver…" value={tradeQ} onChangeText={setTradeQ} bad={tries} testID="b8-trade-search" />
                {tradeHits.length > 0 ? (
                  <WorkList
                    trades={trades}
                    typed={tradeQ}
                    isOn={() => false}
                    onPick={(name) => {
                      setTrade(name);
                      setTradeQ('');
                    }}
                    testPrefix="b8-trade"
                  />
                ) : null}
                {tradeHits.length === 0 ? (
                  <Txt v="tiny" muted>
                    This work is not in our list yet. Tell Laboura in Help and we will add the vacancy with you.
                  </Txt>
                ) : null}
              </>
            )}
            <VacancyFieldsForm profileId={profileId} value={fields} onChange={(patch) => setTyped((x) => ({ ...x, fields: { ...x.fields, ...patch } }))} legalMinimumPaise={legalMinimum} offered={options.data?.vacancy?.extras ?? []} usual={picked && picked.salaryMinPaise > 0 ? { minPaise: picked.salaryMinPaise, maxPaise: picked.salaryMaxPaise, work: picked.name } : null} today={today} first={2} tries={tries} testID="b8" />
            <Note tone="info">The pay is offered by you, the employer. Laboura only introduces people. After you save, you make it live with your PIN.</Note>
          </>
        ) : null}
      </Screen>
    );
  }

  // ---------------------------------------------------------------- where things stand, and the vacancies

  const failed = mine.error ?? (home.isError || (home.data && !biz) ? (home.error ?? new Error('not a business home')) : null);
  const status = biz ? businessStatus(biz) : null;
  const approved = biz?.tracker.approval === 'approved';
  const drafts = (biz?.vacancies ?? []).filter((v) => v.status === 'draft');
  const posted = (hiring.data?.vacancies ?? []).map((v) => ({ ...v, status: shownStatus(v.status, biz, meetings) }));
  const visit = biz ? visitWords(biz.tracker) : null;
  const canAdd = !!biz && !biz.suspension;
  const owner = mine.profile !== null && isBusinessOwner(mine.profile);
  const signed = biz?.tracker.agreement === 'signed';
  const shopDone = shop.data?.state === 'done';
  return (
    <Screen
      testID="b8-setup"
      header={<Header back title="Vacancies" sub={code ? t2('Business ID {code}', { code }) : undefined} right={help} />}
      footer={canAdd ? <Btn label="Add a vacancy" onPress={startAdd} testID="b8-add" /> : undefined}
    >
      {failed ? <ErrorBody error={failed} onRetry={() => (mine.error ? mine.retry() : void home.refetch())} /> : null}
      {!failed && !biz ? <LoadingBody /> : null}
      {!failed && biz && status && visit ? (
        <>
          {confirmed ? (
            <Card gap={12} testID="b8-confirmed">
              <Row gap={12} align="flex-start">
                <IconTile d={ic.check} tone="green" />
                <Col gap={4} grow>
                  <Txt v="title">{confirmed.trade ? t2('Your {work} vacancy is live', { work: t2(confirmed.trade) }) : 'Your vacancy is live'}</Txt>
                  <Txt v="small" muted>{meetings || (confirmed.status === 'open' && approved) ? 'People who suit it can see it now.' : signed ? 'People who suit it will show under People.' : 'Next: sign the business agreement. People who suit this vacancy will show under People.'}</Txt>
                </Col>
              </Row>
              {meetings ? <Btn label="See people" onPress={() => nav.replace('B3People', confirmed.id ? { vacancyId: confirmed.id } : undefined)} testID="b8-see-people" /> : null}
            </Card>
          ) : null}

          {drafts.length + posted.length > 0 ? <Sec title="Your vacancies" /> : null}
          {drafts.map((draft) => (
            <VacancyCard key={draft.id} trade={draft.trade} openings={draft.openings} pay={payLine(draft)} status="draft" action={{ label: 'Make it live', onPress: () => openDraft(draft), testID: `b8-draft-confirm-${draft.id}` }} testID={`b8-draft-${draft.id}`} />
          ))}
          {hiring.isError ? <ErrorBody error={hiring.error} onRetry={() => void hiring.refetch()} /> : null}
          {hiring.isLoading ? <LoadingBody /> : null}
          {posted.map((v) => {
            const people = counts?.find((c) => c.vacancyId === v.id) ?? null;
            return (
              <VacancyCard
                key={v.id}
                trade={v.trade}
                role={v.role}
                openings={v.openings}
                sub={v.filled > 0 ? t2('{n} of {total} filled', { n: v.filled, total: v.openings }) : null}
                pay={payLine(v)}
                status={v.status}
                people={people}
                onPress={() => nav.go('Q6Vacancy', { vacancyId: v.id })}
                action={v.status === 'awaiting_otp' ? { label: 'Make it live', onPress: () => nav.go('Q6Vacancy', { vacancyId: v.id }), testID: `b8-vac-confirm-${v.id}` } : v.status === 'open' && lists === 'on' && (people === null || people.suit > 0) ? { label: 'See people', onPress: () => nav.go('B3People', { vacancyId: v.id }), testID: `b8-vac-people-${v.id}` } : null}
                testID={`b8-vac-${v.id}`}
              />
            );
          })}
          {hiring.isSuccess && posted.length === 0 && drafts.length === 0 ? (
            <CalmCard d={ic.briefcase} title="Tell us who you need" body="Add a vacancy. Then you see the people who suit it." testID="b8-none" />
          ) : null}

          {meetings ? (
            <>
              <Sec title="Before your first interview" />
              <List>
                <Li
                  left={<StepTile n={1} done={shopDone} />}
                  title="Show us your shop"
                  sub={shop.data?.state === 'done' ? undefined : shop.data?.state === 'proof' ? 'One proof of your business is left' : shop.data?.state === 'call' ? 'Laboura will call you about it' : 'One photo at your shop'}
                  right={shop.data?.state === 'done' ? <Pill tone="green">Done</Pill> : undefined}
                  chevron={shop.data?.state !== 'done'}
                  onPress={shop.data?.state === 'done' ? undefined : () => setView('shop')}
                  testID="b8-shop"
                />
                <Li
                  left={<StepTile n={2} done={signed} />}
                  title="Business agreement"
                  last
                  sub={biz.tracker.agreement === 'signed' ? undefined : 'Read it and sign it with your PIN or a code'}
                  right={biz.tracker.agreement === 'signed' ? <Pill tone="green">Signed</Pill> : undefined}
                  chevron={biz.tracker.agreement !== 'signed' && owner}
                  onPress={biz.tracker.agreement !== 'signed' && owner ? () => nav.go('J9Verify', { for: 'business' }) : undefined}
                  testID="b8-agreement"
                />
              </List>
              <Txt v="note">{payOn ? 'Looking at people and tapping Interested is free. Both steps are needed only before you pay for your first interview.' : 'Looking and tapping Interested is free.'}</Txt>
            </>
          ) : (
            <>
          <Card variant={approved ? 'plain' : 'focus'} tone={approved ? undefined : status.tone === 'amber' ? 'due' : undefined} gap={8} testID="b8-check">
            <Row gap={12} align="flex-start">
              <IconTile d={pic.shop} tone={status.tone} />
              <Col gap={6} grow>
                <Pill tone={status.tone}>{status.pill}</Pill>
                <Txt v="h2">{status.title}</Txt>
              </Col>
            </Row>
          </Card>
          <List>
            <Li left={<StepTile n={1} done={signed} />} last={biz.tracker.visit === 'not_booked'} title="Your photos and the business agreement" right={<Pill tone={AGREEMENT_WORDS[biz.tracker.agreement].tone}>{AGREEMENT_WORDS[biz.tracker.agreement].pill}</Pill>} testID="b8-step-agreement" />
            {/* Most businesses have no visit to wait for: it only shows when one was asked for, booked or done. */}
            {biz.tracker.visit === 'not_booked' ? null : <Li left={<IconTile small d={ic.pin} tone={visit.tone} />} last title="Laboura's visit to your shop" sub={visit.sub} right={<Pill tone={visit.tone}>{visit.pill}</Pill>} testID="b8-step-visit" />}
          </List>
          {approved ? null : (
            <>
              {biz.tracker.agreement === 'signed' ? null : !owner ? (
                <OwnerMustSign profileId={profileId} testID="b8-owner" />
              ) : (
                <>
                  <Side>
                    <Btn label="Take my photos and sign" variant="line" onPress={() => nav.go('J9Verify', { for: 'business' })} testID="b8-sign" />
                    <AskForCall profileId={profileId} topic="registration" testID="b8-call" />
                  </Side>
                  <Note tone="info">
                    <Txt v="note" color={NOTE_FG.info} testID="b8-sign-note">
                      You take a live selfie and a photo of your shop, read the agreement, then sign it. Nothing is paid in these steps. Want help? Ask for a call.
                    </Txt>
                  </Note>
                </>
              )}
              {biz.tracker.agreement !== 'signed' ? null : <AskForCall profileId={profileId} topic="registration" testID="b8-call" />}
            </>
          )}
            </>
          )}
          {biz.suspension ? (
            <Note tone="warn">
              <Txt v="note" color={NOTE_FG.warn} testID="b8-on-hold">
                Your business account is on hold, so a new vacancy cannot be added now. Talk to Laboura to know what to do next.
              </Txt>
            </Note>
          ) : null}
          <FirstHireNote profileId={profileId} testID="b8-first-hire" />
        </>
      ) : null}
    </Screen>
  );
}
