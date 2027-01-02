import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { SignedCopy } from '@/api/types';
import { asLoad, type Load } from '../../data/core';

/** The signed copies of what the person agreed to (J47). No hook of this in data/ yet. */
export function useSignedCopies(profileId: string): Load<SignedCopy[]> {
  const api = useCustomerApi();
  return asLoad<SignedCopy[]>(useQuery({ queryKey: ['signed-copies', profileId], queryFn: () => api.signedCopies(profileId), enabled: profileId !== '' }), { ready: profileId !== '' });
}

/** What the phone really allows now; looked at again when the person comes back from the phone's settings. Null: not known. */
export function usePhoneAlerts(): { allowed: boolean | null; look: () => void } {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const look = useCallback(() => {
    void Notifications.getPermissionsAsync().then(
      (p) => setAllowed(p.status === 'granted'),
      () => setAllowed(null),
    );
  }, []);
  useEffect(() => {
    look();
    const back = AppState.addEventListener('change', (state) => state === 'active' && look());
    return () => back.remove();
  }, [look]);
  return { allowed, look };
}
