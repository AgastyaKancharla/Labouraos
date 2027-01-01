import * as form from '@/components/form';
import * as ist from '@/lib/format';
import { t2 } from './index';

/**
 * The app's own dates and times (India time, 12-hour clock with AM/PM), with the names of the days and months in
 * the app's language: "Mon 28 Dec" is "सोम 28 दिसंबर". The numbers and AM/PM stay as they are.
 */
const named = (text: string): string => text.replace(/\b[A-Z][a-z]{2}\b/g, (word) => t2(word));

type When = Date | string | number;

export const formatDayIst = (input: When): string => named(ist.formatDayIst(input));
export const formatStampIst = (input: When): string => named(ist.formatStampIst(input));
export const formatTimeIst = (input: When): string => ist.formatTimeIst(input);
export const formatShiftTime = (hhmm: string): string => ist.formatShiftTime(hhmm);
export const formatDateKey = (key: string): string => named(form.formatDateKey(key));
