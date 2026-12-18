import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { errorCodes, errorMessages } from '../constants/messages';
import type { ServiceResult } from './serviceResult';

export const internal500 = {
  success: false as const,
  message: errorMessages[errorCodes.internalError],
  code: errorCodes.internalError,
};

// Maps each business error code to the HTTP status it should surface as.
// Anything not listed falls back to 400 (a handled, client-correctable failure).
export const codeToStatus: Record<string, ContentfulStatusCode> = {
  // 400/422 — bad input the client can fix
  [errorCodes.validationError]: 400,
  [errorCodes.unsupportedLanguage]: 400,

  // 401 — not authenticated
  [errorCodes.unauthorized]: 401,
  [errorCodes.invalidCredentials]: 401,

  // 403 — authenticated but not allowed
  [errorCodes.forbidden]: 403,
  [errorCodes.accountDisabled]: 403,
  [errorCodes.notRegistered]: 403,
  [errorCodes.cannotModifySelf]: 403,

  // 404 — target does not exist
  [errorCodes.notFound]: 404,
  [errorCodes.userNotFound]: 404,
  [errorCodes.problemNotFound]: 404,
  [errorCodes.testCaseNotFound]: 404,
  [errorCodes.contestNotFound]: 404,
  [errorCodes.submissionNotFound]: 404,
  [errorCodes.editorialNotFound]: 404,

  // 409 — conflict with current state
  [errorCodes.conflict]: 409,
  [errorCodes.emailTaken]: 409,
  [errorCodes.usernameTaken]: 409,
  [errorCodes.phoneTaken]: 409,
  [errorCodes.slugExists]: 409,
  [errorCodes.problemInUse]: 409,
  [errorCodes.contestNotRunning]: 409,
  [errorCodes.contestEnded]: 409,
  [errorCodes.contestFull]: 409,
  [errorCodes.registrationClosed]: 409,
  [errorCodes.alreadyRegistered]: 409,
  [errorCodes.problemNotInContest]: 409,
  [errorCodes.editorialExists]: 409,
  [errorCodes.passwordMismatch]: 400,

  // 429 — throttled
  [errorCodes.rateLimitExceeded]: 429,

  // 5xx — server / upstream faults
  [errorCodes.internalError]: 500,
  [errorCodes.judgeUnavailable]: 502,

  // Gmail → Calendar sync
  [errorCodes.gmailNotConnected]: 403,
  [errorCodes.gmailSyncFailed]: 502,
  [errorCodes.emailNotFound]: 404,
  [errorCodes.calendarSyncFailed]: 502,
  [errorCodes.groqParsingFailed]: 502,
  [errorCodes.alreadySynced]: 409,
};

export function statusForResult(result: ServiceResult<unknown>): ContentfulStatusCode {
  if (result.success) return 200;
  return codeToStatus[result.code ?? ''] ?? 400;
}

// Single place that turns a ServiceResult into an HTTP response with the
// correct status code. Success stays 200; failures get a real 4xx/5xx.
export function sendResult<T>(c: Context, result: ServiceResult<T>, defaultSuccessMessage?: string) {
  if (result.success) {
    return c.json(
      {
        success: true,
        message: result.message || defaultSuccessMessage,
        data: result.data,
      },
      200
    );
  }

  return c.json(
    {
      success: false,
      message: result.message,
      code: result.code,
      errors: result.errors,
    },
    statusForResult(result)
  );
}

export function sendCreated<T>(c: Context, result: ServiceResult<T>, defaultSuccessMessage?: string) {
  if (!result.success) return sendResult(c, result, defaultSuccessMessage);
  return c.json(
    { success: true, message: result.message || defaultSuccessMessage, data: result.data },
    201
  );
}
