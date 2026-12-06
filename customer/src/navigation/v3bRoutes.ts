/**
 * The v3 business and partner screens' addresses. Same values as routes.ts (A1 adds them there);
 * screens import from here so this branch builds on its own.
 */
export const v3bRoutes = {
  hiring: '/hiring',
  vacancyView: (vacancyId: string) => `/vacancy/view?vacancyId=${encodeURIComponent(vacancyId)}`,
  staff: '/staff',
  team: '/team',
  referrals: '/referrals',
  earnings: '/earnings',
} as const;
