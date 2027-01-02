import axios, { AxiosError, type AxiosRequestConfig } from "axios";

export const API_ORIGIN = (import.meta.env.VITE_API_BASE_URL || "/backend").replace(/\/+$/, "");

const TOKEN_KEY = "jwt_token";
const UNREACHABLE_MESSAGE = "Cannot reach the server. Check your connection and try again.";

export interface FieldError {
  field: string;
  message: string;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export class ApiError extends Error {
  status: number;
  errors?: FieldError[];
  retryAfter?: number;

  constructor(status: number, message: string, errors?: FieldError[], retryAfter?: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.errors = errors;
    this.retryAfter = retryAfter;
  }
}

interface ErrorPayload {
  message?: string;
  error?: string;
  errors?: FieldError[];
  data?: { retryAfter?: number };
}

let authToken: string | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function getAuthToken() {
  authToken ??= localStorage.getItem(TOKEN_KEY);
  return authToken;
}

export function toApiError(status: number, payload: unknown) {
  const body = (payload && typeof payload === "object" ? payload : {}) as ErrorPayload;
  return new ApiError(
    status,
    body.message || body.error || `Request failed with status ${status}`,
    body.errors,
    body.data?.retryAfter,
  );
}

export function apiErrorMessage(error: unknown, fallback: string) {
  return (error instanceof Error && error.message) || fallback;
}

export const apiClient = axios.create({ baseURL: API_ORIGIN });

apiClient.interceptors.request.use((config) => {
  const token = getAuthToken();
  if (token) config.headers.set("Authorization", `Bearer ${token}`);
  return config;
});

async function readErrorPayload(data: unknown) {
  if (!(data instanceof Blob)) return data;
  try {
    return JSON.parse(await data.text());
  } catch {
    return null;
  }
}

apiClient.interceptors.response.use(undefined, async (error: AxiosError) => {
  if (axios.isCancel(error)) throw new DOMException("The request was aborted", "AbortError");
  if (!error.response) throw new ApiError(0, UNREACHABLE_MESSAGE);
  throw toApiError(error.response.status, await readErrorPayload(error.response.data));
});

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  query?: object;
  signal?: AbortSignal;
  headers?: AxiosRequestConfig["headers"];
}

function compactQuery(query?: object) {
  if (!query) return undefined;
  return Object.fromEntries(
    Object.entries(query).filter(
      ([, value]) => value !== undefined && value !== null && value !== "",
    ),
  );
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, query, signal, headers } = options;
  const { data } = await apiClient.request({
    url: `/api${path}`,
    method,
    data: body,
    params: compactQuery(query),
    signal,
    headers,
  });
  const payload = data && typeof data === "object" ? data : null;
  return (payload?.data ?? payload) as T;
}

export async function requestBlob(path: string) {
  const { data } = await apiClient.get<Blob>(`/api${path}`, { responseType: "blob" });
  return data;
}

export async function downloadFile(path: string, filename: string) {
  const url = URL.createObjectURL(await requestBlob(path));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
