import { useState } from 'react';
import { View } from 'react-native';
import { useHome } from '../../data/useSeeker';
import { t } from '../../i18n';
import { C } from '../../theme';
import { Body, Btn, Empty, Foot, Icon, Input, Row, Screen, Tap, Top, Txt, type IconName } from '../../ui';
import { useMessageUs, useWho } from './parts';

interface Qa {
  q: string;
  a: string;
}
interface Group {
  title: string;
  icon: IconName;
  items: Qa[];
}

/** The answers follow today's rules. No amount is written here: the app shows it before a payment. */
function groupsFor(business: boolean, days: number | null): Group[] {
  const jobs: Qa[] = business
    ? [
        { q: 'How do I find people?', a: 'Post a vacancy. Then look at the people who applied and who suit it.' },
        { q: 'When do I see a person’s full name and photo?', a: 'After you pay for that person. Phone numbers are never shown.' },
      ]
    : [
        { q: 'How do I apply for a job?', a: 'Open a job and tap Apply. The first time, you pay once and we check your ID.' },
        { q: 'When do I see the business name?', a: 'When your interview is fixed.' },
      ];
  const pay: Qa[] = business
    ? [{ q: 'What do I pay?', a: 'Looking and posting are free. You pay in full before an interview is fixed. You see the amount first.' }]
    : [
        { q: 'What do I pay?', a: 'You pay one time, at your first Apply. You see the amount before you pay. Nothing more to pay when you get the job.' },
        { q: 'When do I get my money back?', a: days ? t('No suitable offer in {n} days after you pay and your ID is checked? You can take your money back.', { n: days }) : 'No suitable offer in time after you pay and your ID is checked? You can take your money back.' },
      ];
  return [
    { title: 'Jobs', icon: 'bag', items: jobs },
    { title: 'Payment', icon: 'rupee', items: pay },
    {
      title: 'Interview',
      icon: 'cal',
      items: business
        ? [{ q: 'A person did not come. What do I do?', a: 'Tell us how the interview went. You can then pick another person.' }]
        : [
            { q: 'What is a hit?', a: 'No reply for a day, or missing an interview without telling us. Saying no is not a hit.' },
            { q: 'I cannot go to my interview', a: 'Open the interview and tell us before the time. Then it is not a missed interview.' },
          ],
    },
    {
      title: 'Account',
      icon: 'user',
      items: [
        { q: 'Can I change my name?', a: 'Yes, until it is checked from your ID. After that, message us.' },
        { q: 'Who can see my phone number?', a: 'No business, job seeker or partner sees it in the app.' },
        { q: 'Does Laboura promise a job?', a: 'No. The business chooses who to hire.' },
      ],
    },
  ];
}

/** H02: quick answers, with a search. */
export default function H02Faq() {
  const { role, profileId } = useWho();
  const home = useHome(role === 'job_seeker' ? profileId : '', 'job_seeker');
  const message = useMessageUs();
  const [words, setWords] = useState('');
  const [open, setOpen] = useState<string | null>('What do I pay?');
  const q = words.trim().toLowerCase();
  const groups = groupsFor(role === 'business', home.data?.guarantee.totalDays ?? null)
    .map((g) => ({ ...g, items: g.items.filter((x) => !q || `${x.q} ${x.a} ${t(x.q)} ${t(x.a)}`.toLowerCase().includes(q)) }))
    .filter((g) => g.items.length > 0);
  return (
    <Screen
      top={<Top title="FAQ" back="H01-Help" />}
      foot={
        <Foot>
          <Btn label="Ask in chat" icon="chat" onPress={() => message()} testID="h02-ask" />
        </Foot>
      }
    >
      <Body gap={18}>
        <Input search icon="search" label="Search your question" placeholder="Search your question" value={words} onChange={setWords} testID="h02-search" />
        {groups.map((group) => (
          <View key={group.title}>
            <Row style={{ marginBottom: 2 }}>
              <Icon n={group.icon} size={20} color={C.royal} />
              <Txt v="h2" style={{ fontSize: 17, color: C.royal }}>
                {group.title}
              </Txt>
            </Row>
            {group.items.map((item) => {
              const on = open === item.q || Boolean(q);
              return (
                <View key={item.q} style={{ borderBottomWidth: 1, borderBottomColor: C.line }}>
                  <Tap onPress={() => setOpen(on ? null : item.q)} style={{ minHeight: 52, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <Txt style={{ flex: 1, fontWeight: '700', fontSize: 15.5 }}>{item.q}</Txt>
                    <View style={{ transform: [{ rotate: on ? '180deg' : '0deg' }] }}>
                      <Icon n="down" size={20} color={on ? C.royal : C.arrow} />
                    </View>
                  </Tap>
                  {on ? (
                    <View style={{ backgroundColor: C.sky, borderRadius: 14, padding: 14, marginBottom: 12 }}>
                      <Txt style={{ fontSize: 14.5, color: '#173067' }}>{item.a}</Txt>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        ))}
        {groups.length === 0 ? <Empty shape="paper" title="Nothing found" sub="Ask us in the chat." /> : null}
      </Body>
    </Screen>
  );
}
