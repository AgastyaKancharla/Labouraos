import { View } from 'react-native';
import { openReceiptPage } from '@/sheet/links';
import { useMe } from '../../data/useMe';
import { useSeeker } from '../../data/useSeeker';
import { day } from '../../i18n/format';
import { t } from '../../i18n';
import { C } from '../../theme';
import { Avatar, Card, Gold, Hero, Icon, Li, Lift, NotYetVerified, Note, Row, Screen, Tag, TextBtn, Txt } from '../../ui';
import { useSignedCopies } from './hooks';
import { Cap, cardSet, Loaded } from './parts';

/** J47: the ID card, what was checked, the signed papers and the hits. */
export default function J47Documents() {
  const me = useMe('job_seeker');
  const seeker = useSeeker(me.profileId);
  const papers = useSignedCopies(me.profileId);
  const home = seeker.home.data;
  const checked = home?.steps.idCheck === 'done';
  const waiting = !checked && (home?.idWaitingForTeamLead || home?.idPartlyVerified);
  const name = seeker.facts.name ?? home?.firstName ?? '';
  const journey = seeker.journey.data;
  const hits = journey?.counts.hits ?? home?.guarantee.hits ?? 0;
  const max = journey?.counts.hitsMax ?? home?.guarantee.maxHits ?? 3;
  return (
    <Screen>
      <Hero title="My Documents" back="J45-Profile" />
      <Lift>
        <Loaded of={[me, seeker.home]}>
          <View style={{ borderRadius: 24, padding: 20, gap: 18, backgroundImage: 'linear-gradient(135deg, #0B4FD8, #2F74F5)', boxShadow: '0px 22px 40px -22px rgba(7,27,77,.8)' }}>
            <Row between>
              <Txt v="b" style={{ color: C.white }}>
                Laboura ID
              </Txt>
              {checked ? <Gold /> : <NotYetVerified />}
            </Row>
            <Row gap={14}>
              <View style={{ backgroundColor: C.white, borderRadius: 18 }}>
                <Avatar name={name || '?'} uri={home?.photoUrl} size={62} square />
              </View>
              <View style={{ flex: 1 }}>
                <Txt v="h2" raw style={{ color: C.white }}>
                  {name}
                </Txt>
                <Txt raw style={{ fontSize: 14, color: C.onBlue }}>
                  {home?.code ?? ''}
                </Txt>
              </View>
            </Row>
          </View>
          <Cap>What we checked</Cap>
          <Card kind="set" style={cardSet}>
            <Li icon="camera" tone={home?.steps.selfie === 'done' ? 'good' : 'warn'} title="Selfie" sub={home?.steps.selfie === 'done' ? 'We have your selfie' : 'Not done yet'} right={home?.steps.selfie === 'done' ? <Tag tone="good" icon="check">Done</Tag> : null} />
            <Li icon="id" tone={checked ? 'good' : 'warn'} title="ID check" sub={checked ? 'We never keep your full Aadhaar number' : waiting ? 'Our team is checking your ID' : 'Not done yet'} right={checked ? <Tag tone="good" icon="check">Checked</Tag> : waiting ? <Tag tone="warn">Checking</Tag> : null} last />
          </Card>
          <Cap>Papers and rules</Cap>
          <Card kind="set" style={cardSet}>
            <Loaded of={[papers]} rows={1}>
              {(papers.data ?? []).map((paper, i) => (
                <Li
                  key={`${paper.kind}-${i}`}
                  icon="doc"
                  title={paper.title}
                  raw
                  sub={paper.signedAt ? day(paper.signedAt) : ''}
                  onPress={paper.copyUrl ? () => void openReceiptPage(paper.copyUrl!) : undefined}
                  right={paper.copyUrl ? <Icon n="download" size={21} color={C.royal} /> : null}
                />
              ))}
              {papers.data?.length === 0 ? <Li icon="doc" title="Terms" sub={t('Nothing signed yet. You can read them any time.')} to="H07-Terms" testID="j47-terms" /> : null}
            </Loaded>
            <Li icon="flag" tone="warn" title="My hits" sub={t('{n} of {max} used', { n: hits, max })} to="J42-Hits" last testID="j47-hits" />
          </Card>
          <Note icon="lock">Businesses never see your ID card. They see only that you are Verified.</Note>
          {checked ? <TextBtn label="Something wrong? Check my ID again" to="H04-Chat" testID="j47-again" /> : <TextBtn label="Check my ID" to="J25-Selfie" testID="j47-check" />}
        </Loaded>
      </Lift>
    </Screen>
  );
}
