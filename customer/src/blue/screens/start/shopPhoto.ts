import type { PhotoFile } from '@/verify/types';

/** The shop photo of a sign-up, taken before there is a profile: held in memory and sent right after the profile is made. */
let held: PhotoFile | null = null;
export const keepShopPhoto = (photo: PhotoFile | null): void => {
  held = photo;
};
export const shopPhoto = (): PhotoFile | null => held;
