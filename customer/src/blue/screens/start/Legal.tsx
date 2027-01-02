import { useState } from 'react';
import { View } from 'react-native';
import { say } from '../../data/core';
import { useLegal, type LegalKey } from '../../data/useLegal';
import { useScreenName } from '../../nav';
import { useSession } from '../../state/session';
import { C } from '../../theme';
import { Body, Btn, Empty, ErrorBox, Icon, Loading, Note, Screen, Tap, Top, Txt } from '../../ui';
import { legalParts, type Part } from './legalParts';

const PAGES = {
  'L01-DataNotice': ['data_notice', 'Data notice'],
  'L02-JobTerms': ['job_seeker_terms', 'Job seeker terms'],
  'L03-BusinessAgreement': ['business_agreement', 'Business agreement'],
} as const satisfies Record<string, readonly [LegalKey, string]>;

function Section({ part, open, toggle }: { part: Part; open: boolean; toggle: () => void }) {
  return (
    <View style={{ borderWidth: 1, borderColor: C.line, borderRadius: 16, overflow: 'hidden' }}>
      <Tap onPress={toggle} label={part.title} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 58, paddingHorizontal: 14, paddingVertical: 10 }}>
        <Txt raw v="b" style={{ flex: 1 }}>
          {part.title}
        </Txt>
        <Icon n={open ? 'down' : 'chev'} size={18} color={C.arrow} />
      </Tap>
      {open ? (
        <Txt raw style={{ fontSize: 14.5, lineHeight: 1.55, paddingHorizontal: 14, paddingBottom: 14 }}>
          {part.body}
        </Txt>
      ) : null}
    </View>
  );
}

/** L01, L02, L03: the server's own text. The app writes none of it. */
export default function Legal() {
  const name = useScreenName() as keyof typeof PAGES | null;
  const page = name && name in PAGES ? name : 'L02-JobTerms';
  const [key, title] = PAGES[page];
  const { status } = useSession();
  const own = useLegal(key);
  // With no notice of its own, the privacy part is in the terms that are in force.
  const instead = page === 'L01-DataNotice' && !own.available;
  const terms = useLegal('job_seeker_terms', { wanted: instead });
  const load = instead ? terms : own;
  const text = load.data;
  const [open, setOpen] = useState(0);
  const parts = text ? legalParts(text.html) : [];

  return (
    <Screen top={<Top title={title} back="H07-Terms" right={status === 'signed_in' ? { n: 'help', label: 'Message us', to: 'H04-Chat' } : undefined} />} testID="legal">
      <Body gap={12}>
        {load.loading ? <Loading rows={4} /> : null}
        {load.error ? <ErrorBox words={say(load.error)} onRetry={load.retry} /> : null}
        {!load.available ? <Empty shape="paper" title="We cannot show this here yet" action={<Btn icon="chat" label="Message us" to="H03-Contact" />} /> : null}
        {text ? (
          <>
            {instead ? <Note tone="info">Our data notice is a part of the terms below.</Note> : null}
            <Txt raw v="h2">
              {text.title}
            </Txt>
            <Txt raw v="small">
              {text.version}
            </Txt>
            {text.draft ? <Note tone="warn">A lawyer still has to check these words. Other languages come after that.</Note> : null}
            {text.english ? <Note tone="info">This text is in English.</Note> : null}
            {text.summary.length ? (
              <View style={{ gap: 8, padding: 16, borderRadius: 18, backgroundColor: C.sky }}>
                <Txt v="h3">In short</Txt>
                {text.summary.map((line) => (
                  <Txt raw key={line} style={{ fontSize: 14.5 }}>
                    {`•  ${line}`}
                  </Txt>
                ))}
              </View>
            ) : null}
            {parts.map((part, i) =>
              part.title ? (
                <Section key={i} part={part} open={open === i} toggle={() => setOpen(open === i ? -1 : i)} />
              ) : (
                <Txt raw key={i} style={{ fontSize: 14.5, lineHeight: 1.55 }}>
                  {part.body}
                </Txt>
              ),
            )}
          </>
        ) : null}
      </Body>
    </Screen>
  );
}
