import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { PIN_PROOF, type MyPermission } from '@/api/types';
import { useI18n } from '@/i18n';
import { plainError } from './jobSeekerForm';
import { permissionReading, withdrawalReading } from '../i18n/reading';
import { Between, Btn, Col, Input, Li, List, Note, NOTE_FG, Row, Sec, Toggle, Txt } from '../ui';

/**
 * The six permissions of a job seeker (GET /me/profiles/:id/permissions): each is taken back here as easily as it was
 * given, after the PIN. What taking one back means is said first, in the server's own words.
 */
export function MyPermissions({ profileId }: { profileId: string }) {
  const api = useCustomerApi();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const key = ['my-permissions', profileId];
  const list = useQuery({ queryKey: key, queryFn: () => api.myPermissions(profileId) });
  const [asked, setAsked] = useState<MyPermission | null>(null);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const ask = (permission: MyPermission) => {
    setAsked(permission);
    setPin('');
    setProblem(null);
  };
  const save = async () => {
    if (!asked || pin.length !== 4 || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      queryClient.setQueryData(key, await api.setPermission(profileId, asked.purpose, !asked.given, { requestId: PIN_PROOF, code: pin }));
      setAsked(null);
    } catch (e) {
      setProblem(plainError(t, e));
    } finally {
      setPin('');
      setBusy(false);
    }
  };

  if (list.isError) {
    return (
      <Col gap={10}>
        <Txt v="small" muted>We could not load your permissions. Check your internet and try again.</Txt>
        <Btn label="Try again" variant="line" onPress={() => void list.refetch()} testID="mp-retry" />
      </Col>
    );
  }
  if (!list.data) return null;
  const all = list.data;
  return (
    <Col testID="mp-list">
      <Sec title="My permissions" />
      <List>
      {all.map((p, at) => {
        const words = permissionReading(p) ?? p;
        const open = asked?.purpose === p.purpose;
        return (
          <Li key={p.purpose} last={at === all.length - 1}>
            <Col gap={8}>
            <Between gap={12}>
              <Col grow gap={2}>
                <Txt v="small" w={700}>{words.title}</Txt>
                <Txt v="tiny" muted>{words.description}</Txt>
              </Col>
              <Toggle on={p.given} onChange={() => ask(p)} label={words.title} />
            </Between>
            {open ? (
              <Col gap={10} testID={`mp-ask-${p.purpose}`}>
                {p.given ? (
                  <Note tone="warn"><Txt v="note" color={NOTE_FG.warn}>{withdrawalReading(p.withdrawal) ?? p.withdrawal}</Txt></Note>
                ) : (
                  <Txt v="small">You give this permission again. It starts from now.</Txt>
                )}
                <Input label="Your 4-digit PIN" value={pin} onChangeText={(text) => setPin(text.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" maxLength={4} secure testID="mp-pin" />
                {problem ? <Txt v="tiny" color={NOTE_FG.bad} testID="mp-problem">{problem}</Txt> : null}
                <Row gap={10}>
                  <Btn label="Keep as it is" variant="line" flex onPress={() => setAsked(null)} testID="mp-keep" />
                  <Btn label={busy ? 'Saving…' : p.given ? 'Take it back' : 'Give it again'} variant={pin.length === 4 && !busy ? 'primary' : 'dis'} flex onPress={() => void save()} testID="mp-save" />
                </Row>
              </Col>
            ) : null}
            </Col>
          </Li>
        );
      })}
      </List>
      {all.some((p) => p.required && !p.given) ? (
        <Note tone="warn" style={{ marginTop: 10 }}>
          <Txt v="note" color={NOTE_FG.warn}>Laboura cannot find you a job while one of the first five is off.</Txt>
        </Note>
      ) : null}
    </Col>
  );
}
