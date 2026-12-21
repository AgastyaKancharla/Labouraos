import { isIndianMobile, mobileLookupValues } from '../../common/phone/indian-mobile';
import { tenDigits } from './inbound-call-router.service';

/**
 * Where-clause for "the row saved with this caller's number".
 * An Indian mobile (the only thing the app stores, as +91XXXXXXXXXX) is looked up by its exact
 * spellings, which the new phone indexes can serve. Anything else (a landline, a short code) keeps
 * the old suffix match so behaviour stays the same.
 */
export function phoneMatchWhere(phone: string): { in: string[] } | { endsWith: string } {
  return isIndianMobile(phone) ? { in: mobileLookupValues(phone) } : { endsWith: tenDigits(phone) };
}
