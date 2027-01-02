import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DifficultyBadge } from "@/components/ui/difficulty-badge";
import { Navbar } from "@/components/ui/navbar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ApiError, apiErrorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import { adminContestsApi } from "@/modules/contests/admin/api";
import { useContestAnalysis } from "@/modules/contests/admin/queries";
import type { QuestionStat } from "@/modules/contests/admin/types";
import { SECTION_LABELS } from "@/modules/contests/types";
import { AlertTriangle, ArrowLeft, Download, Loader2, TrendingDown } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";

/** Red below 40%, amber below 70% — the thresholds a reviewer actually acts on. */
function accuracyTone(accuracy: number): string {
  if (accuracy < 40) return "text-destructive";
  if (accuracy < 70) return "text-warning";
  return "text-success";
}

export function ContestAnalysisPage() {
  const contestId = useParams().id as string;
  const { data, error: loadError, isPending: loading } = useContestAnalysis(contestId);
  const analysis = data?.analysis;
  const students = data?.students ?? [];
  const error = loadError && apiErrorMessage(loadError, "Could not load the analysis");
  const [exporting, setExporting] = useState(false);

  const exportCsv = async () => {
    setExporting(true);
    try {
      await adminContestsApi.downloadResultsCsv(
        contestId,
        `${analysis?.contest.slug ?? contestId}-results.csv`,
      );
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Export failed");
    } finally {
      setExporting(false);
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

  if (error || !analysis) {
    return (
      <Shell>
        <div className="py-20 text-center">
          <AlertTriangle className="mx-auto mb-3 h-8 w-8 text-warning" />
          <p className="text-foreground">{error ?? "Not found"}</p>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <Link to="/admin/contests" className="mb-6 inline-block">
        <Button variant="ghost" size="sm">
          <ArrowLeft className="mr-2 h-4 w-4" />
          Back to contests
        </Button>
      </Link>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">{analysis.contest.title}</h1>
          <p className="text-sm text-muted-foreground">
            {students.length} participant{students.length === 1 ? "" : "s"} ·{" "}
            {analysis.sections.length} section
            {analysis.sections.length === 1 ? "" : "s"}
          </p>
        </div>
        <Button onClick={exportCsv} disabled={exporting}>
          {exporting ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Download className="mr-2 h-4 w-4" />
          )}
          Export results
        </Button>
      </div>

      {/* Weakest topics across the whole paper — the headline for a reviewer. */}
      {analysis.weakestTopics.length > 0 && (
        <Card className="mb-6 border-border bg-card">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-foreground">
              <TrendingDown className="h-5 w-5 text-destructive" />
              Weakest topics
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              Accuracy is out of the students who were actually shown those questions, not everyone
              who sat the section.
            </p>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {analysis.weakestTopics.slice(0, 8).map((t) => (
                <div
                  key={`${t.section}-${t.topic}`}
                  className="rounded-lg border border-border bg-background px-3 py-2"
                >
                  <p className="text-xs text-muted-foreground">
                    {SECTION_LABELS[t.section] ?? t.section}
                  </p>
                  <p className="font-medium text-foreground">{t.topic}</p>
                  <p className={cn("text-sm font-bold", accuracyTone(t.accuracy))}>
                    {t.accuracy}% correct
                  </p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <Tabs defaultValue={analysis.sections[0]?.kind ?? "students"}>
        <TabsList className="flex-wrap">
          {analysis.sections.map((s) => (
            <TabsTrigger key={s.sectionId} value={s.kind}>
              {SECTION_LABELS[s.kind] ?? s.kind}
            </TabsTrigger>
          ))}
          <TabsTrigger value="students">Students</TabsTrigger>
        </TabsList>

        {analysis.sections.map((s) => (
          <TabsContent key={s.sectionId} value={s.kind} className="space-y-6 pt-4">
            <div className="grid gap-3 sm:grid-cols-4">
              <Stat label="Entered" value={s.studentsEntered} />
              <Stat label="Finished" value={`${s.studentsFinished} (${s.completionRate}%)`} />
              <Stat label="Average" value={`${s.avgScore} / ${s.totalMarks}`} />
              <Stat label="Range" value={`${s.minScore} – ${s.maxScore}`} />
            </div>

            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle className="text-foreground">By topic</CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-xs text-muted-foreground">
                      <th className="pb-2">Topic</th>
                      <th className="pb-2">Questions</th>
                      <th className="pb-2">Served</th>
                      <th className="pb-2">Correct</th>
                      <th className="pb-2">Wrong</th>
                      <th className="pb-2">Skipped</th>
                      <th className="pb-2">Accuracy</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.topics.map((t) => (
                      <tr key={t.topic} className="border-b border-border/50">
                        <td className="py-2 font-medium text-foreground">{t.topic}</td>
                        <td className="py-2 text-muted-foreground">{t.questionCount}</td>
                        <td className="py-2 text-muted-foreground">{t.servedTo}</td>
                        <td className="py-2 text-success">{t.correct}</td>
                        <td className="py-2 text-destructive">{t.wrong}</td>
                        <td className="py-2 text-muted-foreground">{t.unanswered}</td>
                        <td className={cn("py-2 font-bold", accuracyTone(t.accuracy))}>
                          {t.accuracy}%
                        </td>
                      </tr>
                    ))}
                    {s.topics.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-4 text-center text-muted-foreground">
                          No responses yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </CardContent>
            </Card>

            {s.questions.length > 0 && (
              <Card className="border-border bg-card">
                <CardHeader>
                  <CardTitle className="text-foreground">Question by question</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {s.questions.map((q) => (
                    <QuestionRow key={q.questionId} q={q} />
                  ))}
                </CardContent>
              </Card>
            )}

            {s.problems.length > 0 && (
              <Card className="border-border bg-card">
                <CardHeader>
                  <CardTitle className="text-foreground">Problems</CardTitle>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                  <table className="w-full min-w-[620px] text-sm">
                    <thead>
                      <tr className="border-b border-border text-left text-xs text-muted-foreground">
                        <th className="pb-2">Problem</th>
                        <th className="pb-2">Topic</th>
                        <th className="pb-2">Attempted</th>
                        <th className="pb-2">Solved</th>
                        <th className="pb-2">Solve rate</th>
                        <th className="pb-2">Subs / solver</th>
                      </tr>
                    </thead>
                    <tbody>
                      {s.problems.map((p) => (
                        <tr key={p.problemId} className="border-b border-border/50">
                          <td className="py-2">
                            <span className="font-medium text-foreground">{p.title}</span>
                            <DifficultyBadge difficulty={p.difficulty} />
                          </td>
                          <td className="py-2 text-muted-foreground">{p.topic}</td>
                          <td className="py-2 text-muted-foreground">{p.attemptedBy}</td>
                          <td className="py-2 text-success">{p.solvedBy}</td>
                          <td className={cn("py-2 font-bold", accuracyTone(p.solveRate))}>
                            {p.solveRate}%
                          </td>
                          <td className="py-2 text-muted-foreground">
                            {p.avgSubmissionsPerSolver}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </CardContent>
              </Card>
            )}
          </TabsContent>
        ))}

        <TabsContent value="students" className="pt-4">
          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="text-foreground">Per student</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="pb-2">#</th>
                    <th className="pb-2">UID</th>
                    <th className="pb-2">Name</th>
                    <th className="pb-2">Total</th>
                    <th className="pb-2">Coding</th>
                    <th className="pb-2">MCQ</th>
                    {analysis.sections.map((s) => (
                      <th key={s.sectionId} className="pb-2">
                        {SECTION_LABELS[s.kind] ?? s.kind}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {students.map((st) => (
                    <tr key={st.userId} className="border-b border-border/50">
                      <td className="py-2 text-muted-foreground">{st.rank}</td>
                      <td className="py-2 text-muted-foreground">{st.uid}</td>
                      <td className="py-2 font-medium text-foreground">
                        {st.name}
                        {st.isDisqualified && (
                          <Badge
                            variant="outline"
                            className="ml-2 border-destructive/30 text-destructive"
                          >
                            DQ
                          </Badge>
                        )}
                      </td>
                      <td className="py-2 font-bold text-foreground">{st.totalScore}</td>
                      <td className="py-2 text-muted-foreground">{st.codingScore}</td>
                      <td className="py-2 text-muted-foreground">{st.mcqScore}</td>
                      {analysis.sections.map((s) => {
                        const sec = st.sections.find((x) => x.kind === s.kind);
                        return (
                          <td key={s.sectionId} className="py-2 text-muted-foreground">
                            {sec ? `${sec.score} (${sec.correct}/${sec.totalQuestions})` : "—"}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  {students.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-muted-foreground">
                        Nobody has participated yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </Shell>
  );
}

/** One question with its option breakdown — which distractor pulled students. */
function QuestionRow({ q }: { q: QuestionStat }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-lg border border-border bg-background p-3">
      <button
        className="flex w-full items-start gap-3 text-left"
        onClick={() => setOpen((o) => !o)}
      >
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-foreground">{q.title || q.questionText}</p>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Badge variant="outline" className="text-xs">
              {q.topic}
            </Badge>
            <DifficultyBadge difficulty={q.difficulty} />
            <span>
              {q.correct}/{q.servedTo} correct · {q.wrong} wrong · {q.unanswered} skipped
            </span>
          </div>
        </div>
        <span className={cn("shrink-0 text-lg font-bold", accuracyTone(q.accuracy))}>
          {q.accuracy}%
        </span>
      </button>

      {open && (
        <div className="mt-3 space-y-1.5 border-t border-border pt-3">
          {q.options.map((o) => {
            const share = q.answered > 0 ? Math.round((o.chosenBy / q.answered) * 100) : 0;
            return (
              <div key={o.optionKey} className="flex items-center gap-2 text-sm">
                <span
                  className={cn(
                    "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-xs font-bold",
                    o.isCorrect
                      ? "border-success bg-success/15 text-success"
                      : "border-border text-muted-foreground",
                  )}
                >
                  {o.optionKey}
                </span>
                <span className="min-w-0 flex-1 truncate text-foreground">{o.optionText}</span>
                <div className="h-1.5 w-24 overflow-hidden rounded-full bg-border">
                  <div
                    className={cn("h-full", o.isCorrect ? "bg-success" : "bg-destructive/60")}
                    style={{ width: `${share}%` }}
                  />
                </div>
                <span className="w-14 shrink-0 text-right text-xs text-muted-foreground">
                  {o.chosenBy} ({share}%)
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-xl font-bold text-foreground">{value}</p>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="flex-1 pt-16">
        <div className="mx-auto max-w-6xl px-4 py-8 lg:px-6">{children}</div>
      </main>
    </div>
  );
}
