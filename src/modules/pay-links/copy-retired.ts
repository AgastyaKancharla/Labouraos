import { HttpStatus } from '@nestjs/common';
import { codedError } from '../../common/http/coded-error';

/**
 * Owner, 28 Dec 2026: "Copy link" is retired for every job seeker and business consent or payment link (a copied link was
 * pasted to the wrong person). The routes stay, guarded as before, and answer 410.
 */
export function copyRetired(): never {
  throw codedError(HttpStatus.GONE, 'COPY_RETIRED', 'Copy link is no longer used: a link goes only to the person\'s own number. Press Send (WhatsApp or SMS).');
}
