import { assessmentApi } from "@/modules/assessment/api";
import type {
  AssessmentPaper,
  AssessmentProblem,
  AssessmentSectionStart,
} from "@/modules/assessment/types";
import { contestsApi } from "@/modules/contests/api";
import type { ContestDetail } from "@/modules/contests/types";
import type { ProblemDetail } from "@/modules/problems/types";
import { submissionsApi } from "@/modules/submissions/api";
import type { SubmissionSummary } from "@/modules/submissions/types";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { AiAssistantPanel } from "@/modules/assessment/AiAssistantPanel";
import { McqWorkspace } from "@/modules/assessment/McqWorkspace";
import { PromptWorkspace } from "@/modules/assessment/PromptWorkspace";
import { LiveTimer } from "@/modules/contests/components/LiveTimer";
import { CodeEditor } from "@/modules/workspace/CodeEditor";
import { ProblemPanel } from "@/modules/workspace/ProblemPanel";
import { ResultDrawer } from "@/modules/workspace/ResultDrawer";
import { LANGUAGES, useWorkspaceStore } from "@/modules/workspace/useWorkspaceStore";
import { ArrowLeft, Bot, Check, Clock, Loader2, Trophy } from "lucide-react";
import { toast } from "sonner";

interface AssessmentArenaProps {
  contest: ContestDetail;
}

function problemForPanel(problem: AssessmentProblem): ProblemDetail {
  return {
    id: problem.id,
    title: problem.title,
    slug: problem.slug,
    difficulty: problem.difficulty,
    tags: [],
    statement: problem.statement,
    inputFormat: problem.inputFormat,
    outputFormat: problem.outputFormat,
    constraints: problem.constraints,
    examples: null,
    hints: null,
    timeLimit: 1000,
    memoryLimit: 262144,
    sampleTestCases: problem.sampleTestCases || [],
    hasEditorial: false,
    hintsAvailable: 0,
    totalSubmissions: 0,
    acceptedCount: 0,
    acceptanceRate: 0,
    userSolved: problem.userSubmission?.status === "ACCEPTED",
    userAttempts: problem.userSubmission ? 1 : 0,
    type: problem.type,
    aiSubtype: problem.aiSubtype,
    aiEnabled: problem.aiEnabled,
    aiTokenBudget: problem.aiTokenBudget,
    starterCode: problem.starterCode,
    aiAllowedFullCode: problem.aiAllowedFullCode,
  };
}

function kindLabel(kind: string) {
  return kind === "AI_ASSISTED_CODE"
    ? "AI-assisted coding"
    : kind === "PROMPT_ENGINEERING"
      ? "Prompt engineering"
      : kind[0] + kind.slice(1).toLowerCase();
}

export function AssessmentArena({ contest }: AssessmentArenaProps) {
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const {
    language,
    isRunning,
    isSubmitting,
    result,
    resultOpen,
    setLanguage,
    getCode,
    setCode,
    resetCode,
    runCode,
    runSamples,
    submitCode,
    closeResult,
  } = useWorkspaceStore();
  const [paper, setPaper] = useState<AssessmentPaper | null>(null);
  const [activeKind, setActiveKind] = useState<string | null>(null);
  const [sectionStart, setSectionStart] = useState<AssessmentSectionStart | null>(null);
  const [loading, setLoading] = useState(true);
  const [opening, setOpening] = useState(false);
  const [splitPosition, setSplitPosition] = useState(45);
  const [assistantOpen, setAssistantOpen] = useState(true);
  const [submissions, setSubmissions] = useState<SubmissionSummary[]>([]);
  const [draftLoadedKey, setDraftLoadedKey] = useState<string | null>(null);
  const [finishingAssessment, setFinishingAssessment] = useState(false);

  const loadPaper = async () => {
    const next = await contestsApi.paper(contest.id);
    setPaper(next);
    return next;
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    contestsApi
      .paper(contest.id)
      .then((next) => {
        if (!active) return;
        setPaper(next);
        const preferred =
          next.sections.find((section) => section.status === "IN_PROGRESS") ||
          next.sections.find((section) => section.status === "NOT_STARTED") ||
          next.sections[0];
        setActiveKind(preferred?.kind || null);
      })
      .catch((err) => {
        if (active)
          toast.error(err instanceof Error ? err.message : "Could not load assessment sections");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    submissionsApi
      .my({ contestId: contest.id, limit: 100 })
      .then((data) => {
        if (active) setSubmissions(data.submissions);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [contest.id]);

  const openSection = async (kind: string) => {
    if (opening) return;
    setOpening(true);
    try {
      const opened = await contestsApi.startSection(contest.id, kind as any);
      setActiveKind(kind);
      setSectionStart(opened);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not open this section");
    } finally {
      setOpening(false);
    }
  };

  useEffect(() => {
    if (!activeKind || sectionStart?.section.kind === activeKind || loading) return;
    void openSection(activeKind);
    // openSection is intentionally triggered only when the selected kind changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKind, loading, sectionStart?.section.kind]);

  const activeSummary = paper?.sections.find((section) => section.kind === activeKind) || null;
  const activeProblem = sectionStart?.problems?.[0] || null;
  const [activeProblemId, setActiveProblemId] = useState<string | null>(null);
  useEffect(() => {
    setActiveProblemId(sectionStart?.problems?.[0]?.id || null);
  }, [sectionStart?.attemptId, sectionStart?.problems]);
  const selectedProblem =
    sectionStart?.problems?.find((problem) => problem.id === activeProblemId) || activeProblem;
  const selectedProblemPanel = selectedProblem ? problemForPanel(selectedProblem) : null;
  const sectionProblems = sectionStart?.problems || [];
  const sectionKind = sectionStart?.section.kind;
  const isMcq = sectionKind === "APTITUDE" || sectionKind === "TECHNICAL";
  const isPrompt = sectionKind === "PROMPT_ENGINEERING";
  const isAi = sectionKind === "AI_ASSISTED_CODE";
  const readOnly = sectionStart?.status !== "IN_PROGRESS";
  const codeDraftKey =
    selectedProblem && sectionStart ? `${sectionStart.attemptId}:${selectedProblem.id}` : null;

  useEffect(() => {
    setAssistantOpen(true);
    setSplitPosition(isAi ? 32 : 45);
  }, [selectedProblem?.id, isAi]);

  useEffect(() => {
    if (!selectedProblem || !sectionStart || !codeDraftKey) {
      setDraftLoadedKey(null);
      return;
    }
    let active = true;
    setDraftLoadedKey(null);
    assessmentApi
      .draft({
        problemId: selectedProblem.id,
        contestId: contest.id,
        sectionId: sectionStart.section.id,
        attemptId: sectionStart.attemptId,
        kind: "CODE",
      })
      .then(({ draft }) => {
        if (!active) return;
        const content = draft?.content || {};
        const starterRecord =
          selectedProblem.starterCode && typeof selectedProblem.starterCode === "object"
            ? selectedProblem.starterCode
            : null;
        const firstStarterLanguage = starterRecord
          ? Object.keys(starterRecord).find((value) =>
              LANGUAGES.some((candidate) => candidate.value === value),
            )
          : null;
        const draftLanguage =
          typeof content.language === "string"
            ? content.language
            : starterRecord?.[language]
              ? language
              : firstStarterLanguage || language;
        if (typeof content.language === "string" || draftLanguage !== language)
          setLanguage(draftLanguage);
        if (typeof content.code === "string") setCode(selectedProblem.slug, content.code);
        else if (
          typeof selectedProblem.starterCode === "string" &&
          selectedProblem.starterCode.trim()
        )
          setCode(selectedProblem.slug, selectedProblem.starterCode);
        else if (selectedProblem.starterCode && typeof selectedProblem.starterCode === "object") {
          const starter = selectedProblem.starterCode[draftLanguage];
          if (typeof starter === "string" && starter.trim()) setCode(selectedProblem.slug, starter);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setDraftLoadedKey(codeDraftKey);
      });
    return () => {
      active = false;
    };
  }, [
    codeDraftKey,
    selectedProblem?.id,
    selectedProblem?.slug,
    sectionStart?.attemptId,
    sectionStart?.section.id,
    contest.id,
    setCode,
    setLanguage,
  ]);

  const currentCode = selectedProblem ? getCode(selectedProblem.slug) : "";
  useEffect(() => {
    if (
      !selectedProblem ||
      !sectionStart ||
      !codeDraftKey ||
      draftLoadedKey !== codeDraftKey ||
      readOnly
    )
      return;
    const timer = window.setTimeout(() => {
      assessmentApi
        .saveDraft({
          problemId: selectedProblem.id,
          contestId: contest.id,
          sectionId: sectionStart.section.id,
          attemptId: sectionStart.attemptId,
          kind: "CODE",
          content: { code: currentCode, language },
        })
        .catch(() => undefined);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [
    currentCode,
    language,
    codeDraftKey,
    draftLoadedKey,
    selectedProblem?.id,
    sectionStart?.attemptId,
    sectionStart?.section.id,
    contest.id,
    readOnly,
  ]);

  const handleRun = async (customStdin?: string) => {
    if (!selectedProblem) return;
    if (customStdin === undefined) await runSamples(selectedProblem.slug, selectedProblem.id);
    else await runCode(selectedProblem.slug, customStdin);
  };

  const handleSubmit = async () => {
    if (!selectedProblem || !sectionStart || readOnly) return;
    const verdict = await submitCode(
      selectedProblem.slug,
      selectedProblem.id,
      contest.id,
      sectionStart.attemptId,
    );
    if (verdict?.status === "ACCEPTED") toast.success(`${selectedProblem.title} accepted!`);
    if (verdict) {
      setSubmissions((current) => [
        {
          ...verdict,
          problem: {
            id: selectedProblem.id,
            title: selectedProblem.title,
            slug: selectedProblem.slug,
          },
        } as SubmissionSummary,
        ...current.filter((item) => item.id !== verdict.id),
      ]);
    }
  };

  const finishSection = async () => {
    if (!sectionStart || readOnly) return;
    await contestsApi.finishSection(sectionStart.attemptId);
    toast.success(`${sectionStart.section.title} submitted`);
    setSectionStart((current) => (current ? { ...current, status: "COMPLETED" } : current));
    const next = await loadPaper();
    setPaper(next);
  };

  const sectionEndTime = sectionStart?.expiresAt || contest.endTime;
  const standardProblems = sectionProblems;
  const assessmentSections = paper?.sections ?? [];
  const allSectionsComplete =
    assessmentSections.length > 0 &&
    assessmentSections.every(
      (section) => section.status === "COMPLETED" || section.status === "TIMED_OUT",
    );

  const finishAssessment = async () => {
    if (!allSectionsComplete || finishingAssessment) return;
    setFinishingAssessment(true);
    try {
      await contestsApi.finish(contest.id);
      toast.success("Assessment submitted");
      navigate(`/contests/${contest.slug}/results`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not submit assessment");
      setFinishingAssessment(false);
    }
  };

  if (loading || !paper)
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );

  return (
    <div className="flex h-screen flex-col bg-background">
      <header className="flex items-center justify-between gap-3 border-b border-border/50 bg-card/50 px-4 py-2">
        <div className="flex min-w-0 items-center gap-3">
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="shrink-0 text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="mr-2 h-4 w-4" />
                <span className="hidden sm:inline">Leave</span>
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Leave the assessment arena?</AlertDialogTitle>
                <AlertDialogDescription>
                  Your answers and submitted work are saved. You can return while the contest is
                  live.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Stay</AlertDialogCancel>
                <AlertDialogAction onClick={() => navigate(`/contests/${contest.slug}`)}>
                  Leave arena
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <div className="h-5 w-px bg-border/50" />
          <div className="flex min-w-0 items-center gap-2">
            <Trophy className="h-4 w-4 shrink-0 text-warning" />
            <span className="truncate font-medium text-foreground">{contest.title}</span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 rounded-full bg-destructive/10 px-3 py-1.5">
          <Clock className="h-4 w-4 text-destructive" />
          <LiveTimer endTime={sectionEndTime} />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Badge
            variant="outline"
            className="hidden border-violet-500/30 text-violet-300 sm:inline-flex"
          >
            {
              paper.sections.filter(
                (section) => section.status === "COMPLETED" || section.status === "TIMED_OUT",
              ).length
            }
            /{paper.sections.length} sections
          </Badge>
          {allSectionsComplete && (
            <Button
              size="sm"
              onClick={() => void finishAssessment()}
              disabled={finishingAssessment}
            >
              {finishingAssessment ? (
                <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="mr-2 h-3.5 w-3.5" />
              )}
              Submit assessment
            </Button>
          )}
        </div>
      </header>

      <div className="border-b border-border/50 bg-card/30 px-4">
        <div className="flex gap-2 overflow-x-auto py-2">
          {paper.sections.map((section) => {
            const done = section.status === "COMPLETED" || section.status === "TIMED_OUT";
            const selected = section.kind === activeKind;
            return (
              <button
                key={section.id}
                type="button"
                onClick={() => {
                  setSectionStart(null);
                  setActiveKind(section.kind);
                }}
                className={cn(
                  "flex min-w-max items-center gap-2 rounded-lg border px-3 py-2 text-left transition-colors",
                  selected
                    ? "border-primary bg-primary text-primary-foreground"
                    : done
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                      : "border-border/60 bg-background/40 text-muted-foreground hover:border-primary/50",
                )}
              >
                <span className="text-sm font-semibold">{kindLabel(section.kind)}</span>
                <span className="text-xs opacity-80">{section.totalMarks} marks</span>
                {done && <Check className="h-4 w-4" />}
              </button>
            );
          })}
        </div>
      </div>

      {activeSummary && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/40 px-4 py-2 text-xs text-muted-foreground">
          <span>
            {activeSummary.title}
            {activeSummary.instructions ? ` · ${activeSummary.instructions}` : ""}
          </span>
          <span>
            {activeSummary.status.replace(/_/g, " ")} · {activeSummary.totalMarks} marks
          </span>
        </div>
      )}

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {opening && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-background/70 backdrop-blur-sm">
            <Loader2 className="h-7 w-7 animate-spin text-primary" />
          </div>
        )}
        {isMcq && sectionStart?.questions ? (
          <div className="min-w-0 flex-1">
            <McqWorkspace
              questions={sectionStart.questions}
              attemptId={sectionStart.attemptId}
              readOnly={readOnly}
              onFinished={finishSection}
            />
          </div>
        ) : isPrompt && selectedProblem && sectionStart ? (
          <div className="min-w-0 flex-1">
            <PromptWorkspace
              problem={selectedProblem}
              contestId={contest.id}
              sectionId={sectionStart.section.id}
              attemptId={sectionStart.attemptId}
              readOnly={readOnly}
            />
          </div>
        ) : (
          <>
            <div
              className="h-[42%] shrink-0 overflow-hidden border-b border-border/50 md:h-auto md:shrink md:border-b-0"
              style={isMobile ? undefined : { width: `${splitPosition}%` }}
            >
              {selectedProblemPanel ? (
                <ProblemPanel
                  problem={selectedProblemPanel}
                  submissions={submissions.filter(
                    (submission) => submission.problem?.slug === selectedProblem?.slug,
                  )}
                  isLoggedIn
                />
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                  Select a problem to begin.
                </div>
              )}
            </div>
            <div
              className="group relative hidden w-1 cursor-col-resize bg-border/30 transition-colors hover:bg-primary md:block"
              onMouseDown={(event) => {
                event.preventDefault();
                const startX = event.clientX;
                const start = splitPosition;
                const move = (next: MouseEvent) =>
                  setSplitPosition(
                    Math.min(
                      Math.max(start + ((next.clientX - startX) / window.innerWidth) * 100, 20),
                      80,
                    ),
                  );
                const up = () => {
                  document.removeEventListener("mousemove", move);
                  document.removeEventListener("mouseup", up);
                };
                document.addEventListener("mousemove", move);
                document.addEventListener("mouseup", up);
              }}
            />
            <div
              className="relative flex min-w-0 flex-1 flex-col overflow-hidden"
              style={isMobile ? undefined : { width: `${100 - splitPosition}%` }}
            >
              <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-border/40 bg-card/20 p-2">
                {standardProblems.map((problem, index) => (
                  <button
                    key={problem.id}
                    type="button"
                    onClick={() => setActiveProblemId(problem.id)}
                    className={cn(
                      "rounded-md px-3 py-1.5 text-xs",
                      problem.id === selectedProblem?.id
                        ? "bg-primary text-primary-foreground"
                        : "bg-background text-muted-foreground",
                    )}
                  >
                    {String.fromCharCode(65 + index)} · {problem.title}
                  </button>
                ))}
              </div>
              {selectedProblem && sectionStart ? (
                <>
                  <div
                    className={cn(
                      "min-h-0 flex-1 overflow-y-auto",
                      isAi && !readOnly
                        ? "flex flex-col md:flex-row md:overflow-hidden"
                        : "flex flex-col overflow-hidden",
                    )}
                  >
                    <div
                      className={cn(
                        "min-h-[360px] min-w-0 flex-1 overflow-hidden",
                        isAi && !readOnly && "md:border-r md:border-border/50",
                      )}
                    >
                      <CodeEditor
                        code={currentCode}
                        language={language}
                        onCodeChange={(next) => setCode(selectedProblem.slug, next)}
                        onLanguageChange={setLanguage}
                        onReset={() => resetCode(selectedProblem.slug)}
                        onRun={handleRun}
                        onSubmit={handleSubmit}
                        isRunning={isRunning}
                        isSubmitting={isSubmitting}
                        readOnly={readOnly}
                      />
                    </div>
                    {isAi &&
                      !readOnly &&
                      (assistantOpen ? (
                        <div className="min-h-[360px] shrink-0 overflow-hidden border-t border-border/50 p-3 md:h-full md:min-h-0 md:w-[40%] md:min-w-[340px] md:max-w-[520px] md:border-l md:border-t-0">
                          <AiAssistantPanel
                            problem={selectedProblem}
                            contestId={contest.id}
                            attemptId={sectionStart.attemptId}
                            currentCode={currentCode}
                            onCollapse={() => setAssistantOpen(false)}
                          />
                        </div>
                      ) : (
                        <div className="min-h-[72px] shrink-0 overflow-hidden border-t border-border/50 p-2 md:h-full md:min-h-0 md:w-12 md:border-l md:border-t-0">
                          <button
                            type="button"
                            onClick={() => setAssistantOpen(true)}
                            aria-label="Show AI assistant"
                            className="flex h-full w-full flex-col items-center justify-center gap-2 rounded-xl border border-violet-500/30 bg-violet-500/[0.08] text-violet-300 transition-colors hover:border-violet-400/60 hover:bg-violet-500/15"
                          >
                            <Bot className="h-4 w-4" />
                            <span className="text-[10px] font-medium md:[writing-mode:vertical-rl]">
                              AI assistant
                            </span>
                          </button>
                        </div>
                      ))}
                  </div>
                  {readOnly && (
                    <div className="shrink-0 border-t border-border/50 bg-emerald-500/5 p-3 text-sm text-emerald-300">
                      This section is submitted and read-only.
                    </div>
                  )}
                </>
              ) : (
                <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
                  No coding problems are attached to this section.
                </div>
              )}
              {selectedProblem && (
                <ResultDrawer isOpen={resultOpen} onClose={closeResult} result={result} />
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
