import { HttpStatus } from '@nestjs/common';
import { appInterviewsOn } from '../../common/customer-auth/app-interviews';
import { CUSTOMER_ERROR_CODES, CustomerApiError, type CustomerErrorCode } from '../../common/customer-auth/customer-auth.errors';
import { APP_CALLS_SWITCH, APP_PAY_TO_APPLY_SWITCH } from '../../common/runtime-switch/runtime-switch.keys';

type Switches = { isOn(key: string): Promise<boolean> } | null | undefined;

/** A switch of the new app. Anything unclear (no service, a failed read) means off. */
export async function appSwitchOn(switches: Switches, key: string): Promise<boolean> {
  return switches ? switches.isOn(key).catch(() => false) : false;
}

/** The fee and the ID check come before an application: only while paid interviews are on too. */
export async function payToApplyOn(switches: Switches): Promise<boolean> {
  return (await appInterviewsOn(switches)) && (await appSwitchOn(switches, APP_PAY_TO_APPLY_SWITCH));
}

export async function appCallsOn(switches: Switches): Promise<boolean> {
  return (await appInterviewsOn(switches)) && (await appSwitchOn(switches, APP_CALLS_SWITCH));
}

export const fail = (status: HttpStatus, code: CustomerErrorCode, message: string, extra: Record<string, unknown> = {}) => new CustomerApiError(status, code, message, extra);
export const featureOff = () => fail(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.FEATURE_OFF, 'This is not available yet');
export const invalid = (message: string, field: string) => fail(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.VALIDATION, message, { field });
export const notAllowed = (message: string, extra: Record<string, unknown> = {}) => fail(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.NOT_ALLOWED, message, extra);
