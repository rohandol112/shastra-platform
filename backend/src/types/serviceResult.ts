export interface FieldError {
  field: string;
  message: string;
}

export type ServiceResult<T = unknown> =
  | { success: true; data?: T; message?: string }
  | { success: false; message: string; code?: string; errors?: FieldError[] };

export function ok<T>(data?: T, message?: string): ServiceResult<T> {
  return { success: true, data, message };
}

export function fail<T = unknown>(code: string, message: string, errors?: FieldError[]): ServiceResult<T> {
  return { success: false, message, code, errors };
}
