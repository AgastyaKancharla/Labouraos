import { View } from 'react-native';
import { useLegal } from '../../data/useLegal';
import { useSupport } from '../../data/useSupport';
import { C } from '../../theme';
import { Body, Card, Icon, Row, Screen, Tile, Top, Txt, type IconName } from '../../ui';
import type { ScreenName } from '../../nav';
import { Loaded, useWho } from './parts';

const DOCS: readonly { to: ScreenName; icon: IconName; title: string; sub: string }[] = [
  { to: 'L02-JobTerms', icon: 'user', title: 'Job seeker terms', sub: 'Money, money back, hits, interviews, safety' },
  { to: 'L03-BusinessAgreement', icon: 'shop', title: 'Business agreement', sub: 'Fees, replacement, hiring through Laboura' },
  { to: 'L01-DataNotice', icon: 'shield', title: 'Data notice', sub: 'What we take, why, who sees it, your rights' },
];

/** H07: the three texts, and the main rules as the live terms of this side say them. */
export default function H07Terms() {
  const { role } = useWho();
  const rules = useLegal(role === 'business' ? 'business_agreement' : role === 'referral_partner' ? 'referral_terms' : 'job_seeker_terms');
  const { company, email } = useSupport();
  return (
    <Screen top={<Top title="Terms & Conditions" back="H01-Help" />}>
      <Body gap={14}>
        <Txt v="sub">Everything you agree to with Laboura, in full. Nothing is hidden.</Txt>
        {DOCS.map((doc) => (
          <Card key={doc.to} row to={doc.to} label={doc.title} gap={12} testID={`h07-${doc.to.slice(0, 3)}`}>
            <Tile n={doc.icon} />
            <View style={{ flex: 1 }}>
              <Txt v="b">{doc.title}</Txt>
              <Txt v="small">{doc.sub}</Txt>
            </View>
            <Icon n="chev" size={18} color={C.arrow} />
          </Card>
        ))}
        <Card kind="tint" gap={12}>
          <Txt v="h2" style={{ fontSize: 19 }}>
            The main rules
          </Txt>
          <Loaded of={[rules]}>
            {rules.data?.summary.map((text, i) => (
              <Row key={i} gap={10} style={{ alignItems: 'flex-start' }}>
                <Icon n="check" size={20} color={C.good} />
                <Txt raw style={{ flex: 1, fontSize: 14.5 }}>
                  {text}
                </Txt>
              </Row>
            ))}
          </Loaded>
        </Card>
        {company ? (
          <Txt v="small" raw>
            {[company.legalName, company.cin ? `CIN ${company.cin}` : null, company.registeredOffice, email].filter(Boolean).join('. ')}
          </Txt>
        ) : null}
      </Body>
    </Screen>
  );
}
