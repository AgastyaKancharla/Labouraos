import { useState } from 'react';
import { Platform, View } from 'react-native';
import { apiMode } from '@/api/config';
import { AadhaarScanner } from '@/verify/AadhaarScanner';
import { LiveCapture } from '@/verify/LiveCapture';
import type { PhotoKind } from '@/verify/photo';
import type { PhotoFile } from '@/verify/types';
import { C } from '../../theme';
import { Btn, Icon, Stack, Txt } from '../../ui';

/** The preview in a browser has no camera: a pretend picture or QR code, only with the pretend server. */
const pretend = (): boolean => __DEV__ && Platform.OS === 'web' && apiMode() === 'mock';

function Pretend({ words, take, onTake, busy, testID }: { words: string; take: string; onTake: () => void; busy?: boolean; testID: string }) {
  return (
    <Stack gap={10}>
      <View style={{ height: 240, borderRadius: 20, backgroundColor: C.navy, alignItems: 'center', justifyContent: 'center', gap: 8 }}>
        <Icon n="user" size={72} color="#5E7BC0" />
        <Txt raw style={{ color: C.white }}>
          {words}
        </Txt>
      </View>
      <Btn label={take} busy={busy} onPress={onTake} testID={testID} />
    </Stack>
  );
}

export function Camera({ kind, take, tips, saving, send, testID }: { kind: PhotoKind; take: string; tips: string; saving: string; send: (photo: PhotoFile) => Promise<'done' | 'retry'>; testID: string }) {
  const [busy, setBusy] = useState(false);
  if (pretend())
    return (
      <Pretend
        words="(preview: no camera)"
        take={take}
        busy={busy}
        testID={`${testID}-take`}
        onTake={() => {
          setBusy(true);
          void send({ uri: 'data:image/jpeg;base64,/9j/', name: 'photo.jpg', type: 'image/jpeg' } as PhotoFile).finally(() => setBusy(false));
        }}
      />
    );
  return <LiveCapture kind={kind} tips={tips} takeLabel={take} savingLabel={saving} onCapture={send} testID={testID} />;
}

export function QrCamera({ onText, onCancel }: { onText: (text: string) => void; onCancel: () => void }) {
  if (pretend())
    return (
      <Stack gap={10}>
        <Pretend words="(preview: no camera)" take="Scan Aadhaar QR" onTake={() => onText('pretend-aadhaar-qr')} testID="qr-pretend" />
        <Btn label="Back" kind="ghost" onPress={onCancel} />
      </Stack>
    );
  return <AadhaarScanner onText={onText} onCancel={onCancel} />;
}
