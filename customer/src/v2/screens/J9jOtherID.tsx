import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useNav } from '../nav';
import { B, Btn, C, Header, Icon, Input, Li, List, Pill, Screen, Seg, Tile, Txt } from '../ui';

/**
 * ID check without Aadhaar (design artboard J9j_OtherID): PAN card, driving licence or voter ID.
 * The camera view is a placeholder box: this sample screen opens no camera and sends nothing.
 */

const KINDS = ['PAN card', 'Driving licence', 'Voter ID'] as const;

/** The dark colour of a camera view. */
const CAMERA = '#0B1E4A';

const CARD_ICON = 'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM8.5 9a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM13 10h5M13 13h4M5 16h7';

export default function J9jOtherID() {
  const nav = useNav();
  const [kind, setKind] = useState<string>(KINDS[0]);
  const [idNumber, setIdNumber] = useState('');

  return (
    <Screen
      testID="j9j-other-id"
      header={
        <Header
          back
          kicker="Step 2 of 2"
          title="Use another ID"
          progress={70}
          right={
            <Txt v="tiny" w={600} color={C.white} onPress={() => nav.open('X2Help')}>
              Need help?
            </Txt>
          }
        />
      }
      footer={<Btn label="Take the photo and send" onPress={() => nav.open('J9g_TeamLead')} testID="j9j-send" />}
    >
      <Txt v="lbl">Which ID do you have?</Txt>
      <Seg options={KINDS} value={kind} onChange={setKind} />
      <View style={styles.camera} accessible accessibilityRole="image" accessibilityLabel={`Camera view. Take a photo of the front of your ${kind}`}>
        <View style={styles.frame}>
          <Icon d={CARD_ICON} size={70} color="rgba(255,255,255,0.5)" sw={1.3} />
        </View>
        <View style={styles.onCamera}>
          <Pill tone="white">{`Take a photo of the front of your ${kind}`}</Pill>
        </View>
      </View>
      <Input label="Type the number on the card" value={idNumber} onChangeText={setIdNumber} placeholder={kind === 'PAN card' ? 'ABCDE1234F' : 'Number on the card'} testID="j9j-number" />
      <List>
        <Li left={<Tile small tone="blue">1</Tile>}>
          <Txt v="small">
            Only a photo of the card. <B>No selfie with the card</B>, your selfie is already taken.
          </Txt>
        </Li>
        <Li left={<Tile small tone="blue">2</Tile>}>
          <Txt v="small">A Laboura team lead matches the card with your selfie. Usually the same day.</Txt>
        </Li>
        <Li last left={<Tile small tone="green">3</Tile>}>
          <Txt v="small">We keep only the ID type and last 4 digits. The photo is deleted after the check.</Txt>
        </Li>
      </List>
    </Screen>
  );
}

const styles = StyleSheet.create({
  camera: { height: 210, borderRadius: 22, backgroundColor: CAMERA, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  frame: { width: '84%', maxWidth: 280, height: 160, borderWidth: 3, borderColor: C.white, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  onCamera: { position: 'absolute', left: 10, right: 10, bottom: 10, flexDirection: 'row', justifyContent: 'center' },
});
