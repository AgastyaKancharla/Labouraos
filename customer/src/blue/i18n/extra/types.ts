/** English sentence → its words in [Kannada, Hindi, Telugu, Tamil, Malayalam]. Slots like {n} stay as they are. */
export type Extra = Readonly<Record<string, readonly [kn: string, hi: string, te: string, ta: string, ml: string]>>;
