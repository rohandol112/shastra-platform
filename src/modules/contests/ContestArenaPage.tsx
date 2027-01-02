import { useHasPassed } from "@/hooks/useClock";
import { contestsApi, examApi } from "@/modules/contests/api";
import { problemsApi } from "@/modules/problems/api";
import type { ProblemDetail } from "@/modules/problems/types";
import { submissionsApi } from "@/modules/submissions/api";
import type { SubmissionSummary } from "@/modules/submissions/types";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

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
import { AssessmentArena } from "@/modules/assessment/AssessmentArena";
import { useAuthStore } from "@/modules/auth/useAuthStore";
import { LiveTimer } from "@/modules/contests/components/LiveTimer";
import { useContestStore } from "@/modules/contests/useContestStore";
import { CodeEditor } from "@/modules/workspace/CodeEditor";
import { ProblemPanel } from "@/modules/workspace/ProblemPanel";
import { ResultDrawer } from "@/modules/workspace/ResultDrawer";
import { useWorkspaceStore } from "@/modules/workspace/useWorkspaceStore";
import { ArrowLeft, Check, Clock, LayoutGrid, Loader2, Trophy } from "lucide-react";
import { toast } from "sonner";

export function ContestArenaPage() {
  const params = useParams();
  const navigate = useNavigate();
  const slug = params.slug as string;

  const { detail: contest, detailLoading, detailError, fetchContest } = useContestStore();
  const token = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const hydrated = useAuthStore((s) => s.hydrated);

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
    setScope,
  } = useWorkspaceStore();

  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [problemCache, setProblemCache] = useState<Record<string, ProblemDetail>>({});
  const [solvedProblems, setSolvedProblems] = useState<Set<string>>(new Set());
  const [mySubmissions, setMySubmissions] = useState<SubmissionSummary[]>([]);
  const [splitPosition, setSplitPosition] = useState(45);
  const [assessmentPaperAvailable, setAssessmentPaperAvailable] = useState<boolean | null>(null);
  const isMobile = useIsMobile();

  const drafts = useWorkspaceStore((s) => s.drafts);
  void drafts;

  // Namespace drafts to this student AND this contest. Without the contest in
  // the key, a problem solved in the playground reopens here pre-filled with
  // that solution; without the user, two students on one lab machine share it.
  useEffect(() => {
    setScope(user?.id, contest?.id ?? slug);
  }, [setScope, user?.id, contest?.id, slug]);

  // Only offer the Sections link when there is somewhere else to go.
  const [hasOtherSections, setHasOtherSections] = useState(false);
  useEffect(() => {
    if (!token) return;
    examApi
      .paper(slug)
      .then((p) => setHasOtherSections(p.sections.length > 1))
      // A contest without sections is the ordinary coding-only case.
      .catch(() => setHasOtherSections(false));
  }, [slug, token]);

  // Load contest
  useEffect(() => {
    if (hydrated) fetchContest(slug);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, hydrated, token]);

  const hasStarted = useHasPassed(contest?.startTime);
  const hasEnded = useHasPassed(contest?.endTime);
  const contestId = contest?.id;
  const contestIsLive = !!contest && contest.status === "RUNNING" && hasStarted && !hasEnded;

  useEffect(() => {
    if (!hydrated || !contest) return;
    if (!contestIsLive) navigate(`/contests/${contest.slug}`, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, contest, contestIsLive]);

  // Contests without sections continue to use the legacy coding arena. For a
  // configured assessment, resolve the access-controlled paper before the
  // page chooses which workspace to render.
  useEffect(() => {
    if (!hydrated || !contest?.id || !token || !contest.isRegistered || !contestIsLive) {
      return;
    }
    let active = true;
    contestsApi
      .paper(contest.id)
      .then((paper) => {
        if (active) setAssessmentPaperAvailable(paper.sections.length > 0);
      })
      .catch((err) => {
        if (!active) return;
        setAssessmentPaperAvailable(false);
        toast.error(
          err instanceof Error
            ? err.message
            : "Could not load assessment sections; using coding arena",
        );
      });
    return () => {
      active = false;
      setAssessmentPaperAvailable(null);
    };
  }, [hydrated, contest?.id, contest?.isRegistered, token, contestIsLive]);

  const contestProblems = useMemo(
    () => (contest?.problems ?? []).slice().sort((a, b) => a.orderIndex - b.orderIndex),
    [contest],
  );

  const activeSlug = selectedSlug ?? contestProblems[0]?.slug ?? null;

  // Fetch active problem details (cached)
  useEffect(() => {
    if (!activeSlug || problemCache[activeSlug]) return;
    problemsApi
      .bySlug(activeSlug)
      .then((detail) => setProblemCache((prev) => ({ ...prev, [activeSlug]: detail })))
      .catch(() => toast.error("Failed to load problem"));
  }, [activeSlug, problemCache]);

  // Load my contest submissions (to mark solved problems)
  const fetchMySubmissions = useCallback(async () => {
    if (!token || !contestId) return null;
    const data = await submissionsApi.my({ contestId, limit: 100 }).catch(() => null);
    return data?.submissions ?? null;
  }, [token, contestId]);

  const showMySubmissions = useCallback((submissions: SubmissionSummary[] | null) => {
    if (!submissions) return;
    setMySubmissions(submissions);
    setSolvedProblems(
      new Set(
        submissions.flatMap((s) =>
          s.status === "ACCEPTED" && s.problem?.slug ? [s.problem.slug] : [],
        ),
      ),
    );
  }, []);

  useEffect(() => {
    let active = true;
    void fetchMySubmissions().then((submissions) => {
      if (active) showMySubmissions(submissions);
    });
    return () => {
      active = false;
    };
  }, [fetchMySubmissions, showMySubmissions]);

  const activeProblem = activeSlug ? problemCache[activeSlug] : null;
  const activeContestProblem = contestProblems.find((p) => p.slug === activeSlug);

  const handleRun = async (customStdin?: string) => {
    if (!token) {
      toast.error("Please sign in first");
      navigate(`/login?redirect=/contests/${slug}/arena`);
      return;
    }
    if (!activeProblem || !activeSlug) return;
    // No custom input → run all visible sample cases with pass/fail; custom
    // input → single run against that stdin. Hidden cases are never involved.
    if (customStdin === undefined) {
      await runSamples(activeSlug, activeProblem.id);
    } else {
      await runCode(activeSlug, customStdin);
    }
  };

  const handleSubmit = async () => {
    if (!token) {
      toast.error("Please sign in first");
      navigate(`/login?redirect=/contests/${slug}/arena`);
      return;
    }
    if (!activeProblem || !activeSlug || !contest) return;
    const verdict = await submitCode(activeSlug, activeProblem.id, contest.id);
    if (verdict) {
      if (verdict.status === "ACCEPTED") {
        setSolvedProblems((prev) => new Set(prev).add(activeSlug));
        toast.success(`${activeContestProblem?.title ?? "Problem"} accepted! 🎉`);
      }
      showMySubmissions(await fetchMySubmissions());
    }
  };

  if (!hydrated || detailLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (detailError || !contest) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background">
        <div className="text-center">
          <div className="mb-4 text-6xl font-bold text-muted-foreground/20">404</div>
          <h1 className="text-2xl font-bold text-foreground">Contest not found</h1>
          <Link to="/contests" className="mt-6 inline-block">
            <Button>Back to Contests</Button>
          </Link>
        </div>
      </div>
    );
  }

  // The arena is never shown to logged-out visitors — a live contest's problems
  // must not leak. Send them to sign in, then back to the contest page.
  if (!token) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background">
        <div className="text-center">
          <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-primary/10 mx-auto">
            <Trophy className="h-10 w-10 text-primary" />
          </div>
          <h1 className="text-2xl font-bold text-foreground">Sign in to enter this contest</h1>
          <p className="mt-2 text-muted-foreground">
            You need an account to view and solve contest problems.
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <Link to={`/contests/${slug}`}>
              <Button variant="outline" className="bg-transparent">
                Contest details
              </Button>
            </Link>
            <Link to={`/login?redirect=/contests/${slug}`}>
              <Button>Sign In</Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!contestIsLive) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        <p className="mt-4 text-sm text-muted-foreground">Taking you to the contest page…</p>
      </div>
    );
  }

  if (contest.isFinished) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background">
        <div className="text-center">
          <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-success/10 mx-auto">
            <Trophy className="h-10 w-10 text-success" />
          </div>
          <h1 className="text-2xl font-bold text-foreground">You've finished this contest!</h1>
          <p className="mt-2 text-muted-foreground">
            Your attempt has been submitted. You can check the leaderboard or head back.
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <Link to="/contests">
              <Button variant="outline" className="bg-transparent">
                Back to Contests
              </Button>
            </Link>
            <Link to={`/contests/${slug}/results`}>
              <Button>View Leaderboard</Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!contest.isRegistered) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background">
        <div className="text-center">
          <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-warning/10 mx-auto">
            <Trophy className="h-10 w-10 text-warning" />
          </div>
          <h1 className="text-2xl font-bold text-foreground">You're not registered</h1>
          <p className="mt-2 text-muted-foreground">
            Register for this contest to enter the arena.
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <Link to="/contests">
              <Button variant="outline" className="bg-transparent">
                Back to Contests
              </Button>
            </Link>
            <Button
              onClick={async () => {
                try {
                  await useContestStore.getState().register(contest.id);
                  // Refetch so the now-registered user gets the problems the
                  // backend withholds from non-participants.
                  await fetchContest(slug);
                  toast.success("Registered! Good luck 🍀");
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Registration failed");
                }
              }}
            >
              Register Now
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (assessmentPaperAvailable === null) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (assessmentPaperAvailable) {
    return <AssessmentArena key={contest.id} contest={contest} />;
  }

  return (
    <div className="flex h-screen flex-col bg-background">
      {/* Contest Header */}
      <header className="flex items-center justify-between border-b border-border/50 bg-card/50 px-4 py-2">
        <div className="flex items-center gap-4">
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="mr-2 h-4 w-4" />
                <span className="hidden sm:inline">Exit</span>
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Are you sure you want to exit?</AlertDialogTitle>
                <AlertDialogDescription>
                  You only get 1 attempt for this contest. If you exit now, your current progress
                  will be submitted and you won't be able to resume later.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-destructive hover:bg-destructive/90 text-destructive-foreground"
                  onClick={() => {
                    useContestStore.getState().finishContest(contest.id);
                    navigate("/contests");
                  }}
                >
                  Exit & Submit
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          {/*
            Leaving via Exit finishes the WHOLE contest, so without this a
            student who has finished the coding section cannot move to the
            aptitude or technical section without ending everything. Switching
            is always allowed — a section's own timer keeps running, but it
            never traps the student in the section.
          */}
          {hasOtherSections && (
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground hover:text-foreground"
              onClick={() => navigate(`/contests/${slug}/sections`)}
            >
              <LayoutGrid className="mr-2 h-4 w-4" />
              <span className="hidden sm:inline">Sections</span>
            </Button>
          )}

          <div className="h-5 w-px bg-border/50" />
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-warning" />
            <span className="font-medium text-foreground">{contest.title}</span>
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-full bg-destructive/10 px-4 py-1.5">
          <Clock className="h-4 w-4 text-destructive" />
          <LiveTimer endTime={contest.endTime} />
        </div>

        <div className="flex items-center gap-3">
          <Badge variant="outline" className="border-success/30 bg-success/10 text-success">
            <Check className="mr-1 h-3 w-3" />
            {solvedProblems.size}/{contestProblems.length}
          </Badge>
        </div>
      </header>

      {/* Problem Tabs */}
      <div className="border-b border-border/50 bg-card/30 px-4">
        <div className="flex gap-1 overflow-x-auto py-2">
          {contestProblems.map((problem, index) => {
            const isSolved = solvedProblems.has(problem.slug);
            const isActive = activeSlug === problem.slug;
            const label = String.fromCharCode(65 + index);

            return (
              <button
                key={problem.problemId}
                onClick={() => setSelectedSlug(problem.slug)}
                className={cn(
                  "flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-all",
                  isActive
                    ? "bg-primary text-primary-foreground shadow-md"
                    : isSolved
                      ? "bg-success/10 text-success hover:bg-success/20"
                      : "bg-secondary/50 text-secondary-foreground hover:bg-secondary",
                )}
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-background/20 text-xs font-bold">
                  {label}
                </span>
                <span className="hidden sm:inline">{problem.title}</span>
                <Badge
                  variant="secondary"
                  className={cn(
                    "text-xs",
                    isActive
                      ? "bg-primary-foreground/20 text-primary-foreground"
                      : "bg-background/50",
                  )}
                >
                  {problem.points}
                </Badge>
                {isSolved && !isActive && <Check className="h-4 w-4" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Split Workspace — side-by-side on desktop, stacked on mobile */}
      <div className="relative flex flex-1 flex-col overflow-hidden md:flex-row">
        {/* Problem Panel */}
        <div
          className="h-[45%] shrink-0 overflow-hidden border-b border-border/50 md:h-auto md:shrink md:border-b-0"
          style={isMobile ? undefined : { width: `${splitPosition}%` }}
        >
          {!activeProblem ? (
            <div className="flex h-full items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <ProblemPanel
              problem={activeProblem}
              submissions={mySubmissions.filter((s) => s.problem?.slug === activeSlug)}
              isLoggedIn={!!token}
            />
          )}
        </div>

        {/* Resize Handle (desktop only) */}
        <div
          className="group relative hidden w-1 cursor-col-resize bg-border/30 transition-colors hover:bg-primary md:block"
          onMouseDown={(e) => {
            e.preventDefault();
            const startX = e.clientX;
            const startPosition = splitPosition;

            const handleMouseMove = (e: MouseEvent) => {
              const delta = e.clientX - startX;
              const containerWidth = window.innerWidth;
              const newPosition = startPosition + (delta / containerWidth) * 100;
              setSplitPosition(Math.min(Math.max(newPosition, 20), 80));
            };

            const handleMouseUp = () => {
              document.removeEventListener("mousemove", handleMouseMove);
              document.removeEventListener("mouseup", handleMouseUp);
            };

            document.addEventListener("mousemove", handleMouseMove);
            document.addEventListener("mouseup", handleMouseUp);
          }}
        />

        {/* Code Editor */}
        <div
          className="relative flex-1 overflow-hidden"
          style={isMobile ? undefined : { width: `${100 - splitPosition}%` }}
        >
          <CodeEditor
            code={activeSlug ? getCode(activeSlug) : ""}
            language={language}
            onCodeChange={(next) => activeSlug && setCode(activeSlug, next)}
            onLanguageChange={setLanguage}
            onReset={() => activeSlug && resetCode(activeSlug)}
            onRun={handleRun}
            onSubmit={handleSubmit}
            isRunning={isRunning}
            isSubmitting={isSubmitting}
          />

          <ResultDrawer isOpen={resultOpen} onClose={closeResult} result={result} />
        </div>
      </div>
    </div>
  );
}
