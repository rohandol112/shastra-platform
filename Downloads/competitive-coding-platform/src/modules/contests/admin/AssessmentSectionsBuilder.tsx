import { adminAptitudeApi } from "@/modules/aptitude/api";
import type { AdminQuestionBankItem } from "@/modules/aptitude/types";
import { adminContestsApi } from "@/modules/contests/admin/api";
import type { AssessmentMode, SectionKind } from "@/modules/contests/types";
import { adminProblemsApi } from "@/modules/problems/admin/api";
import type { AdminProblem } from "@/modules/problems/admin/types";
import {
  BrainCircuit,
  Check,
  ChevronDown,
  Code2,
  FlaskConical,
  Layers3,
  Loader2,
  Save,
  Sparkles,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

interface DraftSection {
  kind: SectionKind;
  title: string;
  instructions: string;
  durationMinutes: string;
  enabled: boolean;
  questionsToServe: string;
  shuffleQuestions: boolean;
  aiTokenBudget: string;
  problemIds: string[];
  questionIds: string[];
  problemTimeLimits: Record<string, string>;
  questionTimeLimits: Record<string, string>;
}

const SECTION_META: Array<{
  kind: SectionKind;
  title: string;
  icon: typeof Code2;
  description: string;
}> = [
  { kind: "CODING", title: "Standard coding", icon: Code2, description: "Judge0 submissions" },
  {
    kind: "APTITUDE",
    title: "Aptitude MCQ",
    icon: FlaskConical,
    description: "Central aptitude bank",
  },
  {
    kind: "TECHNICAL",
    title: "Technical MCQ",
    icon: Layers3,
    description: "Central technical bank",
  },
  {
    kind: "AI_ASSISTED_CODE",
    title: "AI-assisted coding",
    icon: BrainCircuit,
    description: "Scoped AI + Judge0",
  },
  {
    kind: "PROMPT_ENGINEERING",
    title: "Prompt engineering",
    icon: Sparkles,
    description: "Visible + hidden AI tests",
  },
];

const MCQ_KINDS: SectionKind[] = ["APTITUDE", "TECHNICAL"];

function emptyDraft(kind: SectionKind): DraftSection {
  const meta = SECTION_META.find((item) => item.kind === kind)!;
  return {
    kind,
    title: meta.title,
    instructions: "",
    durationMinutes: "30",
    enabled: false,
    questionsToServe: "",
    shuffleQuestions: true,
    aiTokenBudget: "4000",
    problemIds: [],
    questionIds: [],
    problemTimeLimits: {},
    questionTimeLimits: {},
  };
}

function initialDrafts() {
  return SECTION_META.reduce(
    (all, meta) => ({ ...all, [meta.kind]: emptyDraft(meta.kind) }),
    {} as Record<SectionKind, DraftSection>,
  );
}

interface AssessmentSectionsBuilderProps {
  contestId: string;
  initialMode?: AssessmentMode;
  legacyProblems?: Array<{
    problemId: string;
    points: number;
    bonus: number;
    questionTimeLimitMinutes?: number | null;
  }>;
}

export function AssessmentSectionsBuilder({
  contestId,
  initialMode = "LEGACY",
  legacyProblems = [],
}: AssessmentSectionsBuilderProps) {
  const legacyProblemKey = legacyProblems.map((problem) => problem.problemId).join(",");
  const [drafts, setDrafts] = useState<Record<SectionKind, DraftSection>>(initialDrafts);
  const [mode, setMode] = useState<AssessmentMode>(initialMode);
  const [allProblems, setAllProblems] = useState<AdminProblem[]>([]);
  const [questions, setQuestions] = useState<AdminQuestionBankItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState<SectionKind | null>("CODING");

  useEffect(() => {
    let active = true;
    Promise.all([
      adminContestsApi.contestSections(contestId),
      adminProblemsApi.problems({ limit: 100 }),
    ])
      .then(([sections, problemResult]) => {
        if (!active) return;
        const next = initialDrafts();
        for (const section of sections) {
          const kind = section.kind;
          next[kind] = {
            kind,
            title: section.title,
            instructions: section.instructions || "",
            durationMinutes: section.durationMinutes == null ? "" : String(section.durationMinutes),
            enabled: section.isEnabled !== false,
            questionsToServe:
              section.questionsToServe == null ? "" : String(section.questionsToServe),
            shuffleQuestions: section.shuffleQuestions !== false,
            aiTokenBudget: section.aiTokenBudget == null ? "4000" : String(section.aiTokenBudget),
            problemIds: section.problems.map((problem) => problem.problemId),
            questionIds: section.questions.map((question) => question.questionId),
            problemTimeLimits: Object.fromEntries(
              section.problems.map((problem) => [
                problem.problemId,
                problem.questionTimeLimitMinutes == null
                  ? ""
                  : String(problem.questionTimeLimitMinutes),
              ]),
            ),
            questionTimeLimits: Object.fromEntries(
              section.questions.map((question) => [
                question.questionId,
                question.questionTimeLimitMinutes == null
                  ? ""
                  : String(question.questionTimeLimitMinutes),
              ]),
            ),
          };
        }
        // Existing single-list contest problems are a safe starting point when
        // an admin first enables the unified CODING section.
        if (!sections.length && legacyProblemKey)
          next.CODING.problemIds = legacyProblemKey.split(",");
        setDrafts(next);
        setAllProblems(problemResult.problems);
        setExpanded(sections[0]?.kind || (legacyProblemKey ? "CODING" : null));
      })
      .catch((err) => {
        if (active)
          toast.error(err instanceof Error ? err.message : "Could not load assessment builder");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    adminAptitudeApi
      .aptitudeQuestions()
      .then((items) => {
        if (active) setQuestions(items);
      })
      .catch(() => {
        if (active) setQuestions([]);
      });
    return () => {
      active = false;
    };
  }, [contestId, legacyProblemKey]);

  const update = (kind: SectionKind, patch: Partial<DraftSection>) =>
    setDrafts((current) => ({ ...current, [kind]: { ...current[kind], ...patch } }));
  const active = useMemo(() => SECTION_META.filter((meta) => drafts[meta.kind].enabled), [drafts]);

  const compatibleProblems = (kind: SectionKind) =>
    allProblems.filter((problem) => {
      const type = problem.type || "STANDARD";
      return kind === "CODING"
        ? type === "STANDARD"
        : kind === "AI_ASSISTED_CODE"
          ? type === "AI_ASSISTED"
          : kind === "PROMPT_ENGINEERING"
            ? type === "PROMPT_ENGINEERING"
            : false;
    });

  const updateItemTime = (kind: SectionKind, isMcq: boolean, itemId: string, value: string) => {
    update(
      kind,
      isMcq
        ? { questionTimeLimits: { ...drafts[kind].questionTimeLimits, [itemId]: value } }
        : { problemTimeLimits: { ...drafts[kind].problemTimeLimits, [itemId]: value } },
    );
  };

  const save = async () => {
    if (!active.length) {
      toast.error("Enable at least one section");
      return;
    }
    setSaving(true);
    try {
      await adminContestsApi.configureSections(
        contestId,
        active.map((meta, index) => {
          const section = drafts[meta.kind];
          return {
            kind: section.kind,
            title: section.title,
            instructions: section.instructions || null,
            orderIndex: index,
            durationMinutes: section.durationMinutes ? Number(section.durationMinutes) : null,
            enabled: true,
            questionsToServe: section.questionsToServe ? Number(section.questionsToServe) : null,
            shuffleQuestions: section.shuffleQuestions,
            aiTokenBudget:
              section.kind === "AI_ASSISTED_CODE" ? Number(section.aiTokenBudget || 4000) : null,
          };
        }),
        mode,
      );
      for (const meta of active) {
        const section = drafts[meta.kind];
        if (MCQ_KINDS.includes(section.kind)) {
          await adminContestsApi.setSectionQuestions(
            contestId,
            section.kind,
            section.questionIds.map((questionId) => ({
              questionId,
              questionTimeLimitMinutes: section.questionTimeLimits[questionId]
                ? Number(section.questionTimeLimits[questionId])
                : null,
            })),
          );
        } else {
          await adminContestsApi.setSectionProblems(
            contestId,
            section.kind,
            section.problemIds.map((problemId) => {
              const legacy = legacyProblems.find((item) => item.problemId === problemId);
              return {
                problemId,
                points: legacy?.points || 100,
                bonusPoints: legacy?.bonus || 0,
                questionTimeLimitMinutes: section.problemTimeLimits[problemId]
                  ? Number(section.problemTimeLimits[problemId])
                  : (legacy?.questionTimeLimitMinutes ?? null),
              };
            }),
          );
        }
      }
      toast.success("Assessment sections and content saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save assessment sections");
    } finally {
      setSaving(false);
    }
  };

  if (loading)
    return (
      <Card className="border-border bg-card">
        <CardContent className="flex items-center justify-center py-10">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </CardContent>
      </Card>
    );

  return (
    <Card className="border-violet-500/20 bg-violet-500/[0.02]">
      <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2 text-foreground">
            <Layers3 className="h-5 w-5 text-violet-300" />
            Unified assessment builder
          </CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            Compose standard coding, MCQs, AI-assisted coding, and prompt engineering in one
            contest. Each section has its own timer; attached items can have an optional time
            override.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Label className="whitespace-nowrap text-xs text-muted-foreground">Flow</Label>
          <Select value={mode} onValueChange={(value: AssessmentMode) => setMode(value)}>
            <SelectTrigger className="w-[150px] border-input bg-background text-xs text-foreground">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="LEGACY">Legacy / free flow</SelectItem>
              <SelectItem value="FLEXIBLE">Flexible sections</SelectItem>
              <SelectItem value="SEQUENTIAL">Sequential</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {SECTION_META.map((meta) => {
            const Icon = meta.icon;
            const section = drafts[meta.kind];
            return (
              <Button
                key={meta.kind}
                type="button"
                variant={section.enabled ? "default" : "outline"}
                size="sm"
                onClick={() => {
                  update(meta.kind, { enabled: !section.enabled });
                  setExpanded(meta.kind);
                }}
                className={cn(!section.enabled && "bg-transparent")}
              >
                <Icon className="mr-2 h-4 w-4" />
                {meta.title}
              </Button>
            );
          })}
        </div>
        {active.length === 0 && (
          <div className="rounded-lg border border-dashed border-border p-5 text-center text-sm text-muted-foreground">
            Select one or more section types above to start composing the assessment.
          </div>
        )}
        {active.map((meta, index) => {
          const section = drafts[meta.kind];
          const Icon = meta.icon;
          const isOpen = expanded === meta.kind;
          const isMcq = MCQ_KINDS.includes(meta.kind);
          const items = isMcq ? questions : compatibleProblems(meta.kind);
          const selected = isMcq ? section.questionIds : section.problemIds;
          return (
            <div key={meta.kind} className="rounded-lg border border-border bg-background/70">
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 p-3 text-left"
                onClick={() => setExpanded(isOpen ? null : meta.kind)}
              >
                <span className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-md bg-violet-500/10 text-violet-300">
                    <Icon className="h-4 w-4" />
                  </span>
                  <span>
                    <span className="block text-sm font-medium text-foreground">
                      {index + 1}. {section.title}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {meta.description} · {selected.length} attached
                    </span>
                  </span>
                </span>
                <ChevronDown
                  className={cn(
                    "h-4 w-4 text-muted-foreground transition-transform",
                    isOpen && "rotate-180",
                  )}
                />
              </button>
              {isOpen && (
                <div className="space-y-4 border-t border-border/60 p-4">
                  <div className="grid gap-3 sm:grid-cols-[1fr_150px_150px]">
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">Section title</Label>
                      <Input
                        value={section.title}
                        onChange={(event) => update(meta.kind, { title: event.target.value })}
                        className="border-input bg-card text-foreground"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground">Duration (minutes)</Label>
                      <Input
                        type="number"
                        min={1}
                        value={section.durationMinutes}
                        onChange={(event) =>
                          update(meta.kind, { durationMinutes: event.target.value })
                        }
                        className="border-input bg-card text-foreground"
                      />
                    </div>
                    {isMcq ? (
                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">Questions per paper</Label>
                        <Input
                          type="number"
                          min={1}
                          placeholder="All"
                          value={section.questionsToServe}
                          onChange={(event) =>
                            update(meta.kind, { questionsToServe: event.target.value })
                          }
                          className="border-input bg-card text-foreground"
                        />
                      </div>
                    ) : meta.kind === "AI_ASSISTED_CODE" ? (
                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">AI section budget</Label>
                        <Input
                          type="number"
                          min={100}
                          value={section.aiTokenBudget}
                          onChange={(event) =>
                            update(meta.kind, { aiTokenBudget: event.target.value })
                          }
                          className="border-input bg-card text-foreground"
                        />
                      </div>
                    ) : (
                      <div className="flex items-end gap-2 rounded-lg border border-border bg-card p-2">
                        <Switch
                          checked={section.shuffleQuestions}
                          onCheckedChange={(shuffleQuestions) =>
                            update(meta.kind, { shuffleQuestions })
                          }
                        />
                        <span className="text-xs text-muted-foreground">Shuffle paper</span>
                      </div>
                    )}
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">
                      Candidate instructions (optional)
                    </Label>
                    <Textarea
                      value={section.instructions}
                      onChange={(event) => update(meta.kind, { instructions: event.target.value })}
                      rows={2}
                      className="border-input bg-card text-foreground"
                    />
                  </div>
                  <div>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <Label className="text-xs text-muted-foreground">
                        Attach {isMcq ? "questions" : "problems"}
                      </Label>
                      <Badge variant="outline" className="border-violet-500/30 text-violet-300">
                        {selected.length} selected
                      </Badge>
                    </div>
                    {items.length === 0 ? (
                      <p className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                        {isMcq
                          ? questions.length
                            ? "No questions match this section."
                            : "No aptitude questions are available in the bank yet."
                          : "No compatible problems found. Create a problem with the matching assessment type first."}
                      </p>
                    ) : (
                      <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                        {items.map((item: AdminProblem | AdminQuestionBankItem) => {
                          const itemId = item.id;
                          const checked = selected.includes(itemId);
                          const timeValue = isMcq
                            ? section.questionTimeLimits[itemId] || ""
                            : section.problemTimeLimits[itemId] || "";
                          const defaultTime = item.questionTimeLimitMinutes;
                          return (
                            <div
                              key={itemId}
                              className={cn(
                                "rounded-md border",
                                checked
                                  ? "border-primary/50 bg-primary/5"
                                  : "border-border/60 bg-card/50",
                              )}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  const next = checked
                                    ? selected.filter((id) => id !== itemId)
                                    : [...selected, itemId];
                                  update(
                                    meta.kind,
                                    isMcq ? { questionIds: next } : { problemIds: next },
                                  );
                                }}
                                className={cn(
                                  "flex w-full items-center gap-3 rounded-md p-2 text-left",
                                  checked ? "bg-primary/10" : "hover:border-primary/50",
                                )}
                              >
                                <span
                                  className={cn(
                                    "flex h-5 w-5 items-center justify-center rounded border",
                                    checked
                                      ? "border-primary bg-primary text-primary-foreground"
                                      : "border-border text-transparent",
                                  )}
                                >
                                  <Check className="h-3 w-3" />
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-sm text-foreground">
                                    {item.title}
                                  </span>
                                  <span className="block truncate text-xs text-muted-foreground">
                                    {isMcq
                                      ? (item as AdminQuestionBankItem).category || "Question bank"
                                      : (item as AdminProblem).slug}
                                  </span>
                                </span>
                                {!isMcq && (
                                  <Badge variant="outline" className="text-[10px]">
                                    {(item as AdminProblem).type || "STANDARD"}
                                  </Badge>
                                )}
                              </button>
                              {checked && (
                                <div className="flex items-center gap-2 border-t border-border/60 px-2 py-2">
                                  <Label className="whitespace-nowrap text-[11px] text-muted-foreground">
                                    Time override (min)
                                  </Label>
                                  <Input
                                    type="number"
                                    min={1}
                                    max={20160}
                                    value={timeValue}
                                    placeholder={
                                      defaultTime ? `Default ${defaultTime}` : "No default"
                                    }
                                    onChange={(event) =>
                                      updateItemTime(meta.kind, isMcq, itemId, event.target.value)
                                    }
                                    className="h-8 w-28 border-input bg-card text-xs text-foreground"
                                  />
                                  <span className="text-[11px] text-muted-foreground">
                                    Blank uses the item default.
                                  </span>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-4">
          <p className="text-xs text-muted-foreground">
            Saving replaces this contest’s section composition. Existing legacy coding problems are
            preselected when you enable Standard coding.
          </p>
          <Button type="button" onClick={() => void save()} disabled={saving || !active.length}>
            {saving ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Save className="mr-2 h-4 w-4" />
            )}
            Save assessment
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
