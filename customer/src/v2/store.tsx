import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

/**
 * What the remade screens remember while the app is open (sample build): who the person is and how far
 * they got. Nothing here is sent anywhere. When the server can serve these screens, this is replaced
 * by the real answers, screen by screen.
 */
export interface V2State {
  /** What the person picked on "What are you looking for?". */
  role: 'job' | 'biz' | 'ref';
  /** The language picked on the first screen (its own name, as shown there). */
  lang: string;
  /** Job seeker: the ID check is done. */
  jsVerified: boolean;
  /** Job seeker: the one-time fee is paid. */
  jsPaid: boolean;
  /** Job seeker: how many of the 3 jobs are used. */
  jsUsed: number;
  /** Business: the business check is done. */
  bizVerified: boolean;
  /** Business: the fee for the vacancy is paid. */
  bizPaid: boolean;
  /** Business: which fee option was picked. */
  bizPlan: 'pct' | 'flat';
  /** Business: how many of the 3 people are used. */
  bizUsed: number;
  /** Referral partner: selfie, ID and UPI are done. */
  refReady: boolean;
}

export const V2_START: V2State = {
  role: 'job',
  lang: 'English',
  jsVerified: false,
  jsPaid: false,
  jsUsed: 0,
  bizVerified: false,
  bizPaid: false,
  bizPlan: 'pct',
  bizUsed: 0,
  refReady: false,
};

interface V2Value {
  s: V2State;
  set: (patch: Partial<V2State>) => void;
  reset: () => void;
}

const NOTHING: V2Value = { s: V2_START, set: () => undefined, reset: () => undefined };

const V2Context = createContext<V2Value>(NOTHING);

export function V2Provider({ children, start }: { children: ReactNode; start?: Partial<V2State> }) {
  const [s, setS] = useState<V2State>({ ...V2_START, ...start });
  const set = useCallback((patch: Partial<V2State>) => setS((old) => ({ ...old, ...patch })), []);
  const reset = useCallback(() => setS(V2_START), []);
  const value = useMemo<V2Value>(() => ({ s, set, reset }), [s, set, reset]);
  return <V2Context.Provider value={value}>{children}</V2Context.Provider>;
}

/** The sample state. Outside the provider (a screen drawn alone in a test) it answers the starting state. */
export function useV2(): V2Value {
  return useContext(V2Context);
}
