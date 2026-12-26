import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { PIN_PROOF, type MyPermission } from '@/api/types';
import { useI18n } from '@/i18n';
import { plainError } from './jobSeekerForm';
import { permissionReading, withdrawalReading } from '../i18n/reading';
import { Between, Btn, Card, Col, Input, Note, NOTE_FG, Pill, Row, Toggle, Txt } from '../ui';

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
      <Card gap={10}>
        <Txt v="small" muted>We could not load your permissions. Check your internet and try again.</Txt>
        <Btn label="Try again" variant="line" size="sm" onPress={() => void list.refetch()} testID="mp-retry" />
      </Card>
    );
  }
  if (!list.data) return null;
  return (
    <Card gap={14} testID="mp-list">
      <Txt v="h2">My permissions</Txt>
      {list.data.map((p) => {
        const words = permissionReading(p) ?? p;
        const open = asked?.purpose === p.purpose;
        return (
          <Col key={p.purpose} gap={8}>
            <Between gap={12}>
              <Col grow gap={2}>
                <Txt v="small" w={700}>{words.title}</Txt>
                <Txt v="tiny" muted>{words.description}</Txt>
              </Col>
              <Toggle on={p.given} onChange={() => ask(p)} label={words.title} />
            </Between>
            {open ? (
              <Card variant="soft" gap={10} testID={`mp-ask-${p.purpose}`}>
                {p.given ? (
                  <Note tone="warn"><Txt v="note" color={NOTE_FG.warn}>{withdrawalReading(p.withdrawal) ?? p.withdrawal}</Txt></Note>
                ) : (
                  <Txt v="small">You give this permission again. It starts from now.</Txt>
                )}
                <Input label="Your 4-digit PIN" value={pin} onChangeText={(text) => setPin(text.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" maxLength={4} secure testID="mp-pin" />
                {problem ? <Txt v="tiny" color={NOTE_FG.bad} testID="mp-problem">{problem}</Txt> : null}
                <Row gap={10}>
                  <Btn label="Keep as it is" variant="line" size="sm" onPress={() => setAsked(null)} testID="mp-keep" />
                  <Btn label={busy ? 'Saving…' : p.given ? 'Take it back' : 'Give it again'} variant={pin.length === 4 && !busy ? 'primary' : 'dis'} size="sm" onPress={() => void save()} testID="mp-save" />
                </Row>
              </Card>
            ) : null}
          </Col>
        );
      })}
      {list.data.some((p) => p.required && !p.given) ? <Pill tone="orange">Laboura cannot find you a job while one of the first five is off.</Pill> : null}
    </Card>
  );
}
