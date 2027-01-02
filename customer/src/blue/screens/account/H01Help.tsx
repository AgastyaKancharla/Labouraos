import { View } from 'react-native';
import { useSupport } from '../../data/useSupport';
import { useFlags } from '../../data/useFlags';
import { HOME } from '../../state/session';
import { C } from '../../theme';
import { Card, Grid, Hero, Icon, Li, Lift, Note, Screen, Txt } from '../../ui';
import { cardSet, MenuTile, useWho } from './parts';

/** H01: every way to get help. */
export default function H01Help() {
  const { role } = useWho();
  const { ready } = useFlags();
  const { chat } = useSupport();
  const noChat = ready && !chat;
  return (
    <Screen>
      <Hero title="Help & Support" back={role ? HOME[role] : null} />
      <Lift gap={14}>
        <Card kind="up" row to={noChat ? 'H03-Contact' : 'H04-Chat'} gap={16} label="Message us" style={{ paddingVertical: 20 }} testID="h01-need">
          <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: C.royal, alignItems: 'center', justifyContent: 'center' }}>
            <Icon n="chat" size={30} color={C.white} />
          </View>
          <View style={{ flex: 1 }}>
            <Txt style={{ fontSize: 21, fontWeight: '800' }}>Need Help?</Txt>
            <Txt style={{ fontSize: 15.5, fontWeight: '700', color: C.royal }}>{noChat ? 'Contact Us' : 'Message us'}</Txt>
            {noChat ? null : <Txt v="small">We answer in the app</Txt>}
          </View>
          <Icon n="chev" size={20} color={C.arrow} />
        </Card>
        <Grid cols={2}>
          <MenuTile icon="help" title="FAQ" sub="Quick answers" to="H02-FAQ" testID="h01-faq" />
          <MenuTile icon="phone" tone="navy" title="Contact Us" sub="Message, email, call back" to="H03-Contact" testID="h01-contact" />
          {noChat ? null : <MenuTile icon="chat" tone="good" title="Live Chat" sub="Talk to our team" to="H04-Chat" testID="h01-chat" />}
          <MenuTile icon="warn" tone="bad" title="Raise a Complaint" sub="Tell us a problem" to="H05-Complaint" testID="h01-complaint" />
        </Grid>
        <Card kind="set" style={cardSet}>
          <Li icon="doc" title="Terms & Conditions" to="H07-Terms" testID="h01-terms" />
          <Li icon="lock" title="Privacy Policy" to="H08-Privacy" last testID="h01-privacy" />
        </Card>
        <Note tone="warn" style={{ marginTop: 'auto' }}>
          {'Someone asked you for money? Tell us at once in <b>Raise a Complaint</b>.'}
        </Note>
      </Lift>
    </Screen>
  );
}
