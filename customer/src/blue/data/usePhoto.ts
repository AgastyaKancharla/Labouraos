import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { PhotoFile } from '@/verify/types';
import { asLoad, useAct, type Act, type Load } from './core';
import { useFlags } from './useFlags';

/** The profile's own photo (30.3). `blurred` is what a business sees before it pays; show it beside the real one. */
export function usePhoto(profileId: string): Load<{ url: string | null; blurred: string | null }> & { save: Act<[photo: PhotoFile], void>; remove: Act<[], void> } {
  const api = useCustomerApi();
  const client = useQueryClient();
  const { flags, ready } = useFlags();
  const queryKey = ['my-photo', profileId] as const;
  const on = ready ? flags.blurredPhotos : null;
  const query = useQuery({ queryKey, queryFn: () => api.myPhoto(profileId), enabled: on === true && profileId !== '' });
  const options = { words: { VALIDATION_FAILED: 'This photo was not accepted. Take it again in good light.', PERMISSION_FIRST: 'Your permission is needed for this step first.' } };
  const load = asLoad(query, { on, ready: profileId !== '' });
  return {
    ...load,
    data: load.data && { url: load.data.photoUrl, blurred: load.data.photoBlurredUrl },
    save: useAct(async (photo: PhotoFile) => void client.setQueryData(queryKey, await api.setMyPhoto(profileId, photo)), options),
    remove: useAct(async () => void client.setQueryData(queryKey, await api.setMyPhoto(profileId, null)), options),
  };
}
