import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { isApiError } from '@/api/errors';
import { shopCheckKey, type ShopCheck } from '@/api/shopCheck';
import { useI18n } from '@/i18n';
import { LiveCapture } from '@/verify/LiveCapture';
import { t2 } from '../i18n';
import type { PicName } from '../pictures';
import { Btn, C, Chip, Col, Grid, Input, Note, NOTE_FG, Seg, Txt } from '../ui';
import { plainError } from './jobSeekerForm';

/**
 * One proof of the business (owner, 28 Dec 2026): he picks the paper he has, then types its number or takes a live photo of
 * it. Only Laboura's team sees it. With no paper at all, Laboura calls.
 */
interface Paper { kind: string; label: string; hint: string; pic: PicName; example: string }
const PAPERS: readonly Paper[] = [
  { kind: 'fssai', label: 'FSSAI (food)', hint: '14 digits', pic: 'restaurant', example: '11223344556677' },
  { kind: 'gst', label: 'GST number', hint: '15 letters and digits', pic: 'receipt', example: '29ABCDE1234F1Z5' },
  { kind: 'shop_licence', label: 'Shop licence', hint: 'The number on the certificate of the labour department', pic: 'shop', example: '' },
  { kind: 'trade_licence', label: 'Trade licence', hint: 'The number on the licence of the city office (BBMP)', pic: 'document', example: '' },
  { kind: 'udyam', label: 'Udyam (MSME)', hint: 'UDYAM-KR-00-0000000', pic: 'factory', example: 'UDYAM-KR-03-0012345' },
  { kind: 'drug_licence', label: 'Drug licence', hint: 'The number on the licence', pic: 'pill', example: '' },
  { kind: 'kpme', label: 'KPME (hospital or clinic)', hint: 'The number on the certificate', pic: 'hospital', example: '' },
  { kind: 'excise', label: 'Excise licence', hint: 'The number on the licence', pic: 'box', example: '' },
  { kind: 'psara', label: 'PSARA (security agency)', hint: 'The number on the licence', pic: 'guard', example: '' },
  { kind: 'contract_labour', label: 'Contract labour licence', hint: 'The number on the licence', pic: 'team', example: '' },
  { kind: 'factory_licence', label: 'Factory licence', hint: 'The number on the licence', pic: 'factory', example: '' },
  { kind: 'peso', label: 'PESO (petrol pump)', hint: 'The number on the licence', pic: 'car', example: '' },
];
const FIRST = 4;
const WAYS = ['Type the number', 'Take a photo'] as const;

/** The name of a paper, for "Done" lines. */
export function paperName(kind: string): string {
  return t2(PAPERS.find((p) => p.kind === kind)?.label ?? 'Business proof');
}

export function ProofSteps({ profileId, data }: { profileId: string; data: ShopCheck }) {
  const api = useCustomerApi();
  const client = useQueryClient();
  const { t } = useI18n();
  const [kind, setKind] = useState('');
  const [all, setAll] = useState(false);
  const [way, setWay] = useState<string>(WAYS[0]);
  const [number, setNumber] = useState('');
  const [tries, setTries] = useState(0);
  const save = (next: ShopCheck) => {
    client.setQueryData(shopCheckKey(profileId), next);
    void client.invalidateQueries({ queryKey: ['meeting-plans', profileId] });
  };
  const send = useMutation({ mutationFn: (given: Parameters<typeof api.sendShopProof>[2]) => api.sendShopProof(profileId, kind, given), onSuccess: save });
  const call = useMutation({ mutationFn: () => api.askShopCall(profileId), onSuccess: save });
  const offered = PAPERS.filter((p) => data.proofKinds?.includes(p.kind));
  const shown = all ? offered : offered.slice(0, FIRST);
  const paper = offered.find((p) => p.kind === kind) ?? null;
  const wrong = isApiError(send.error) && send.error.code === 'VALIDATION_FAILED';
  const problem = wrong ? t2('This number is not right. Check it and type it again.') : send.error ? plainError(t, send.error) : call.error ? plainError(t, call.error) : null;
  return (
    <Col gap={14}>
      <Txt v="h2">Which paper do you have?</Txt>
      <Txt v="small" muted>One is enough. Only our team sees it, never a job seeker.</Txt>
      <Grid cols={2} gap={8}>
        {shown.map((p) => (
          <Chip key={p.kind} label={p.label} pic={p.pic} block half on={kind === p.kind} onPress={() => { setKind(p.kind); setNumber(''); send.reset(); }} style={{ minHeight: 60 }} />
        ))}
      </Grid>
      {all || offered.length <= FIRST ? null : <Btn label="Other papers" variant="line" size="sm" onPress={() => setAll(true)} testID="proof-more" />}
      {paper ? (
        <>
          <Seg options={WAYS} value={way} onChange={setWay} />
          {way === WAYS[0] ? (
            <>
              <Input label={paper.label} placeholder={paper.example || undefined} value={number} onChangeText={(text) => setNumber(text.toUpperCase().slice(0, 40))} bad={number.trim().length < 4 && tries} testID="proof-number" />
              <Txt v="tiny" muted>{paper.hint}</Txt>
              <Btn label={send.isPending ? 'Saving…' : 'Save'} disabled={send.isPending} onPress={() => (number.trim().length < 4 ? setTries((n) => n + 1) : send.mutate({ number: number.trim() }))} testID="proof-save" />
            </>
          ) : (
            <LiveCapture kind="card" tips={t2('Hold the paper flat in good light, so the number can be read.')} takeLabel={t('owner.take')} savingLabel={t('owner.saving')} onCapture={async (photo) => { await send.mutateAsync({ photo }).catch(() => undefined); return 'retry'; }} testID="proof-photo" />
          )}
        </>
      ) : null}
      {problem ? <Note tone="bad"><Txt v="note" color={NOTE_FG.bad} testID="proof-problem">{problem}</Txt></Note> : null}
      {data.state === 'proof' ? (
        <>
          <Btn label={call.isPending ? 'Sending…' : 'I have none of these. Call me'} variant="ghost" disabled={call.isPending || send.isPending} onPress={() => call.mutate()} testID="proof-none" />
          <Txt v="tiny" muted center color={C.grey}>Our team calls you and helps you.</Txt>
        </>
      ) : <Txt v="small" muted>No paper? Take the shop photo first. Then our team can call you.</Txt>}
    </Col>
  );
}
