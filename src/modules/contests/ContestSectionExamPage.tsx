import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Navbar } from "@/components/ui/navbar";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { examApi } from "@/modules/contests/api";
import type { ContestSectionKind, ExamSectionPaper, SectionResult } from "@/modules/contests/types";
import { ProtectedImage } from "@/modules/media/ProtectedImage";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";

export function ContestSectionExamPage() {
  const params = useParams();
  const slug = params.slug as string;
  const kind = (params.kind as string).toUpperCase() as ContestSectionKind;
  const navigate = useNavigate();
  const [paper, setPaper] = useState<ExamSectionPaper | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string | null>>({});
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [remaining, setRemaining] = useState<number | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<SectionResult | null>(null);

  // Guards the auto-submit so a re-render during submission cannot fire it twice.
  const submittedRef = useRef(false);

  useEffect(() => {
    examApi
      .openSection(slug, kind)
      .then((data) => {
        setPaper(data);
        setAnswers(
          data.questions.reduce((acc: Record<string, string | null>, q) => {
            acc[q.questionId] = q.selectedOptionId;
            return acc;
          }, {}),
        );
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : "Could not open this section"))
      .finally(() => setLoading(false));
  }, [slug, kind]);

  const submit = useCallback(
    async (auto: boolean) => {
      if (submittedRef.current || !paper) return;
      submittedRef.current = true;
      setSubmitting(true);
      try {
        const res = await examApi.finishSection(paper.attemptId);
        setResult(res);
        if (auto) toast.warning("Time is up — your answers were submitted automatically");
      } catch (e) {
        submittedRef.current = false;
        setSubmitting(false);
        toast.error(e instanceof ApiError ? e.message : "Could not submit this section");
      }
    },
    [paper],
  );

  // Countdown. The deadline came from the server, so a client clock skew shifts
  // only the display — the server still rejects late answers either way.
  useEffect(() => {
    if (!paper?.expiresAt || result) return;
    const deadline = new Date(paper.expiresAt).getTime();

    const tick = () => {
      const left = Math.max(0, Math.floor((deadline - Date.now()) / 1000));
      setRemaining(left);
      if (left === 0) void submit(true);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [paper?.expiresAt, result, submit]);

  const answeredCount = useMemo(
    () => Object.values(answers).filter((v) => v !== null && v !== undefined).length,
    [answers],
  );

  const choose = async (questionId: string, optionId: string) => {
    if (result) return;
    // Clicking the selected option again clears it — an unanswered question
    // scores nothing, which beats an unwanted negative mark.
    const next = answers[questionId] === optionId ? null : optionId;

    setAnswers((a) => ({ ...a, [questionId]: next }));
    setSaving((s) => ({ ...s, [questionId]: true }));
    try {
      await examApi.answer(paper!.attemptId, questionId, next);
    } catch (e) {
      // Roll the choice back so the screen never claims a save that did not happen.
      setAnswers((a) => ({ ...a, [questionId]: answers[questionId] ?? null }));
      toast.error(e instanceof ApiError ? e.message : "Could not save that answer");
    } finally {
      setSaving((s) => ({ ...s, [questionId]: false }));
    }
  };

  if (loading) {
    return (
      <Shell>
        <div className="flex justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      </Shell>
    );
  }

  if (error || !paper) {
    return (
      <Shell>
        <div className="py-20 text-center">
          <AlertTriangle className="mx-auto mb-3 h-8 w-8 text-warning" />
          <p className="mb-4 text-foreground">{error ?? "Section unavailable"}</p>
          <Button variant="outline" onClick={() => navigate(`/contests/${slug}/sections`)}>
            Back to sections
          </Button>
        </div>
      </Shell>
    );
  }

  if (result) {
    return (
      <Shell>
        <Card className="border-border bg-card">
          <CardHeader className="text-center">
            <CheckCircle2 className="mx-auto mb-2 h-10 w-10 text-success" />
            <CardTitle className="text-foreground">
              {paper.section.title} {result.status === "TIMED_OUT" ? "timed out" : "submitted"}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-center text-3xl font-bold text-foreground">
              {result.score}
              <span className="text-base font-normal text-muted-foreground">
                {" "}
                / {paper.section.totalMarks}
              </span>
            </p>
            <div className="grid grid-cols-3 gap-3 text-center text-sm">
              <Stat label="Correct" value={result.correctAnswers} tone="text-success" />
              <Stat label="Wrong" value={result.wrongAnswers} tone="text-destructive" />
              <Stat label="Unanswered" value={result.unanswered} tone="text-muted-foreground" />
            </div>
            <Button className="w-full" onClick={() => navigate(`/contests/${slug}/sections`)}>
              Back to sections
            </Button>
          </CardContent>
        </Card>
      </Shell>
    );
  }

  const question = paper.questions[current];

  return (
    <Shell>
      {/* Sticky header: timer and progress stay visible while scrolling a long question */}
      <div className="sticky top-16 z-10 -mx-4 mb-6 border-b border-border bg-background/95 px-4 py-3 backdrop-blur lg:-mx-6 lg:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="truncate font-semibold text-foreground">{paper.section.title}</h1>
            <p className="text-xs text-muted-foreground">
              {answeredCount} of {paper.questions.length} answered
            </p>
          </div>
          <div className="flex items-center gap-3">
            {remaining !== null && <Timer seconds={remaining} />}
            <Button size="sm" onClick={() => setConfirmOpen(true)} disabled={submitting}>
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Submit section
            </Button>
          </div>
        </div>
      </div>

      {/* Question navigator */}
      <div className="mb-6 flex flex-wrap gap-2">
        {paper.questions.map((q, i) => {
          const isAnswered = answers[q.questionId] != null;
          return (
            <button
              key={q.questionId}
              onClick={() => setCurrent(i)}
              aria-label={`Go to question ${i + 1}${isAnswered ? " (answered)" : ""}`}
              aria-current={i === current}
              className={cn(
                "h-9 w-9 rounded-md border text-sm font-medium transition-colors",
                i === current
                  ? "border-primary bg-primary text-primary-foreground"
                  : isAnswered
                    ? "border-success/40 bg-success/10 text-success"
                    : "border-border bg-background text-muted-foreground hover:border-primary/50",
              )}
            >
              {i + 1}
            </button>
          );
        })}
      </div>

      <Card className="border-border bg-card">
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="text-xs">
              Question {current + 1} of {paper.questions.length}
            </Badge>
            <Badge variant="outline" className="text-xs">
              +{question.marks}
              {question.negativeMarks > 0 && ` / −${question.negativeMarks}`}
            </Badge>
            {saving[question.questionId] && (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <Loader2 className="h-3 w-3 animate-spin" /> saving
              </span>
            )}
          </div>
          <CardTitle className="pt-2 text-base font-medium leading-relaxed text-foreground">
            {question.questionText}
          </CardTitle>
          {question.imageMediaId && (
            <ProtectedImage
              mediaId={question.imageMediaId}
              alt="Question diagram"
              className="mt-3 max-h-72 w-auto max-w-full rounded-md border border-border"
            />
          )}
        </CardHeader>

        <CardContent className="space-y-2">
          {question.options.map((opt) => {
            const selected = answers[question.questionId] === opt.id;
            return (
              <button
                key={opt.id}
                onClick={() => choose(question.questionId, opt.id)}
                className={cn(
                  "flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors",
                  selected
                    ? "border-primary bg-primary/10"
                    : "border-border bg-background hover:border-primary/40",
                )}
              >
                <span
                  className={cn(
                    "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold",
                    selected
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border text-muted-foreground",
                  )}
                >
                  {opt.optionKey}
                </span>
                <span className="min-w-0 flex-1">
                  {opt.optionText && (
                    <span className="block text-sm text-foreground">{opt.optionText}</span>
                  )}
                  {opt.imageMediaId && (
                    <ProtectedImage
                      mediaId={opt.imageMediaId}
                      alt={`Option ${opt.optionKey}`}
                      className={cn(
                        "max-h-40 w-auto max-w-full rounded border border-border",
                        opt.optionText && "mt-2",
                      )}
                    />
                  )}
                </span>
              </button>
            );
          })}
          <p className="pt-1 text-xs text-muted-foreground">
            Answers save as you pick them. Click a selected option again to clear it.
          </p>
        </CardContent>
      </Card>

      <div className="mt-6 flex justify-between">
        <Button
          variant="outline"
          onClick={() => setCurrent((i) => Math.max(0, i - 1))}
          disabled={current === 0}
        >
          <ChevronLeft className="mr-1 h-4 w-4" />
          Previous
        </Button>
        <Button
          variant="outline"
          onClick={() => setCurrent((i) => Math.min(paper.questions.length - 1, i + 1))}
          disabled={current === paper.questions.length - 1}
        >
          Next
          <ChevronRight className="ml-1 h-4 w-4" />
        </Button>
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Submit {paper.section.title}?</AlertDialogTitle>
            <AlertDialogDescription>
              You have answered {answeredCount} of {paper.questions.length} questions
              {answeredCount < paper.questions.length &&
                ` — ${paper.questions.length - answeredCount} will be left unanswered`}
              . You cannot reopen this section afterwards.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep working</AlertDialogCancel>
            <AlertDialogAction onClick={() => submit(false)}>Submit</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Shell>
  );
}

function Timer({ seconds }: { seconds: number }) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  const urgent = seconds <= 60;
  const low = seconds <= 300;

  return (
    <span
      className={cn(
        "flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-mono text-sm tabular-nums",
        urgent
          ? "border-destructive/40 bg-destructive/10 text-destructive"
          : low
            ? "border-warning/40 bg-warning/10 text-warning"
            : "border-border bg-card text-foreground",
      )}
      role="timer"
      aria-live={urgent ? "assertive" : "off"}
    >
      <Clock className="h-3.5 w-3.5" />
      {String(m).padStart(2, "0")}:{String(s).padStart(2, "0")}
    </span>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="rounded-lg border border-border bg-background p-3">
      <p className={cn("text-xl font-bold", tone)}>{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="flex-1 pt-16">
        <div className="mx-auto max-w-3xl px-4 py-8 lg:px-6">{children}</div>
      </main>
    </div>
  );
}
