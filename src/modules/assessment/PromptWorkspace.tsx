import { assessmentApi, promptApi } from "@/modules/assessment/api";
import type {
  AssessmentProblem,
  PromptCaseResult,
  PromptJobStatus,
  PromptTestResult,
} from "@/modules/assessment/types";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  FlaskConical,
  Loader2,
  Send,
  Sparkles,
} from "lucide-react";
import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";

interface PromptWorkspaceProps {
  problem: Pick<AssessmentProblem, "id" | "title" | "statement">;
  contestId?: string | null;
  sectionId?: string | null;
  attemptId?: string | null;
  readOnly?: boolean;
}

function requestId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`;
}

function statusTone(status: string) {
  if (status === "ACCEPTED" || status === "PASSED")
    return "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
  if (status === "PARTIAL" || status === "PROCESSING" || status === "QUEUED")
    return "border-amber-500/30 bg-amber-500/10 text-amber-300";
  return "border-destructive/30 bg-destructive/10 text-destructive";
}

function CaseCard({ result, index }: { result: PromptCaseResult; index: number }) {
  const hidden = result.isHidden || result.hidden;
  return (
    <div className="rounded-lg border border-border/50 bg-background/60 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-foreground">
          Case {result.index ?? index + 1}
        </span>
        <div className="flex items-center gap-2">
          <Badge
            variant="outline"
            className={
              hidden
                ? "border-border/50 text-muted-foreground"
                : result.passed
                  ? "border-emerald-500/30 text-emerald-300"
                  : "border-destructive/30 text-destructive"
            }
          >
            {hidden ? "Hidden" : result.passed ? "Passed" : "Failed"}
          </Badge>
          {hidden ? (
            <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />
          ) : (
            <Eye className="h-3.5 w-3.5 text-muted-foreground" />
          )}
        </div>
      </div>
      {hidden ? (
        <p className="text-xs text-muted-foreground">
          Hidden test details are intentionally redacted. {result.feedback}
        </p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-3">
          <div>
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Input</p>
            <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap rounded bg-card p-2 font-mono text-xs text-foreground">
              {result.input ?? ""}
            </pre>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Expected</p>
            <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap rounded bg-card p-2 font-mono text-xs text-foreground">
              {result.expectedOutput ?? ""}
            </pre>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Output</p>
            <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap rounded bg-card p-2 font-mono text-xs text-foreground">
              {result.actualOutput ?? result.output ?? ""}
            </pre>
          </div>
        </div>
      )}
      {result.feedback && !hidden && (
        <p className="mt-2 text-xs text-muted-foreground">{result.feedback}</p>
      )}
    </div>
  );
}

export function PromptWorkspace({
  problem,
  contestId = null,
  sectionId = null,
  attemptId = null,
  readOnly = false,
}: PromptWorkspaceProps) {
  const storageKey = `shastra-prompt:${contestId || "practice"}:${attemptId || "none"}:${problem.id}`;
  const [promptText, setPromptText] = useState("");
  const [testing, setTesting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [testResult, setTestResult] = useState<PromptTestResult | null>(null);
  const [evaluation, setEvaluation] = useState<PromptJobStatus | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draftLoaded, setDraftLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    const localDraft = (() => {
      try {
        return window.localStorage.getItem(storageKey) || "";
      } catch {
        return "";
      }
    })();
    assessmentApi
      .draft({ problemId: problem.id, contestId, sectionId, attemptId, kind: "PROMPT" })
      .then(({ draft }) => {
        if (!active) return;
        const serverPrompt =
          typeof draft?.content?.promptText === "string" ? draft.content.promptText : localDraft;
        setPromptText(serverPrompt);
      })
      .catch(() => {
        if (active) setPromptText(localDraft);
      })
      .finally(() => {
        if (active) setDraftLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [storageKey, problem.id, contestId, sectionId, attemptId]);

  useEffect(() => {
    if (!draftLoaded || readOnly) return;
    try {
      window.localStorage.setItem(storageKey, promptText);
    } catch {
      /* draft saving is best effort */
    }
    const timer = window.setTimeout(() => {
      assessmentApi
        .saveDraft({
          problemId: problem.id,
          contestId,
          sectionId,
          attemptId,
          kind: "PROMPT",
          content: { promptText },
        })
        .catch(() => undefined);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [storageKey, promptText, draftLoaded, problem.id, contestId, sectionId, attemptId, readOnly]);

  useEffect(() => {
    if (!jobId) return;
    let active = true;
    let timer: number | undefined;
    const poll = async () => {
      try {
        const result = await promptApi.status(jobId);
        if (!active) return;
        setEvaluation(result);
        if (result.jobStatus !== "SUCCEEDED" && result.jobStatus !== "FAILED") {
          timer = window.setTimeout(() => {
            void poll();
          }, 1500);
        } else {
          setSubmitting(false);
        }
      } catch (err) {
        if (!active) return;
        setSubmitting(false);
        setError(err instanceof Error ? err.message : "Could not read evaluation status");
      }
    };
    void poll();
    return () => {
      active = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [jobId]);

  const testPrompt = async () => {
    if (!promptText.trim() || testing || submitting || readOnly) return;
    setTesting(true);
    setError(null);
    try {
      setTestResult(
        await promptApi.test({
          problemId: problem.id,
          contestId,
          sectionId,
          attemptId,
          promptText,
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Prompt test failed");
    } finally {
      setTesting(false);
    }
  };

  const submitPrompt = async () => {
    if (!promptText.trim() || submitting || testing || readOnly) return;
    setSubmitting(true);
    setError(null);
    setEvaluation(null);
    try {
      const queued = await promptApi.submit({
        problemId: problem.id,
        contestId,
        sectionId,
        attemptId,
        promptText,
        requestId: requestId(),
      });
      setJobId(queued.jobId);
      setEvaluation({
        jobId: queued.jobId,
        submissionId: queued.submissionId,
        status: queued.status,
        jobStatus: queued.status,
        score: null,
        passedCount: null,
        totalCount: null,
        cases: null,
        error: null,
      });
    } catch (err) {
      setSubmitting(false);
      setError(err instanceof Error ? err.message : "Could not queue prompt submission");
    }
  };

  const cases = evaluation?.cases ?? testResult?.cases ?? [];
  const currentStatus = evaluation?.status || testResult?.aggregateStatus;

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-background p-4 sm:p-6">
      <div className="mx-auto w-full max-w-4xl space-y-5">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <Badge className="border-violet-500/30 bg-violet-500/10 text-violet-300">
              Prompt engineering
            </Badge>
            <Badge variant="outline" className="border-border/50 text-muted-foreground">
              Deterministic evaluator
            </Badge>
          </div>
          <h2 className="text-xl font-bold text-foreground">{problem.title}</h2>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
            {problem.statement}
          </p>
        </div>

        <Card className="border-border/60 bg-card/40">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-violet-300" />
              Your prompt
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Textarea
              value={promptText}
              onChange={(event) => setPromptText(event.target.value)}
              disabled={readOnly}
              maxLength={8000}
              rows={10}
              placeholder="Write the instruction that should transform each test input into the expected answer…"
              className="resize-y border-border/50 bg-background font-mono text-sm leading-6"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground">
                {promptText.length.toLocaleString()} / 8,000 characters · drafts save to the server
                and locally
              </span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  onClick={() => void testPrompt()}
                  disabled={readOnly || !promptText.trim() || testing || submitting}
                >
                  {testing ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <FlaskConical className="mr-2 h-4 w-4" />
                  )}
                  Test visible cases
                </Button>
                <Button
                  onClick={() => void submitPrompt()}
                  disabled={readOnly || !promptText.trim() || testing || submitting}
                >
                  {submitting ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="mr-2 h-4 w-4" />
                  )}
                  Submit for grading
                </Button>
              </div>
              {readOnly && (
                <p className="text-xs text-muted-foreground">
                  This section is submitted and read-only.
                </p>
              )}
            </div>
          </CardContent>
        </Card>

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        {(testResult || evaluation) && (
          <Card className="border-border/60 bg-card/40">
            <CardHeader className="flex flex-row items-center justify-between gap-3 pb-3">
              <CardTitle className="text-base">Evaluation</CardTitle>
              {currentStatus && (
                <Badge variant="outline" className={statusTone(currentStatus)}>
                  {currentStatus.replace(/_/g, " ")}
                </Badge>
              )}
            </CardHeader>
            <CardContent className="space-y-3">
              {evaluation?.jobStatus === "QUEUED" || evaluation?.jobStatus === "PROCESSING" ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Hidden tests are running in the
                  assessment queue…
                </div>
              ) : evaluation?.jobStatus === "FAILED" ? (
                <div className="text-sm text-destructive">
                  {evaluation.error || "Evaluation failed after the configured retries."}
                </div>
              ) : (
                <div className="flex flex-wrap gap-4 text-sm text-muted-foreground">
                  <span>
                    <strong className="text-foreground">
                      {evaluation?.passedCount ?? testResult?.passedCount ?? 0}
                    </strong>{" "}
                    / {evaluation?.totalCount ?? testResult?.totalCount ?? cases.length} cases
                    passed
                  </span>
                  {(evaluation?.score ?? testResult?.score) != null && (
                    <span>
                      Score:{" "}
                      <strong className="text-foreground">
                        {evaluation?.score ?? testResult?.score}%
                      </strong>
                    </span>
                  )}
                  {testResult && <span>{testResult.runsRemaining} visible tests remaining</span>}
                </div>
              )}
              {cases.length > 0 && (
                <div className="space-y-2">
                  {cases.map((result, index) => (
                    <CaseCard key={result.testCaseId || index} result={result} index={index} />
                  ))}
                </div>
              )}
              {testResult && (
                <p className="text-xs text-muted-foreground">
                  Hidden test inputs, expected outputs, and model output stay redacted during an
                  assessment.
                </p>
              )}
              {evaluation?.status === "ACCEPTED" && (
                <p className="flex items-center gap-2 text-sm text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  Final prompt accepted.
                </p>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
