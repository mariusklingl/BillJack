import { isApiError, type ApiError } from '../api/index.ts';
import { formText } from '../i18n/forms.ts';

/** A message for a Banner: the title says what happened, the text what to do. */
export type ErrorNotice = { readonly title: string; readonly text?: string | undefined };

/** `4:52` for 292 seconds. */
export function formatWait(seconds: number): string {
  const safe = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(safe / 60);
  const rest = String(safe % 60).padStart(2, '0');
  return `${String(minutes)}:${rest}`;
}

function waitWords(seconds: number): string {
  const safe = Math.max(1, Math.ceil(seconds));
  if (safe >= 60) return `${formatWait(safe)} Minuten`;
  return `${String(safe)} Sekunden`;
}

function withRequestId(notice: ErrorNotice, error: ApiError): ErrorNotice {
  if (error.requestId === undefined) return notice;
  const id = formText('errRequestId', { id: error.requestId });
  return { title: notice.title, text: notice.text ? `${notice.text} (${id})` : id };
}

/**
 * The German wording of an API error. Never uses the server's `message` (a fallback for
 * developers) and never reveals more than the code: a wrong password and an unknown account read
 * the same.
 */
export function apiErrorNotice(error: unknown): ErrorNotice {
  if (!isApiError(error)) {
    return { title: formText('errGenericTitle'), text: formText('errGenericText') };
  }
  switch (error.code) {
    case 'INVALID_CREDENTIALS':
      return {
        title: formText('errInvalidCredentialsTitle'),
        text: formText('errInvalidCredentialsText'),
      };
    case 'INVALID_CODE':
      return { title: formText('errInvalidCodeTitle'), text: formText('errInvalidCodeText') };
    case 'RATE_LIMITED':
      return error.retryAfterSeconds === undefined
        ? { title: formText('errRateLimitedNoTime'), text: formText('errRateLimitedText') }
        : {
            title: formText('errRateLimitedTitle', { wait: waitWords(error.retryAfterSeconds) }),
            text: formText('errRateLimitedText'),
          };
    case 'PASSWORD_REJECTED':
      return {
        title: formText('errPasswordRejectedTitle'),
        text: formText('errPasswordRejectedText'),
      };
    case 'UNAUTHENTICATED':
      return {
        title: formText('errUnauthenticatedTitle'),
        text: formText('errUnauthenticatedText'),
      };
    case 'REAUTHENTICATION_REQUIRED':
      return { title: formText('errReauthTitle'), text: formText('errReauthText') };
    case 'FORBIDDEN':
      return { title: formText('errForbiddenTitle'), text: formText('errForbiddenText') };
    case 'NOT_FOUND':
      return { title: formText('errNotFoundTitle'), text: formText('errNotFoundText') };
    case 'NETWORK_ERROR':
      return { title: formText('errNetworkTitle'), text: formText('errNetworkText') };
    case 'TWO_FACTOR_ALREADY_ENABLED':
      return {
        title: formText('errAlreadyEnabledTitle'),
        text: formText('errAlreadyEnabledText'),
      };
    default:
      return withRequestId(
        { title: formText('errGenericTitle'), text: formText('errGenericText') },
        error,
      );
  }
}
