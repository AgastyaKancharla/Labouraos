/** The IST calendar day (yyyy-mm-dd) of an instant. */
export const istDayKey = (at: Date): string => new Date(at.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
