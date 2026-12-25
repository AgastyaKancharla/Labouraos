import { useEffect, useState } from 'react';
import { isV2Connected } from '../connected';
import LiveQ1Payment from '../live/LiveQ1Payment';
import { useParams } from '../nav';
import { useV2 } from '../store';
import { Bar, Between, BigIcon, Btn, Card, Col, Header, Li, List, Note, Pill, Screen, Txt, ic } from '../ui';

const STATES = ['Pending', 'Failed', 'Paid'] as const;
type PayState = (typeof STATES)[number];

function startState(value: string | undefined): PayState {
  return STATES.find((state) => state === value) ?? 'Pending';
}

/** The connected build lists the real payments; every other build draws the design Q1Payment (waiting for the bank, failed, paid). No hook here. */
export default function Q1Payment() {
  return isV2Connected() ? <LiveQ1Payment /> : <SampleQ1Payment />;
}

export function SampleQ1Payment() {
  const p = useParams();
  const { s, set } = useV2();
  const [state, setState] = useState<PayState>(() => startState(p.state));

  const biz = p.who === 'Business';
  const amount = biz ? (s.bizPlan === 'flat' ? '₹588.82' : '₹3,540') : '₹499';
  const backTo = biz ? 'B4Candidate' : 'J4Job';

  useEffect(() => {
    if (state !== 'Paid') return;
    if (biz) set({ bizPaid: true });
    else set({ jsPaid: true });
  }, [state, biz, set]);

  return (
    <Screen testID="q1-payment" header={<Header back backTo={backTo} title="Payment" sub="Placement service fee" />}>
      <Card gap={10}>
        <Between>
          <Txt v="small" muted>
            Paying to
          </Txt>
          <Pill tone="green" d={ic.check}>
            Verified company
          </Pill>
        </Between>
        <Txt v="h2">LABOURA PRIVATE LIMITED</Txt>
        <Txt v="tiny" muted>
          CIN U78100KA2026PTC232414 · GST invoice sent on WhatsApp · Office: FFK Tower, Tilak Nagar, Jayanagar, Bengaluru
        </Txt>
        <List>
          <Li
            title="Placement service fee"
            sub={biz ? 'GST added' : 'Paid once · GST included'}
            last
            right={
              <Txt v="money" size={20} testID="q1-amount">
                {amount}
              </Txt>
            }
          />
        </List>
      </Card>

      {state === 'Pending' ? (
        <>
          <BigIcon bg="#FFF8E1" d={ic.clock} color="#8A6A00" />
          <Col gap={8}>
            <Txt v="big" center>
              Waiting for your bank
            </Txt>
            <Txt v="note" center>
              {"Don't pay again. This can take up to 5 minutes. We'll message you on WhatsApp when it's done."}
            </Txt>
          </Col>
          <Bar pct={45} />
          <Btn variant="line" label="Check again" onPress={() => setState('Paid')} testID="q1-check" />
        </>
      ) : null}

      {state === 'Failed' ? (
        <>
          <BigIcon bg="#FDE8E9" d={ic.x} color="#A61D25" />
          <Col gap={8}>
            <Txt v="big" center>
              {"Payment didn't go through"}
            </Txt>
            <Txt v="note" center>
              No money was taken. If your bank shows a debit, it comes back by itself within 5 working days.
            </Txt>
          </Col>
          <Btn label="Try again" onPress={() => setState('Pending')} testID="q1-retry" />
          <Btn variant="line" label="Pay with another UPI app" onPress={() => setState('Pending')} testID="q1-other" />
        </>
      ) : null}

      {state === 'Paid' ? (
        <>
          <BigIcon bg="#E1F5EC" d={ic.check} color="#1C9A6C" />
          <Col gap={8}>
            <Txt v="big" center>{`Paid ${amount}`}</Txt>
            <Txt v="note" center>
              GST invoice LB-R-2612-00123 sent on WhatsApp.
            </Txt>
          </Col>
          <Btn label={biz ? 'Back to the person' : 'Back to the job'} to={backTo} testID="q1-back" />
        </>
      ) : null}

      <Note tone="info">{"Laboura never asks for money outside this screen. Not by phone, not to a person's UPI."}</Note>
    </Screen>
  );
}
