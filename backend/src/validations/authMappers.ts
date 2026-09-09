import { z } from 'zod';
import type { ServiceResult, FieldError } from '../types/serviceResult';
import { errorCodes, errorMessages } from '../constants/messages';

// Zod v4: the error list lives on `issues` (`errors` was removed in v4 —
// touching it crashed every validation failure into a 500).
export function zodErrorResult<T>(err: z.ZodError): ServiceResult<T> {
  const errors: FieldError[] = err.issues.map((issue) => ({
    field: issue.path.join('.'),
    message: issue.message,
  }));

  return {
    success: false,
    message: errorMessages[errorCodes.validationError],
    code: errorCodes.validationError,
    errors,
  };
}

// One-liner for services: parse input, return either the data or a ready
// failure result. Never throws on bad input.
export function parseInput<S extends z.ZodType>(
  schema: S,
  input: unknown
): { ok: true; data: z.infer<S> } | { ok: false; result: ServiceResult<never> } {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, result: zodErrorResult(parsed.error) };
  return { ok: true, data: parsed.data };
}
