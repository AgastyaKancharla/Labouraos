import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useCameraPermissions } from 'expo-camera';

/** The camera permission, looked at again when the person comes back from the phone's settings (Android keeps the app open). */
export function useCameraAllowed() {
  const [permission, ask, look] = useCameraPermissions();
  const waiting = permission?.granted === false;
  useEffect(() => {
    if (!waiting) return;
    const watch = AppState.addEventListener('change', (state) => {
      if (state === 'active') void look().catch(() => undefined);
    });
    return () => watch.remove();
  }, [waiting, look]);
  return [permission, ask] as const;
}
