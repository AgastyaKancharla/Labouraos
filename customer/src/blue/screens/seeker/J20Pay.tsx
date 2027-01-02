import { useState } from 'react';
import { View } from 'react-native';
import { htmlToText } from '@/lib/html';
import { say } from '../../data/core';
import { useJob } from '../../data/useJobs';
import { useOpenJob } from '../../data/useOpenJobs';
import { useSeekerPay, type SeekerPay } from '../../data/useSeekerPay';
import { amount, extraWords, hoursWords, shiftWords } from '../../data/words';
import { t } from '../../i18n';
import { back, go, replace, useScreenName, type ScreenName } from '../../nav';
import { C } from '../../theme';
import { Body, Btn, Card, ErrorBox, FactGrid, Foot, Icon, Loading, Note, Photo, Row, Screen, Sheet, Stack, Tap, TextBtn, Tick, Tile, Top, toast, Txt, type IconName } from '../../ui';
import { HELP, LinkCode, rangeOf, titleOf, useJobId, useMine, whereOf } from './common';
import { agreeTerms, hasAgreed, nextPage } from './flow';

function Steps() {
  const steps: [IconName, string][] = [
    ['rupee', 'Selfie and pay'],
    ['id', 'Check your ID'],
    ['share', 'Application sent'],
  ];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
      {steps.map(([icon, words], i) => (
        <View key={words} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
          <View style={{ width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: i === 0 ? C.royal : C.white, borderWidth: 2, borderColor: i === 0 ? C.royal : '#BDD0F2' }}>
            <Icon n={icon} size={22} color={i === 0 ? C.white : C.royal} />
          </View>
          <Txt center style={{ fontSize: 13.5, fontWeight: '800', lineHeight: 1.25 }}>
            {words}
          </Txt>
        </View>
      ))}
    </View>
  );
}

/** J20 to J20e: the first Apply. The sheets lie over the page with the job. */
export default function J20Pay() {
  const name = useScreenName() ?? 'J20-Pay499';
  const { profileId, home, apps } = useMine();
  const pay = useSeekerPay(profileId);
  const jobId = useJobId(apps);
  const single = useOpenJob(profileId, jobId);
  const listed = useJob(profileId, jobId);
  const job = single.data ?? listed.job;
  const [code, setCode] = useState('');
  const fee = pay.feePaise ?? home.data?.payment.amountPaise ?? null;
  const feeText = fee === null ? '' : amount(fee);
  const days = home.data?.guarantee.totalDays ?? null;
  const next = nextPage(pay, profileId);
  const stage = pay.stage;

  let label: string | null = null;
  if (stage === 'permission' || stage === 'pay' || stage === 'selfie') label = stage === 'pay' || fee !== null ? t('Pay {fee} to apply', { fee: feeText }) : 'Continue';
  else if (stage === 'checking') label = 'See my payment';
  else if (stage === 'id_check') label = 'Check my ID';
  else if (stage === 'id_with_team') label = 'See my ID check';
  else if (stage === 'done') label = 'Send my application';
  else if (stage === 'new_terms') label = 'Read the new terms';
  else if (stage === 'under_18') label = 'Why not?';

  const off = !pay.payOn && (stage === 'permission' || stage === 'selfie' || stage === 'pay');
  const press = () => {
    if (stage === 'done') replace('J30-ApplicationSent', { job: jobId });
    else if (next) go(next, { job: jobId });
  };

  const sheet = name === 'J20b-PayPopup' || name === 'J20c-NoMoneyBack' || name === 'J20d-BeforeYouPay' || name === 'J20e-ConsentForm';
  return (
    <Screen
      top={<Top title="Start applying" back={job ? 'J17-JobDetails' : 'J10-Home'} right={HELP} />}
      foot={
        <Foot plain>
          {off && pay.payOffWords ? <Note tone="warn">{say(pay.payOffWords)}</Note> : label ? <Btn label={label} raw={label.includes('₹')} onPress={press} testID="j20-go" /> : null}
          {off ? <Btn kind="ghost" icon="chat" label="Message us" to="H04-Chat" /> : null}
          {days && feeText ? (
            <Row gap={6} style={{ justifyContent: 'center' }}>
              <Icon n="shield" size={16} color={C.good} />
              <Txt style={{ flexShrink: 1, fontSize: 13, fontWeight: '700', color: C.good }}>{t('No suitable offer in {days} days? {fee} comes back to you.', { days, fee: feeText })}</Txt>
            </Row>
          ) : null}
        </Foot>
      }
      over={sheet ? <Sheets name={name} pay={pay} profileId={profileId} jobId={jobId} selfieDone={home.data?.steps.selfie === 'done'} feeText={feeText} days={days} /> : null}
    >
      <Body gap={14}>
        {pay.error ? <ErrorBox words={say(pay.error)} onRetry={pay.retry} /> : null}
        {stage === 'code' ? <LinkCode pay={pay} typed={code} setTyped={setCode} /> : null}
        {pay.loading ? <Loading rows={3} /> : null}
        {job ? (
          <>
            <View style={{ borderRadius: 22, overflow: 'hidden' }}>
              <Photo work={job.trade || job.roleTitle} width="100%" height={200} radius={22} />
              <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, top: 0, padding: 14, justifyContent: 'space-between', backgroundImage: 'linear-gradient(180deg, rgba(4,13,48,.5), rgba(4,13,48,0) 40%, rgba(4,13,48,.9))' }}>
                <Txt style={{ color: C.white, fontSize: 13, fontWeight: '700' }}>You are applying for</Txt>
                <View>
                  <Txt v="h1" style={{ color: C.white }}>
                    {titleOf(job)}
                  </Txt>
                  <Txt raw style={{ color: C.white, fontWeight: '800', fontSize: 18 }}>
                    {rangeOf(job)}
                  </Txt>
                </View>
              </View>
            </View>
            <FactGrid
              big
              cols={2}
              facts={[
                { n: 'pin', text: whereOf(job), raw: true },
                ...(hoursWords(job.workingHours) ? [{ n: 'clock' as const, text: hoursWords(job.workingHours) ?? '', raw: true }] : []),
                ...(shiftWords(job.shift) ? [{ n: 'sun' as const, text: shiftWords(job.shift) ?? '', raw: true }] : []),
                ...(job.extras.length ? [{ n: 'gift' as const, text: job.extras.map(extraWords).join(', '), raw: true }] : []),
              ]}
            />
          </>
        ) : null}
        {stage === 'waiting_for_work' ? <Note icon="clock">Our team adds your new work first. Nothing is paid before that.</Note> : null}
        {stage === 'checking' ? <Note tone="warn">Do not pay again.</Note> : null}
        <Steps />
      </Body>
    </Screen>
  );
}

function Sheets({ name, pay, profileId, jobId, selfieDone, feeText, days }: { name: ScreenName; pay: SeekerPay; profileId: string; jobId: string | undefined; selfieDone: boolean; feeText: string; days: number | null }) {
  const close = () => back('J20-Pay499');
  if (name === 'J20b-PayPopup') return <PaySheet pay={pay} profileId={profileId} jobId={jobId} feeText={feeText} days={days} close={close} />;
  if (name === 'J20c-NoMoneyBack') return <RulesSheet pay={pay} feeText={feeText} close={close} />;
  return <TermsSheet pay={pay} profileId={profileId} jobId={jobId} selfieDone={selfieDone} feeText={feeText} days={days} close={close} full={name === 'J20e-ConsentForm'} />;
}

function Point({ icon, tone, title, children }: { icon: IconName; tone: 'good' | 'warn' | 'sky'; title: string; children: string }) {
  return (
    <Row gap={12} style={{ alignItems: 'flex-start' }}>
      <Tile n={icon} tone={tone} size={40} />
      <View style={{ flex: 1 }}>
        <Txt v="b">{title}</Txt>
        <Txt v="small">{children}</Txt>
      </View>
    </Row>
  );
}

function TermsSheet({ pay, profileId, jobId, selfieDone, feeText, days, close, full: first }: { pay: SeekerPay; profileId: string; jobId: string | undefined; selfieDone: boolean; feeText: string; days: number | null; close: () => void; full: boolean }) {
  const [full, setFull] = useState(first);
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [terms, setTerms] = useState(false);
  const [tried, setTried] = useState(false);
  const needed = pay.toTick.filter((x) => x.required);
  const ready = terms && needed.every((x) => ticks[x.purpose]) && pay.terms.data !== null && pay.stage !== null && pay.stage !== 'code';
  const goOn = async () => {
    if (!ready) {
      setTried(true);
      return;
    }
    if (pay.toTick.length) {
      const out = await pay.agree.run(pay.toTick.filter((x) => ticks[x.purpose]).map((x) => x.purpose));
      if (!out.ok) {
        if (out.problem) toast(say(out.problem), true);
        return;
      }
    }
    agreeTerms(profileId);
    replace(selfieDone ? 'J20b-PayPopup' : 'J25-Selfie', { job: jobId });
  };
  const doc = pay.terms.data;
  if (full) {
    return (
      <Sheet open onClose={() => setFull(false)} title="Consent form" foot={<Btn label="Back to agree" onPress={() => setFull(false)} />}>
        {pay.terms.error ? <ErrorBox words={say(pay.terms.error)} onRetry={pay.terms.retry} /> : null}
        {pay.terms.loading ? <Loading rows={4} /> : null}
        {doc?.draft ? <Txt style={{ color: C.warn, fontWeight: '700', fontSize: 13 }}>Draft wording, to be checked by a lawyer</Txt> : null}
        {doc?.english ? <Txt v="small">This text is in English.</Txt> : null}
        {doc ? (
          <Txt raw style={{ fontSize: 15, lineHeight: 1.5 }}>
            {htmlToText(doc.html)}
          </Txt>
        ) : null}
      </Sheet>
    );
  }
  return (
    <Sheet open onClose={close} title="Before you pay" foot={<Btn label={ready ? 'Go to payment' : 'Tick to go on'} kind={ready ? 'primary' : 'wait'} busy={pay.agree.pending} onPress={() => void goOn()} testID="j20d-go" />}>
      {days && feeText ? (
        <Point icon="refresh" tone="good" title="Money back">
          {t('No suitable offer in {days} days? {fee} comes back to you.', { days, fee: feeText })}
        </Point>
      ) : null}
      <Point icon="chat" tone="warn" title="Please reply to us">
        No reply for a day is a hit. 3 hits switch off your profile. Saying no is not a hit.
      </Point>
      <Point icon="info" tone="sky" title="The business decides">
        Laboura does not promise a job.
      </Point>
      <Card kind="tint" row gap={10} onPress={() => setFull(true)} testID="j20d-full">
        <Icon n="doc" size={20} color={C.royal} />
        <Txt style={{ flex: 1, fontWeight: '800', color: C.royal }}>Read the full consent form</Txt>
        <Icon n="chev" size={18} color={C.royal} />
      </Card>
      {pay.terms.error ? <ErrorBox words={say(pay.terms.error)} onRetry={pay.terms.retry} /> : null}
      {pay.toTick.map((x) => (
        <Tick key={x.purpose} framed on={ticks[x.purpose] === true} onChange={(v) => setTicks((old) => ({ ...old, [x.purpose]: v }))} title={x.title} sub={x.description} miss={tried && x.required && !ticks[x.purpose]} testID={`tick-${x.purpose}`} />
      ))}
      <Tick framed on={terms} onChange={setTerms} title="I have read and agree" sub="To the terms and the money back rules" miss={tried && !terms} testID="tick-terms" />
    </Sheet>
  );
}

function PaySheet({ pay, profileId, jobId, feeText, days, close }: { pay: SeekerPay; profileId: string; jobId: string | undefined; feeText: string; days: number | null; close: () => void }) {
  const ask = async (open: boolean) => {
    const out = await pay.askToPay.run();
    if (out.ok) go('J21-PayScan', { job: jobId, ...(open ? { open: 'upi' } : {}) });
    else if (out.problem) toast(say(out.problem), true);
  };
  const points = [
    'Apply to as many jobs as you want',
    'Nothing more to pay when you get the job',
    ...(days && feeText ? [t('No suitable offer in {days} days? {fee} comes back to you.', { days, fee: feeText })] : []),
  ];
  const ready = pay.payOn && pay.stage === 'pay' && hasAgreed(profileId);
  return (
    <Sheet
      open
      onClose={close}
      foot={
        ready ? (
          <>
            <Btn label="Pay with UPI app" busy={pay.askToPay.pending} onPress={() => void ask(true)} testID="j20b-upi" />
            <Btn label="Show QR code instead" kind="ghost" icon="qr" disabled={pay.askToPay.pending} onPress={() => void ask(false)} testID="j20b-qr" />
          </>
        ) : pay.payOffWords ? (
          <Note tone="warn">{say(pay.payOffWords)}</Note>
        ) : pay.stage === 'pay' || pay.stage === 'permission' || pay.stage === 'selfie' ? (
          <Btn label="Read the terms first" onPress={() => replace('J20d-BeforeYouPay', { job: jobId })} />
        ) : pay.stage ? (
          <Btn label="Continue" onPress={() => replace(nextPage(pay, profileId) ?? 'J20-Pay499', { job: jobId })} />
        ) : (
          <Loading rows={1} />
        )
      }
    >
      <Row gap={12}>
        <Txt raw style={{ fontSize: 44, fontWeight: '800', color: C.royal, letterSpacing: -1.5, lineHeight: 1.2 }}>
          {feeText}
        </Txt>
        <Txt v="b" style={{ flex: 1 }}>
          Pay one time
        </Txt>
      </Row>
      <Stack gap={8} style={{ padding: 14, borderRadius: 16, backgroundColor: C.goodBg }}>
        {points.map((p) => (
          <Row key={p} gap={10} style={{ alignItems: 'flex-start' }}>
            <Icon n="check" size={18} color={C.good} />
            <Txt style={{ flex: 1, fontSize: 14.5, fontWeight: '800', color: C.goodInk }}>{p}</Txt>
          </Row>
        ))}
      </Stack>
      <Tap to="J20c-NoMoneyBack" params={{ job: jobId }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: '#EBCB93', backgroundColor: C.warnBg }}>
        <Txt style={{ flex: 1, fontWeight: '800', color: C.warnInk }}>When is money not given back?</Txt>
        <Icon n="chev" size={18} color={C.warnInk} />
      </Tap>
      {pay.askToPay.error ? <ErrorBox words={say(pay.askToPay.error)} /> : null}
      <TextBtn label="Terms & Conditions" to="H07-Terms" />
    </Sheet>
  );
}

function RulesSheet({ pay, feeText, close }: { pay: SeekerPay; feeText: string; close: () => void }) {
  const r = pay.rules.data;
  const offer = r
    ? [
        r.works.length ? t('A fixed interview for your work: {works}', { works: r.works.map((w) => t(w)).join(', ') }) : null,
        r.withinKm ? t('Within {km} km', { km: r.withinKm }) : null,
        shiftWords(r.shift),
        r.payFromPaise ? t('At least {pay} a month', { pay: amount(r.payFromPaise) }) : null,
      ]
        .filter(Boolean)
        .join(', ')
    : null;
  return (
    <Sheet open onClose={close} title="When is money not given back?" foot={<TextBtn label="Read full terms" to="H07-Terms" />}>
      {r && feeText ? (
        <Point icon="refresh" tone="good" title="Money back">
          {t('No suitable offer in {days} days? {fee} comes back to you.', { days: r.days, fee: feeText })}
        </Point>
      ) : null}
      {offer ? (
        <Row gap={12} style={{ alignItems: 'flex-start' }}>
          <Tile n="bag" size={40} />
          <View style={{ flex: 1 }}>
            <Txt v="b">Suitable offer</Txt>
            <Txt v="small" raw>
              {offer}
            </Txt>
          </View>
        </Row>
      ) : null}
      {pay.terms.error ? <ErrorBox words={say(pay.terms.error)} onRetry={pay.terms.retry} /> : null}
      {pay.terms.loading ? <Loading rows={3} /> : null}
      {pay.terms.data?.summary.map((line) => (
        <Row key={line} gap={10} style={{ alignItems: 'flex-start' }}>
          <Icon n="warn" size={16} color={C.warn} />
          <Txt raw v="small" style={{ flex: 1 }}>
            {line}
          </Txt>
        </Row>
      ))}
    </Sheet>
  );
}
