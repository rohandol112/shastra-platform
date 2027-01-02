import { API_ORIGIN, ApiError, getAuthToken, request, toApiError } from "@/lib/api";
import type {
  AiChatDone,
  AiSession,
  AssessmentDraft,
  PromptJobStatus,
  PromptTestResult,
} from "@/modules/assessment/types";

export const aiApi = {
  session(params: { problemId: string; contestId?: string | null; attemptId?: string | null }) {
    return request<AiSession>("/portal/ai/session", { query: params });
  },

  clear(sessionId: string) {
    return request<void>("/portal/ai/session", { method: "DELETE", body: { sessionId } });
  },

  async chat(
    data: {
      problemId: string;
      contestId?: string | null;
      attemptId?: string | null;
      message: string;
      currentCode?: string | null;
      requestId?: string;
    },
    options: { onDelta?: (delta: string) => void; signal?: AbortSignal } = {},
  ): Promise<AiChatDone> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    };
    const token = getAuthToken();
    if (token) headers.Authorization = `Bearer ${token}`;

    let response: Response;
    try {
      response = await fetch(`${API_ORIGIN}/api/portal/ai/chat`, {
        method: "POST",
        headers,
        body: JSON.stringify(data),
        signal: options.signal,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") throw err;
      throw new ApiError(0, "Cannot reach the server. Check your connection and try again.");
    }

    if (!response.ok) {
      throw toApiError(response.status, await response.json().catch(() => null));
    }
    if (!response.body) throw new ApiError(502, "The AI stream did not return a response body");

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let done: AiChatDone | null = null;

    const consumeEvent = (raw: string) => {
      let event = "message";
      const dataLines: string[] = [];
      for (const line of raw.split(/\r?\n/)) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
      }
      if (!dataLines.length) return;
      let payload: { delta?: unknown; error?: string };
      try {
        payload = JSON.parse(dataLines.join("\n"));
      } catch {
        return;
      }
      if (event === "message") {
        if (typeof payload.delta === "string") options.onDelta?.(payload.delta);
      } else if (event === "done") {
        done = payload as unknown as AiChatDone;
      } else if (event === "error") {
        throw new ApiError(502, payload?.error || "AI Assistant encountered an error");
      }
    };

    try {
      for (;;) {
        const chunk = await reader.read();
        buffer += decoder.decode(chunk.value || new Uint8Array(), { stream: !chunk.done });
        let boundary = buffer.indexOf("\n\n");
        while (boundary >= 0) {
          const event = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          consumeEvent(event);
          boundary = buffer.indexOf("\n\n");
        }
        if (chunk.done) break;
      }
      if (buffer.trim()) consumeEvent(buffer);
    } finally {
      reader.releaseLock();
    }
    if (!done) throw new ApiError(502, "The AI stream ended before usage was settled");
    return done;
  },
};

export const promptApi = {
  test(data: {
    problemId: string;
    contestId?: string | null;
    sectionId?: string | null;
    attemptId?: string | null;
    promptText: string;
  }) {
    return request<PromptTestResult>("/portal/prompt/test", { method: "POST", body: data });
  },

  submit(data: {
    problemId: string;
    contestId?: string | null;
    sectionId?: string | null;
    attemptId?: string | null;
    promptText: string;
    requestId?: string;
  }) {
    return request<{
      jobId: string;
      submissionId: string;
      status: string;
      submissionStatus: string;
    }>("/portal/prompt/submit", { method: "POST", body: data });
  },

  status(jobId: string) {
    return request<PromptJobStatus>(`/portal/prompt/jobs/${encodeURIComponent(jobId)}`);
  },

  list(params: { problemId: string; contestId?: string | null }) {
    return request<PromptJobStatus[]>("/portal/prompt/submissions", { query: params });
  },
};

export const assessmentApi = {
  draft(params: {
    problemId: string;
    kind: "CODE" | "PROMPT";
    contestId?: string | null;
    sectionId?: string | null;
    attemptId?: string | null;
  }) {
    return request<{ draft: AssessmentDraft | null }>("/portal/assessment/drafts", {
      query: params,
    });
  },

  saveDraft(data: {
    problemId: string;
    kind: "CODE" | "PROMPT";
    contestId?: string | null;
    sectionId?: string | null;
    attemptId?: string | null;
    content: Record<string, unknown>;
  }) {
    return request<{ draft: AssessmentDraft }>("/portal/assessment/drafts", {
      method: "PUT",
      body: data,
    });
  },
};
