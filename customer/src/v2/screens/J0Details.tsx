import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { useNav, useParams } from '../nav';
import { Between, Btn, Card, Col, Header, Input, List, Note, Pill, Row, Screen, Seg, Txt } from '../ui';

/**
 * "We have your details" (owner's gap list, 25 Dec 2026, no. 3): a person or a business the Laboura team already
 * registered on a call checks what was written down, corrects it, and answers only what is missing. It is not in
 * the design prototype. Sample data only.
 *
 * It opens only when the sign-in rules allow it (`mayShowCallRecord` in signIn.ts): after the number is proven by
 * a code, or after the team confirmed on a call that it is them. Today both are off (owner, 25 Dec 2026: number
 * entry for now, OTP later), so no sign-in leads here; the screen is in the list of all screens. Until the number
 * is proven nothing about the record may be shown, not even that there is one.
 */

interface Detail {
  k: string;
  v: string;
}

interface Missing {
  k: string;
  options: readonly string[];
}

interface Person {
  hello: string;
  told: string;
  details: readonly Detail[];
  missing: readonly Missing[];
  /** The sign-up screen and step that asks for the permissions, which a call can't give. */
  next: { screen: 'J1Register' | 'B1Register'; step: string };
  /** The first step of the empty form, for someone these details don't belong to. */
  fresh: 'J1Register' | 'B1Register';
}

const JOB_SEEKER: Person = {
  hello: 'Hello Ravi',
  told: 'You told us these on the phone on 18 December. Please check them.',
  details: [
    { k: 'Name', v: 'Ravi Kumar' },
    { k: 'Date of birth', v: '12 March 1996' },
    { k: 'Work', v: 'Cook · 4 years' },
    { k: 'Area', v: 'JP Nagar 8th Phase, Bengaluru' },
    { k: 'Salary you want', v: '₹16,000 to ₹20,000 a month' },
    { k: 'Languages', v: 'Kannada, Hindi' },
  ],
  missing: [
    { k: 'When can you work?', options: ['Day', 'Night', 'Any shift'] },
    { k: 'When can you start?', options: ['Now', 'In 1 week', 'In 1 month'] },
  ],
  next: { screen: 'J1Register', step: '9' },
  fresh: 'J1Register',
};

const BUSINESS: Person = {
  hello: 'Hello Suresh',
  told: 'You told us these on the phone on 18 December. Please check them.',
  details: [
    { k: 'Business', v: 'Sri Sai Tiffins' },
    { k: 'Kind', v: 'Restaurant' },
    { k: 'Your name', v: 'Suresh Gowda · Owner' },
    { k: 'Address', v: '12, 2nd Main, JP Nagar 8th Phase' },
    { k: 'Staff you need', v: '2 cooks' },
    { k: 'Salary', v: '₹15,000 to ₹18,000 a month' },
  ],
  missing: [
    { k: 'Which shift?', options: ['Day', 'Night', 'Any shift'] },
    { k: 'When should they start?', options: ['Now', 'In 1 week', 'In 1 month'] },
  ],
  next: { screen: 'B1Register', step: '4' },
  fresh: 'B1Register',
};

export default function J0Details() {
  const nav = useNav();
  const p = useParams();
  const who = p.who === 'Business' ? BUSINESS : JOB_SEEKER;

  const [values, setValues] = useState<readonly string[]>(() => who.details.map((d) => d.v));
  const [changed, setChanged] = useState<readonly string[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [notMe, setNotMe] = useState(false);

  const left = who.missing.filter((m) => !answers[m.k]).length;

  const startEdit = (i: number) => {
    const row = who.details[i];
    if (!row) return;
    setEditing(row.k);
    setDraft(values[i] ?? '');
  };
  const save = (i: number) => {
    const row = who.details[i];
    const typed = draft.trim();
    if (row && typed && typed !== values[i]) {
      setValues(values.map((v, at) => (at === i ? typed : v)));
      setChanged(changed.includes(row.k) ? changed : changed.concat(row.k));
    }
    setEditing(null);
  };

  if (notMe) {
    return (
      <Screen
        testID="j0-not-me"
        header={<Header back onBack={() => setNotMe(false)} title="These are not yours" />}
        footer={
          <>
            <Btn label="Join as a new person" onPress={() => nav.replace(who.fresh)} testID="j0-fresh" />
            <Btn label="Call Laboura" variant="line" to="X2Help" testID="j0-help" />
          </>
        }
      >
        <Txt v="note" size={16}>
          This number may have belonged to someone else before. We will not show their details again on this phone.
        </Txt>
        <Note tone="info">Join as a new person, or call us and we will sort it out.</Note>
      </Screen>
    );
  }

  return (
    <Screen
      testID="j0-details"
      header={<Header back onBack={() => nav.back()} kicker={who.hello} title="We have your details" />}
      footer={
        <Btn
          label={left > 0 ? `Answer ${left} more to continue` : 'These are right · Continue'}
          disabled={left > 0 || editing !== null}
          onPress={() => nav.go(who.next.screen, { step: who.next.step })}
          testID="j0-next"
        />
      }
    >
      <Txt v="note" size={16}>{who.told}</Txt>
      <List>
        {who.details.map((d, i) => (
          <Col key={d.k} gap={8} style={[st.row, i === who.details.length - 1 ? st.last : null]}>
            <Between gap={10}>
              <Col grow gap={2}>
                <Txt v="tiny" muted>{d.k}</Txt>
                {editing === d.k ? null : <Txt v="small" w={700} testID={`j0-value-${i}`}>{values[i]}</Txt>}
              </Col>
              {editing === d.k ? null : (
                <Row gap={8}>
                  {changed.includes(d.k) ? <Pill tone="green">Changed</Pill> : null}
                  <Txt v="link" onPress={() => startEdit(i)} testID={`j0-change-${i}`} style={st.change}>Change</Txt>
                </Row>
              )}
            </Between>
            {editing === d.k ? (
              <>
                <Input value={draft} onChangeText={setDraft} placeholder={d.k} testID="j0-edit" />
                <Btn label="Save" size="sm" onPress={() => save(i)} testID="j0-save" />
              </>
            ) : null}
          </Col>
        ))}
      </List>
      <Card variant="focus" gap={10}>
        <Pill tone={left > 0 ? 'orange' : 'green'}>{left > 0 ? 'Only these are missing' : 'Nothing is missing'}</Pill>
        {who.missing.map((m) => (
          <Col key={m.k} gap={6}>
            <Txt v="lbl">{m.k}</Txt>
            <Seg options={m.options} value={answers[m.k] ?? ''} onChange={(next) => setAnswers({ ...answers, [m.k]: next })} />
          </Col>
        ))}
      </Card>
      <Txt v="tiny" muted center>Next, we ask your permission to use these details. You can say no.</Txt>
      <Txt v="link" center onPress={() => setNotMe(true)} testID="j0-not-mine" style={st.change}>These are not my details</Txt>
    </Screen>
  );
}

const st = StyleSheet.create({
  row: { paddingVertical: 12, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: '#E9EEF8' },
  last: { borderBottomWidth: 0 },
  change: { paddingVertical: 8 },
});
