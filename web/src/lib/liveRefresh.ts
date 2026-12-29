/**
 * Screens that keep themselves fresh (owner, 28 Dec 2026): every 30 seconds while the tab is visible (React Query pauses
 * the timer in a hidden tab) and at once on coming back to it. The old answer stays on screen while the new one loads, so
 * the page does not jump or lose its scroll.
 */
export const LIVE_REFRESH = { refetchInterval: 30_000, refetchOnWindowFocus: 'always' } as const;
