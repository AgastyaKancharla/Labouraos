import { useEffect, useRef, type ReactNode } from 'react';
import { View } from 'react-native';
import { useAuth } from '@/auth/AuthProvider';
import { useI18n } from '@/i18n';
import { setBlueLanguage } from '../i18n';
import { FontsContext } from '../ui/context';
import { ToastHost } from '../ui/feedback';
import { BluePush } from './BluePush';
import { forgetDrafts } from './drafts';

/** Around every page of the blue app: its language, its fonts, toasts and phone notifications. */
export function BlueApp({ indianFonts, children }: { indianFonts: boolean; children: ReactNode }) {
  const { language } = useI18n();
  const { account, status, signedOutReason } = useAuth();
  // Before anything under it is drawn.
  setBlueLanguage(language);
  const who = useRef<string | null>(null);
  const id = account?.id ?? null;
  useEffect(() => {
    const gone = status === 'signed_out' && signedOutReason !== null && signedOutReason !== 'expired';
    if (gone || (id && who.current && who.current !== id)) forgetDrafts();
    if (id) who.current = id;
  }, [id, status, signedOutReason]);
  return (
    <FontsContext.Provider value={indianFonts}>
      <View style={{ flex: 1 }}>
        {children}
        <ToastHost />
        <BluePush />
      </View>
    </FontsContext.Provider>
  );
}
