import { isApiError } from '@/api/errors';
import type { SignOutReason } from '@/auth/session';
import type { MessageKey } from '@/i18n';
import { officeAddressFromRefusal } from '@/api/endpoints/auth';

/** The office address the server named in its "This app is for field agents" refusal. */
function notForThisApp(message: string): MessageKey {
  return officeAddressFromRefusal(message) ? 'fa01.notForThisApp' : 'fa01.notForThisAppNoAddress';
}

/** Words to fill into the refusal's key: the office address the server named. */
export function refusalParams(error: unknown): { address: string } | undefined {
  if (!isApiError(error)) return undefined;
  const address = officeAddressFromRefusal(error.message);
  return address ? { address } : undefined;
}

/**
 * Turns the API's login refusals (src/common/auth/auth.service.ts) into the
 * agent's language. Unknown refusals fall back to `common.error` and the
 * screen shows the server's own sentence.
 */
export function loginErrorKey(error: unknown): MessageKey {
  if (!isApiError(error)) return 'common.error';
  if (error.isNetworkError) return 'common.networkError';
  if (error.status === 429) return 'fa01.tooManyTries';
  const m = error.message.toLowerCase();
  // Laboura Field is for field agents only (owner decision 14 Nov).
  if (m.includes('this app is for field agents')) return notForThisApp(error.message);
  if (m.includes('waiting for approval')) return 'fa01.devicePending';
  if (m.includes('temporary password has expired')) return 'fa01.tempExpired';
  if (m.includes('locked')) return 'fa01.locked';
  if (m.includes('not active') || m.includes('cannot log in')) return 'fa01.accountInactive';
  if (m.includes('invalid staff code or password') || m.includes('not a login identifier')) return 'fa01.invalidCredentials';
  return 'common.error';
}

/** FA02 refusals: expired request vs wrong / used code. */
export function codeErrorKey(error: unknown): MessageKey {
  if (!isApiError(error)) return 'common.error';
  if (error.isNetworkError) return 'common.networkError';
  if (error.status === 429) return 'fa01.tooManyTries';
  const m = error.message.toLowerCase();
  if (m.includes('this app is for field agents')) return notForThisApp(error.message);
  if (m.includes('no longer approved')) return 'fa01.devicePending';
  if (m.includes('expired') || m.includes('refused') || m.includes('not found') || m.includes('request is')) return 'fa02.expired';
  if (m.includes('not valid') || m.includes('already been used')) return 'fa02.invalidCode';
  if (m.includes('locked')) return 'fa01.locked';
  if (m.includes('not active')) return 'fa01.accountInactive';
  return 'common.error';
}

export function sessionReasonKey(reason: SignOutReason): MessageKey | null {
  switch (reason) {
    case 'idle':
      return 'session.idle';
    case 'max_length':
      return 'session.max_length';
    case 'revoked':
      return 'session.revoked';
    case 'expired':
      return 'session.expired';
    case 'unauthorized':
      return 'session.unauthorized';
    case 'on_leave':
      return 'session.on_leave';
    default:
      return null;
  }
}
