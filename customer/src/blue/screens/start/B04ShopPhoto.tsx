import { useRef, useState } from 'react';
import { Image, Linking, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { preparePhoto } from '@/verify/photo';
import { say } from '../../data/core';
import { useShopCheck } from '../../data/useShopCheck';
import { go, reset } from '../../nav';
import { useSignUpDraft } from '../../state/drafts';
import { useProfile } from '../../state/session';
import { images } from '../../images';
import { C, G } from '../../theme';
import { Btn, Icon, TextBtn, Txt, useFit, Wrong } from '../../ui';
import { Wiz } from './parts';
import { keepShopPhoto, shopPhoto } from './shopPhoto';

/** B04: one live photo of the front, from the camera only. In the sign-up it goes with the profile on the next page. */
export default function B04ShopPhoto() {
  const fit = useFit();
  const { draft, patch } = useSignUpDraft('business');
  const { id } = useProfile('business');
  const shop = useShopCheck(id ?? '');
  // A business that is already with us: the photo goes at once.
  const existing = Boolean(id);
  const [permission, ask] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const uri = shopPhoto()?.uri && draft.photoUri ? draft.photoUri : null;
  const done = () => (existing ? reset('B10-Home') : go('B06-Ready'));

  const take = async () => {
    setFailed(false);
    if (!open) {
      const now = permission?.granted ? permission : await ask();
      if (now.granted) setOpen(true);
      else if (!now.canAskAgain) void Linking.openSettings();
      return;
    }
    if (!camera.current || !ready) return;
    try {
      const shot = await camera.current.takePictureAsync({ quality: 0.9, exif: false, shutterSound: false });
      const photo = await preparePhoto(shot.uri, 'card');
      keepShopPhoto(photo);
      patch({ photoUri: photo.uri });
      setOpen(false);
      setReady(false);
    } catch {
      setFailed(true);
    }
  };
  const next = async () => {
    const photo = shopPhoto();
    if (!existing || !photo) return done();
    const out = await shop.sendPhoto.run(photo, { noPlace: true });
    if (out.ok) {
      keepShopPhoto(null);
      done();
    }
  };
  const height = [280, 220, 180, 140][fit]!;

  return (
    <Wiz
      head={{ step: existing ? undefined : 4, name: 'Photo', title: 'Show your place', sub: 'Stand outside. Show the door and the name board', shape: 'cam', back: 'B03-Location' }}
      foot={
        uri && !open ? (
          <>
            <Btn label="Continue" busy={shop.sendPhoto.pending} onPress={() => void next()} testID="b04-continue" />
            <TextBtn label="Take again" onPress={() => void take()} />
          </>
        ) : (
          <>
            <Btn icon="camera" label="Take photo" onPress={() => void take()} testID="b04-take" />
            <TextBtn label="Do it later" onPress={done} testID="b04-later" />
          </>
        )
      }
    >
      <View style={{ height, borderRadius: 20, overflow: 'hidden', backgroundImage: G.cardb, alignItems: 'center', justifyContent: 'center' }}>
        {open ? (
          <CameraView ref={camera} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} facing="back" onCameraReady={() => setReady(true)} onMountError={() => setFailed(true)} />
        ) : uri ? (
          <Image source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
        ) : (
          <Image source={images.pics['glass-shop']} style={{ width: 90, height: 90 }} resizeMode="contain" />
        )}
      </View>
      {permission && !permission.granted && !permission.canAskAgain ? <Wrong>The camera is off for this app. Switch it on in your phone settings.</Wrong> : null}
      {failed ? <Wrong>The photo could not be taken. Try again.</Wrong> : null}
      {shop.sendPhoto.error ? <Wrong raw>{say(shop.sendPhoto.error)}</Wrong> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 13 }}>
        <Icon n="shield" size={22} color={C.good} />
        <View style={{ flex: 1 }}>
          <Txt v="b">This goes on your card</Txt>
          <Txt v="small">People trust a real place.</Txt>
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 13 }}>
        <Icon n="sun" size={22} color={C.royal} />
        <View style={{ flex: 1 }}>
          <Txt v="b">Take it in daylight</Txt>
          <Txt v="small">The name board should be easy to read.</Txt>
        </View>
      </View>
    </Wiz>
  );
}
