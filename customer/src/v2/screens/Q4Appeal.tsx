import { useState } from 'react';
import { isV2Connected } from '../connected';
import LiveQ4Appeal from '../live/LiveQ4Appeal';
import { Btn, C, Card, Chip, Header, Input, Row, Screen, Step, Txt, soon } from '../ui';

const WHY = ['The shop was closed', 'I told Laboura before', 'The business cancelled', 'I was ill or had an emergency'] as const;

const I_MIC = 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3';
const I_CAMERA = 'M4 8h3l2-3h6l2 3h3v12H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z';

/** Design artboard Q4Appeal: appeal a warning (the form, then the "sent" timeline). */
function SampleQ4Appeal() {
  const [w, setW] = useState<string>('The shop was closed');
  const [sent, setSent] = useState(false);
  const [more, setMore] = useState('I went at 10:50. The shop was closed. I waited 30 minutes.');

  return (
    <Screen testID="q4-appeal" header={<Header back backTo="J7MyJobs" title="Appeal a warning" sub="Warning on 18 Dec · missed interview" />}>
      {sent ? (
        <>
          <Card gap={0}>
            <Step color={C.green} title="Appeal sent" sub="Today, 4:30 pm" />
            <Step color={C.orange} title="Team lead checking" sub="Calls you and the business, checks your location that day" />
            <Step color={C.inputLine} title="Decision" sub="By Tue 22 Dec. If we agree, the warning is removed." last />
          </Card>
          <Btn label="Back to My jobs" to="J7MyJobs" testID="q4-back" />
        </>
      ) : (
        <>
          <Card gap={6}>
            <Txt v="h2">Interview at Mess, Puttenahalli</Txt>
            <Txt v="small" muted>Thu 18 Dec, 11:00 am · we did not see you check in</Txt>
          </Card>
          <Txt v="lbl">Why was it wrong?</Txt>
          {WHY.map((n) => (
            <Chip key={n} label={n} on={w === n} onPress={() => setW(n)} block />
          ))}
          <Input label="Tell us more (or send a voice note)" value={more} onChangeText={setMore} multiline testID="q4-more" />
          <Row gap={8}>
            <Btn label="Voice note" variant="line" size="sm" d={I_MIC} flex onPress={soon} testID="q4-voice" />
            <Btn label="Add photo" variant="line" size="sm" d={I_CAMERA} flex onPress={soon} testID="q4-photo" />
          </Row>
          <Btn label="Send appeal" onPress={() => setSent(true)} testID="q4-send" />
          <Txt v="tiny" muted center>A team lead decides within 2 working days. You can keep using Laboura meanwhile.</Txt>
        </>
      )}
    </Screen>
  );
}

/** The connected build draws the real screen; every other build draws the sample (no hooks here). */
export default function Q4Appeal() {
  return isV2Connected() ? <LiveQ4Appeal /> : <SampleQ4Appeal />;
}
