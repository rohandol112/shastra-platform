import { aiApi } from "@/modules/assessment/api";
import type { AiMessage, AiSession, AssessmentProblem } from "@/modules/assessment/types";
import {
  AlertCircle,
  AlertTriangle,
  Bot,
  ChevronLeft,
  Code2,
  History,
  Lightbulb,
  Loader2,
  Send,
  Sparkles,
  Target,
  Trash2,
  UserRound,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Markdown } from "@/components/ui/markdown";
import { Textarea } from "@/components/ui/textarea";

interface AiAssistantPanelProps {
  problem: Pick<AssessmentProblem, "id">;
  contestId?: string | null;
  attemptId?: string | null;
  currentCode?: string;
  onCollapse?: () => void;
}

const QUICK_ACTIONS = [
  {
    label: "Explain edge cases",
    prompt:
      "Explain the important edge cases for this problem without giving me a complete solution.",
    icon: Lightbulb,
  },
  {
    label: "How should I approach this?",
    prompt:
      "Give me a high-level approach for solving this problem, then ask me to make the next implementation decision.",
    icon: Target,
  },
  {
    label: "Review my current logic",
    prompt:
      "Review my current code and point out the first logical issue or missing case. Give guidance, not a full replacement.",
    icon: Code2,
  },
  {
    label: "What mistakes might I make?",
    prompt: "What common mistakes should I watch for in this problem and in my current approach?",
    icon: AlertTriangle,
  },
] as const;

function id(prefix: string) {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random()}`;
  return `${prefix}-${random}`;
}

export function AiAssistantPanel({
  problem,
  contestId = null,
  attemptId = null,
  currentCode = "",
  onCollapse,
}: AiAssistantPanelProps) {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [contextTokenLimit, setContextTokenLimit] = useState(100_000);
  const [contextTokensUsed, setContextTokensUsed] = useState(0);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchSession = useCallback(
    () => aiApi.session({ problemId: problem.id, contestId, attemptId }),
    [problem.id, contestId, attemptId],
  );

  const showSession = useCallback((session: AiSession) => {
    setSessionId(session.sessionId);
    setMessages(session.messages);
    setContextTokenLimit(session.contextTokenLimit ?? 100_000);
    setContextTokensUsed(session.contextTokensUsed ?? 0);
  }, []);

  const syncSession = async () => showSession(await fetchSession());

  useEffect(() => {
    let cancelled = false;
    fetchSession()
      .then((session) => {
        if (!cancelled) showSession(session);
      })
      .catch((err) => {
        if (!cancelled)
          setError(err instanceof Error ? err.message : "AI Assistant is unavailable");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchSession, showSession]);

  const send = async () => {
    const message = draft.trim();
    if (!message || sending) return;
    setDraft("");
    setError(null);
    const userMessage: AiMessage = {
      id: id("user"),
      role: "user",
      content: message,
      createdAt: new Date().toISOString(),
    };
    const assistantId = id("assistant");
    const assistantMessage: AiMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      createdAt: new Date().toISOString(),
    };
    setMessages((current) => [...current, userMessage, assistantMessage]);
    setSending(true);
    try {
      const result = await aiApi.chat(
        {
          problemId: problem.id,
          contestId,
          attemptId,
          message,
          currentCode: currentCode || null,
          requestId: id("request"),
        },
        {
          onDelta: (delta) =>
            setMessages((current) =>
              current.map((item) =>
                item.id === assistantId ? { ...item, content: item.content + delta } : item,
              ),
            ),
        },
      );
      setContextTokenLimit(result.contextTokenLimit ?? 100_000);
      setContextTokensUsed(result.contextTokensUsed ?? 0);
    } catch (err) {
      const messageText =
        err instanceof Error ? err.message : "AI Assistant could not complete that request";
      setError(messageText);
      setMessages((current) =>
        current.map((item) =>
          item.id === assistantId
            ? { ...item, content: item.content || "The assistant could not complete this request." }
            : item,
        ),
      );
    } finally {
      setSending(false);
      // The provider reservation is released on both success and failure.
      // Re-read the authoritative counters so an unsuccessful stream cannot
      // leave the UI showing reserved tokens as if they were spent.
      void syncSession().catch(() => undefined);
    }
  };

  const contextPercent =
    contextTokenLimit > 0
      ? Math.min(100, Math.round((contextTokensUsed / contextTokenLimit) * 100))
      : 0;

  const clear = async () => {
    if (!sessionId || sending) return;
    try {
      await aiApi.clear(sessionId);
      setMessages([]);
      void syncSession().catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not clear assistant history");
    }
  };

  return (
    <Card
      data-testid="ai-assistant-panel"
      className="flex h-full min-h-0 flex-col gap-0 overflow-hidden rounded-2xl border-violet-500/30 bg-card/90 py-0 shadow-[0_0_35px_rgba(124,58,237,0.08)]"
    >
      <CardHeader className="flex shrink-0 flex-row items-start justify-between gap-3 border-b border-border/50 px-4 py-4">
        <div className="flex min-w-0 items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300 ring-1 ring-violet-400/20">
            <Bot className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <CardTitle className="whitespace-nowrap text-[15px] text-foreground">
              AI Coding Assistant
            </CardTitle>
            <Badge
              variant="outline"
              className="mt-2 w-fit border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300"
            >
              Scoped to this problem
            </Badge>
            <p className="mt-1 max-w-[34rem] text-xs leading-relaxed text-muted-foreground">
              Get hints, debugging help, and implementation guidance. Hidden tests and private
              solutions stay private.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground hover:text-foreground"
            onClick={clear}
            disabled={!sessionId || sending}
            title="Clear chat"
            aria-label="Clear chat"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
          {onCollapse && (
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground hover:text-foreground"
              onClick={onCollapse}
              title="Hide AI assistant"
              aria-label="Hide AI assistant"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="flex min-h-0 flex-1 flex-col gap-3 px-4 pb-4 pt-4">
        {loading ? (
          <div className="flex min-h-0 flex-1 items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading assistant…
          </div>
        ) : (
          <>
            <div className="rounded-xl border border-violet-500/20 bg-violet-500/[0.06] p-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                  <History className="h-3.5 w-3.5 shrink-0 text-violet-300" />
                  <span>Conversation context</span>
                </div>
                <span className="shrink-0 text-[10px] font-medium text-violet-300">
                  {contextTokensUsed.toLocaleString()} / {contextTokenLimit.toLocaleString()} tokens
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-background/80">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-400 transition-[width] duration-300"
                  style={{ width: `${Math.max(contextTokensUsed > 0 ? 1 : 0, contextPercent)}%` }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                <span>{contextPercent}% of the context window used</span>
                <span className="truncate">History stays available across turns</span>
              </div>
            </div>

            <div className="grid shrink-0 grid-cols-2 gap-2">
              {QUICK_ACTIONS.map(({ label, prompt, icon: Icon }) => (
                <Button
                  key={label}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-auto min-h-10 justify-start whitespace-normal border-border/70 bg-background/50 px-2.5 py-2 text-left text-[11px] leading-snug text-muted-foreground hover:border-violet-500/50 hover:bg-violet-500/10 hover:text-foreground"
                  onClick={() => setDraft(prompt)}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0 text-violet-300" />
                  <span>{label}</span>
                </Button>
              ))}
            </div>

            <div className="flex min-h-[170px] min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-border/60 bg-background/45">
              <div className="flex shrink-0 items-center justify-between border-b border-border/50 px-3 py-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  Conversation
                </span>
                <span className="text-[10px] text-muted-foreground">
                  {messages.length
                    ? `${Math.ceil(messages.length / 2)} turns`
                    : "Ready when you are"}
                </span>
              </div>
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3" aria-live="polite">
                {messages.length === 0 && (
                  <div className="flex h-full min-h-[120px] flex-col items-center justify-center px-5 text-center text-sm text-muted-foreground">
                    <Sparkles className="mb-2 h-5 w-5 text-violet-300/80" />
                    <p>
                      Ask for a hint, debugging direction, or a small implementation suggestion.
                    </p>
                  </div>
                )}
                {messages.map((item) => (
                  <div
                    key={item.id}
                    className={`flex gap-2 ${item.role === "user" ? "justify-end" : "justify-start"}`}
                  >
                    {item.role !== "user" && (
                      <div className="mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-violet-500/15 text-violet-300">
                        <Bot className="h-3.5 w-3.5" />
                      </div>
                    )}
                    <div
                      className={`max-w-[90%] overflow-hidden rounded-2xl px-3 py-2 text-sm ${item.role === "user" ? "rounded-br-md bg-primary text-primary-foreground" : "rounded-bl-md border border-border/60 bg-card text-foreground"}`}
                    >
                      {item.content ? (
                        item.role === "assistant" ? (
                          <Markdown content={item.content} hideThinking className="text-sm" />
                        ) : (
                          <p className="whitespace-pre-wrap leading-relaxed">{item.content}</p>
                        )
                      ) : sending ? (
                        <span className="inline-flex items-center gap-1 text-muted-foreground">
                          <Sparkles className="h-3 w-3 animate-pulse" /> Generating guidance…
                        </span>
                      ) : null}
                    </div>
                    {item.role === "user" && (
                      <UserRound className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" />
                    )}
                  </div>
                ))}
              </div>
            </div>
            {error && (
              <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-2 text-xs text-destructive">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {error}
              </div>
            )}
            <div className="flex gap-2 rounded-xl border border-border/70 bg-background/65 p-2">
              <Textarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                    event.preventDefault();
                    void send();
                  }
                }}
                placeholder="Ask for a hint, debugging direction, or implementation help…"
                rows={2}
                maxLength={4000}
                disabled={sending}
                className="min-h-0 resize-none border-0 bg-transparent px-1.5 py-1 text-sm shadow-none focus-visible:ring-0"
              />
              <Button
                onClick={() => void send()}
                disabled={sending || !draft.trim()}
                className="h-auto self-stretch rounded-lg px-3"
                title="Send (Ctrl/Cmd+Enter)"
                aria-label="Send message"
              >
                {sending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
              </Button>
            </div>
            <p className="text-[10px] leading-relaxed text-muted-foreground">
              Responses are scoped to this problem · hidden reasoning, private solutions, and hidden
              tests stay private.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
