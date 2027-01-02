import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiClient, request, setAuthToken } from "@/lib/api";

const originalAdapter = apiClient.defaults.adapter;
const adapter = vi.fn();

function reply(status: number, data: unknown) {
  adapter.mockImplementation(async (config: InternalAxiosRequestConfig) => {
    const response = { status, data, config, headers: {}, statusText: "" };
    if (status >= 400) throw new AxiosError("failed", undefined, config, {}, response);
    return response;
  });
}

describe("request", () => {
  beforeEach(() => {
    adapter.mockReset();
    apiClient.defaults.adapter = adapter;
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    setAuthToken(null);
  });

  it("unwraps the data envelope and sends the token", async () => {
    setAuthToken("token-1");
    reply(200, { success: true, data: { id: "a" } });

    await expect(request("/portal/users/me")).resolves.toEqual({ id: "a" });

    const config = adapter.mock.calls[0][0];
    expect(config.url).toBe("/api/portal/users/me");
    expect(AxiosHeaders.from(config.headers).get("Authorization")).toBe("Bearer token-1");
  });

  it("drops empty query values but keeps false and zero", async () => {
    reply(200, { data: [] });

    await request("/x", { query: { a: "", b: null, c: undefined, d: false, e: 0 } });

    expect(adapter.mock.calls[0][0].params).toEqual({ d: false, e: 0 });
  });

  it("maps API failures to ApiError with field errors and retryAfter", async () => {
    const errors = [{ field: "email", message: "taken" }];
    reply(429, { message: "Slow down", errors, data: { retryAfter: 9 } });

    const error = await request("/x").catch((e) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 429, message: "Slow down", errors, retryAfter: 9 });
  });

  it("reports an unreachable server with status 0", async () => {
    adapter.mockRejectedValue(new AxiosError("Network Error"));

    await expect(request("/x")).rejects.toMatchObject({ name: "ApiError", status: 0 });
  });

  it("surfaces aborts as AbortError", async () => {
    const controller = new AbortController();
    controller.abort();
    apiClient.defaults.adapter = originalAdapter;

    await expect(request("/x", { signal: controller.signal })).rejects.toMatchObject({
      name: "AbortError",
    });
  });
});
