import { useState } from 'react';
import { KeyboardAvoidingView, StyleSheet, View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { createQueryClient } from '@/api/queryClient';
import { AuthProvider } from '@/auth/AuthProvider';
import { useBlueFonts } from '@/blue/fonts';
import { BlueApp } from '@/blue/state/BlueApp';
import { C } from '@/blue/theme';
import { AppError } from '@/components/AppError';
import { TestModeBanner } from '@/components/TestModeBanner';
import { I18nProvider } from '@/i18n';
import { useAppFonts } from '@/theme';
import { isSampleBuild } from '@/v2/sampleBuild';

/** expo-router's error boundary for the whole app: a crash while drawing shows a message and a retry. */
export function ErrorBoundary({ retry }: { error: Error; retry: () => Promise<void> }) {
  return <AppError retry={() => void retry()} />;
}

/** Providers for every screen: safe area, data cache, language, sign-in, and the blue app's own (fonts, toasts, notifications). */
export default function RootLayout() {
  const { ready, indian } = useBlueFonts();
  // The fonts of the pages from before (the map and the sign-in steps still use them): never waited for.
  useAppFonts();
  const [queryClient] = useState(createQueryClient);
  if (!ready) return <View style={styles.flex} />;
  // 25 Dec: the sample build has no sign-in and no data cache, so it cannot reach any server:
  // a session left on the phone by an earlier test app is never read or sent.
  if (isSampleBuild()) {
    return (
      <SafeAreaProvider>
        <View style={styles.flex}>
          <StatusBar style="light" />
          <Stack screenOptions={{ headerShown: false, contentStyle: styles.page }} />
        </View>
      </SafeAreaProvider>
    );
  }
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <I18nProvider>
          <AuthProvider>
            {/* Android draws the app behind the keyboard (edge to edge): without this the box being typed in, and the button under it, stay hidden. */}
            <KeyboardAvoidingView behavior="padding" style={styles.flex} testID="keyboard-room">
              <StatusBar style="light" />
              <BlueApp indianFonts={indian}>
                <Stack screenOptions={{ headerShown: false, contentStyle: styles.page }} />
              </BlueApp>
              <TestModeBanner />
            </KeyboardAvoidingView>
          </AuthProvider>
        </I18nProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

// The dark blue of the opening film, so nothing flashes white between two pages.
const styles = StyleSheet.create({ flex: { flex: 1, backgroundColor: C.black }, page: { backgroundColor: C.navy } });
