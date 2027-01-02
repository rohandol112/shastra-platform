import { ApiError } from "@/lib/api";
import { adminAptitudeApi } from "@/modules/aptitude/api";
import type { AptitudeBankQuestion } from "@/modules/aptitude/types";
import { adminContestsApi } from "@/modules/contests/admin/api";
import type { ContestSectionConfig } from "@/modules/contests/admin/types";
import {
  SECTION_KINDS,
  SECTION_LABELS,
  type ContestSectionKind,
  type ContestType,
} from "@/modules/contests/types";
import { adminProblemsApi } from "@/modules/problems/admin/api";
import type { AdminProblem } from "@/modules/problems/admin/types";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DifficultyBadge } from "@/components/ui/difficulty-badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Navbar } from "@/components/ui/navbar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { McqSectionEditor, type McqSectionState } from "@/modules/contests/admin/McqSectionEditor";
import { countMcqQuestions, emptyMcqSection } from "@/modules/contests/admin/mcqSection";
import {
  ArrowLeft,
  ArrowRight,
  Brain,
  Check,
  Code2,
  Cpu,
  Loader2,
  Plus,
  Save,
  Search,
  X,
} from "lucide-react";

type Step = 1 | 2 | 3;

interface SelectedProblem extends AdminProblem {
  points: number;
  bonus: number;
}

const SECTION_ICONS: Record<ContestSectionKind, typeof Code2> = {
  CODING: Code2,
  APTITUDE: Brain,
  TECHNICAL: Cpu,
};

const SECTION_BLURB: Record<ContestSectionKind, string> = {
  CODING: "Programming problems judged against test cases.",
  APTITUDE: "Quantitative, logical and verbal MCQs.",
  TECHNICAL: "Technical / CS-fundamentals MCQs.",
};

export function CreateContestPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>(1);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [progress, setProgress] = useState("");

  // Step 1: Logistics
  const [logistics, setLogistics] = useState({
    title: "",
    slug: "",
    description: "",
    startDate: "",
    startTime: "",
    endDate: "",
    endTime: "",
    durationMinutes: "120",
    type: "PUBLIC" as ContestType,
    isPublic: true,
  });

  /**
   * Which of the three sections this contest runs. None is compulsory — a
   * coding-only contest and an aptitude-only paper are both valid; students sit
   * whichever sections exist.
   */
  const [enabled, setEnabled] = useState<Record<ContestSectionKind, boolean>>({
    CODING: true,
    APTITUDE: false,
    TECHNICAL: false,
  });

  /** Per-section time limit. Null/blank = bounded only by the contest window. */
  const [durations, setDurations] = useState<Record<ContestSectionKind, string>>({
    CODING: "",
    APTITUDE: "",
    TECHNICAL: "",
  });

  /**
   * How many questions each student sits. Blank = all of them. Set it below the
   * section's total and every student gets their own random draw.
   */
  const [perStudent, setPerStudent] = useState<Record<ContestSectionKind, string>>({
    CODING: "",
    APTITUDE: "",
    TECHNICAL: "",
  });

  // Step 2: content
  const [allProblems, setAllProblems] = useState<AdminProblem[]>([]);
  const [problemsLoading, setProblemsLoading] = useState(true);
  const [selectedProblems, setSelectedProblems] = useState<SelectedProblem[]>([]);
  const [searchQuery, setSearchQuery] = useState("");

  const [bank, setBank] = useState<AptitudeBankQuestion[]>([]);
  const [bankLoading, setBankLoading] = useState(true);
  const [mcq, setMcq] = useState<Record<"APTITUDE" | "TECHNICAL", McqSectionState>>({
    APTITUDE: emptyMcqSection(),
    TECHNICAL: emptyMcqSection(),
  });

  // Step 3: Rules
  const [rules, setRules] = useState("");

  useEffect(() => {
    adminProblemsApi
      .problems({ limit: 100 })
      .then((data) => setAllProblems(data.problems))
      .catch(() => toast.error("Failed to load problems"))
      .finally(() => setProblemsLoading(false));

    adminAptitudeApi
      .aptitudeQuestionBank()
      .then((data) => setBank(Array.isArray(data) ? data : []))
      // The bank is optional — questions can still be written or uploaded.
      .catch(() => setBank([]))
      .finally(() => setBankLoading(false));
  }, []);

  const generateSlug = (title: string) =>
    title
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "");

  const activeKinds = SECTION_KINDS.filter((k) => enabled[k]);

  const availableProblems = allProblems.filter(
    (p) =>
      !selectedProblems.some((sp) => sp.id === p.id) &&
      (searchQuery === "" || p.title.toLowerCase().includes(searchQuery.toLowerCase())),
  );

  const sectionCount = (kind: ContestSectionKind) =>
    kind === "CODING"
      ? selectedProblems.length
      : countMcqQuestions(mcq[kind as "APTITUDE" | "TECHNICAL"]);

  const getDates = () => {
    const start =
      logistics.startDate && logistics.startTime
        ? new Date(`${logistics.startDate}T${logistics.startTime}`)
        : null;
    const end =
      logistics.endDate && logistics.endTime
        ? new Date(`${logistics.endDate}T${logistics.endTime}`)
        : null;
    return { start, end };
  };

  const validateStep1 = () => {
    const { start, end } = getDates();
    if (!logistics.title.trim()) return "Title is required";
    if (!logistics.description.trim()) return "Description is required";
    if (!start || !end) return "Start and end date/time are required";
    if (end <= start) return "End time must be after start time";
    const duration = Number(logistics.durationMinutes);
    if (!Number.isInteger(duration) || duration < 5 || duration > 20160)
      return "Overall assessment time must be a whole number between 5 and 20160 minutes";
    if (activeKinds.length === 0) return "Turn on at least one section";
    for (const k of activeKinds) {
      const d = durations[k].trim();
      if (d && (!Number.isFinite(Number(d)) || Number(d) <= 0)) {
        return `${SECTION_LABELS[k]} duration must be a positive number of minutes`;
      }
    }
    return null;
  };

  const validateStep2 = () => {
    const empty = activeKinds.filter((k) => sectionCount(k) === 0);
    if (empty.length > 0) {
      return `Add content to the ${empty.map((k) => SECTION_LABELS[k]).join(" and ")} section, or turn it off`;
    }
    return null;
  };

  const handleNext = () => {
    const err = step === 1 ? validateStep1() : step === 2 ? validateStep2() : null;
    if (err) {
      toast.error(err);
      return;
    }
    setStep((s) => Math.min(3, s + 1) as Step);
  };

  const handleSubmit = async () => {
    const err1 = validateStep1();
    if (err1) {
      toast.error(err1);
      setStep(1);
      return;
    }
    const err2 = validateStep2();
    if (err2) {
      toast.error(err2);
      setStep(2);
      return;
    }

    const { start, end } = getDates();
    setIsSubmitting(true);
    try {
      setProgress("Creating contest...");
      const contest = await adminContestsApi.createContest({
        title: logistics.title,
        slug: logistics.slug || generateSlug(logistics.title),
        description: logistics.description,
        startTime: start!.toISOString(),
        endTime: end!.toISOString(),
        duration: Number(logistics.durationMinutes),
        type: logistics.type,
        rules: rules || undefined,
        isPublic: logistics.isPublic,
      });

      setProgress("Setting up sections...");
      const sections: ContestSectionConfig[] = activeKinds.map((kind, i) => ({
        kind,
        title: SECTION_LABELS[kind],
        orderIndex: i,
        durationMinutes: durations[kind].trim() ? Number(durations[kind]) : null,
        enabled: true,
        questionsToServe:
          kind !== "CODING" && perStudent[kind].trim() ? Number(perStudent[kind]) : null,
        shuffleQuestions: true,
      }));
      await adminContestsApi.configureContestSections(contest.id, sections);

      if (enabled.CODING) {
        setProgress("Attaching coding problems...");
        await adminContestsApi.setSectionProblems(
          contest.id,
          "CODING",
          selectedProblems.map((p) => ({
            problemId: p.id,
            points: p.points,
            bonusPoints: p.bonus,
          })),
        );
      }

      for (const kind of ["APTITUDE", "TECHNICAL"] as const) {
        if (!enabled[kind]) continue;
        const state = mcq[kind];

        // Order matters: the bank picks land first (this call replaces the
        // section's list), then every written/uploaded batch appends onto it.
        setProgress(`Saving ${SECTION_LABELS[kind]} questions...`);
        await adminContestsApi.setSectionQuestions(
          contest.id,
          kind,
          state.picked.map((q) => ({
            questionId: q.questionId,
            marks: q.marks,
            negativeMarks: q.negativeMarks,
          })),
        );

        if (state.written.length > 0) {
          await adminContestsApi.importSectionQuestions(
            contest.id,
            kind,
            {
              questions: state.written.map((q) => ({
                title: q.title,
                questionText: q.questionText,
                category: q.category,
                difficulty: q.difficulty,
                marks: q.marks,
                negativeMarks: q.negativeMarks,
                explanation: q.explanation || undefined,
                topic: q.topic || undefined,
                imageMediaId: q.imageMediaId ?? null,
                options: q.options.map((o) => ({
                  optionText: o.optionText,
                  isCorrect: o.isCorrect,
                  imageMediaId: o.imageMediaId ?? null,
                })),
              })),
            },
            { append: true },
          );
        }

        for (const upload of state.uploads) {
          // Text and CSV both go over as `csv`; only JSON needs parsing here.
          const payload =
            upload.format === "json" ? { questions: JSON.parse(upload.raw) } : { csv: upload.raw };
          await adminContestsApi.importSectionQuestions(contest.id, kind, payload as never, {
            append: true,
            // The server does the drawing, so the selection is not something the
            // browser can influence.
            limit: upload.limit,
          });
        }
      }

      toast.success(
        `Contest created as DRAFT with ${activeKinds.map((k) => `${SECTION_LABELS[k]} (${sectionCount(k)})`).join(", ")}`,
      );
      navigate("/admin/contests");
    } catch (error) {
      setIsSubmitting(false);
      setProgress("");
      if (error instanceof ApiError && error.errors?.length) {
        toast.error(`${error.message}: ${error.errors.map((e) => e.message).join(", ")}`);
      } else {
        toast.error(error instanceof ApiError ? error.message : "Failed to create contest");
      }
    }
  };

  const steps = [
    { number: 1, label: "Logistics & Sections" },
    { number: 2, label: "Content" },
    { number: 3, label: "Rules & Review" },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />

      <main className="flex-1 pt-16">
        <div className="mx-auto max-w-4xl px-4 py-8 lg:px-6">
          <Link to="/admin/contests" className="mb-6 inline-block">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="mr-2 h-4 w-4" />
              Back to Contests
            </Button>
          </Link>

          <h1 className="mb-8 text-2xl font-bold text-foreground">Create Contest</h1>

          {/* Stepper */}
          <div className="mb-8">
            <div className="flex items-center justify-between">
              {steps.map((s, index) => (
                <div key={s.number} className="flex flex-1 items-center">
                  <div className="flex items-center">
                    <div
                      className={cn(
                        "flex h-10 w-10 items-center justify-center rounded-full border-2 font-medium",
                        step >= s.number
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background text-muted-foreground",
                      )}
                    >
                      {step > s.number ? <Check className="h-5 w-5" /> : s.number}
                    </div>
                    <span
                      className={cn(
                        "ml-3 hidden text-sm font-medium sm:block",
                        step >= s.number ? "text-foreground" : "text-muted-foreground",
                      )}
                    >
                      {s.label}
                    </span>
                  </div>
                  {index < steps.length - 1 && (
                    <div
                      className={cn(
                        "mx-4 h-px flex-1",
                        step > s.number ? "bg-primary" : "bg-border",
                      )}
                    />
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Step 1: Logistics + sections */}
          {step === 1 && (
            <div className="space-y-6">
              <Card className="border-border bg-card">
                <CardHeader>
                  <CardTitle className="text-foreground">Contest Logistics</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label className="text-foreground">Title</Label>
                      <Input
                        value={logistics.title}
                        onChange={(e) =>
                          setLogistics({
                            ...logistics,
                            title: e.target.value,
                            slug: generateSlug(e.target.value),
                          })
                        }
                        placeholder="Placement Mock 1"
                        className="border-input bg-background text-foreground"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-foreground">Slug</Label>
                      <Input
                        value={logistics.slug}
                        onChange={(e) => setLogistics({ ...logistics, slug: e.target.value })}
                        placeholder="placement-mock-1"
                        className="border-input bg-background text-foreground"
                      />
                    </div>
                  </div>

                  <div className="max-w-sm space-y-2">
                    <Label className="text-foreground">Overall assessment time (minutes)</Label>
                    <Input
                      type="number"
                      min={5}
                      max={20160}
                      value={logistics.durationMinutes}
                      onChange={(e) =>
                        setLogistics({ ...logistics, durationMinutes: e.target.value })
                      }
                      className="border-input bg-background text-foreground"
                    />
                    <p className="text-xs text-muted-foreground">
                      Global candidate cap. The schedule window and section timers can still end
                      earlier.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-foreground">Description</Label>
                    <Textarea
                      value={logistics.description}
                      onChange={(e) => setLogistics({ ...logistics, description: e.target.value })}
                      placeholder="Full placement-pattern mock: aptitude, technical and coding."
                      rows={3}
                      className="border-input bg-background text-foreground"
                    />
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label className="text-foreground">Start Date &amp; Time</Label>
                      <div className="flex gap-2">
                        <Input
                          type="date"
                          value={logistics.startDate}
                          onChange={(e) =>
                            setLogistics({ ...logistics, startDate: e.target.value })
                          }
                          className="border-input bg-background text-foreground"
                        />
                        <Input
                          type="time"
                          value={logistics.startTime}
                          onChange={(e) =>
                            setLogistics({ ...logistics, startTime: e.target.value })
                          }
                          className="border-input bg-background text-foreground"
                        />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label className="text-foreground">End Date &amp; Time</Label>
                      <div className="flex gap-2">
                        <Input
                          type="date"
                          value={logistics.endDate}
                          onChange={(e) => setLogistics({ ...logistics, endDate: e.target.value })}
                          className="border-input bg-background text-foreground"
                        />
                        <Input
                          type="time"
                          value={logistics.endTime}
                          onChange={(e) => setLogistics({ ...logistics, endTime: e.target.value })}
                          className="border-input bg-background text-foreground"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-foreground">Contest Type</Label>
                    <Select
                      value={logistics.type}
                      onValueChange={(v) => setLogistics({ ...logistics, type: v as ContestType })}
                    >
                      <SelectTrigger className="w-[220px] border-input bg-background text-foreground">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="PUBLIC">Public — open to everyone</SelectItem>
                        <SelectItem value="PRIVATE">Private — invite only</SelectItem>
                        <SelectItem value="COLLEGE">College</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </CardContent>
              </Card>

              <Card className="border-border bg-card">
                <CardHeader>
                  <CardTitle className="text-foreground">Sections</CardTitle>
                  <p className="text-sm text-muted-foreground">
                    Turn on any combination — one, two, or all three. Leave a section off and it
                    simply is not part of this contest.
                  </p>
                </CardHeader>
                <CardContent className="space-y-3">
                  {SECTION_KINDS.map((kind) => {
                    const Icon = SECTION_ICONS[kind];
                    return (
                      <div
                        key={kind}
                        className={cn(
                          "flex flex-wrap items-center gap-4 rounded-lg border p-4 transition-colors",
                          enabled[kind]
                            ? "border-primary/40 bg-primary/5"
                            : "border-border bg-background",
                        )}
                      >
                        <Icon
                          className={cn(
                            "h-5 w-5 shrink-0",
                            enabled[kind] ? "text-primary" : "text-muted-foreground",
                          )}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-foreground">{SECTION_LABELS[kind]}</p>
                          <p className="text-xs text-muted-foreground">{SECTION_BLURB[kind]}</p>
                        </div>

                        {enabled[kind] && (
                          <div className="flex flex-wrap items-center gap-4">
                            <label className="flex items-center gap-2 text-xs text-muted-foreground">
                              Time limit
                              <Input
                                type="number"
                                min={1}
                                placeholder="whole contest"
                                value={durations[kind]}
                                onChange={(e) =>
                                  setDurations({ ...durations, [kind]: e.target.value })
                                }
                                className="h-8 w-32 border-input bg-card text-foreground"
                              />
                              min
                            </label>

                            {kind !== "CODING" && (
                              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                                Per student
                                <Input
                                  type="number"
                                  min={1}
                                  placeholder="all"
                                  value={perStudent[kind]}
                                  onChange={(e) =>
                                    setPerStudent({ ...perStudent, [kind]: e.target.value })
                                  }
                                  className="h-8 w-24 border-input bg-card text-foreground"
                                />
                                questions
                              </label>
                            )}
                          </div>
                        )}

                        <Switch
                          checked={enabled[kind]}
                          onCheckedChange={(v) => setEnabled({ ...enabled, [kind]: v })}
                          aria-label={`Enable ${SECTION_LABELS[kind]} section`}
                        />
                      </div>
                    );
                  })}
                  <p className="text-xs text-muted-foreground">
                    Leave a time limit blank to let that section run for the whole contest window.
                    Leave &quot;per student&quot; blank to give everyone every question — set it
                    lower than the section total and each student sits their own random draw, in
                    their own order.
                  </p>
                </CardContent>
              </Card>
            </div>
          )}

          {/* Step 2: content per section */}
          {step === 2 && (
            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle className="text-foreground">Section Content</CardTitle>
              </CardHeader>
              <CardContent>
                {activeKinds.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">
                    No sections enabled — go back and turn one on.
                  </p>
                ) : (
                  <Tabs defaultValue={activeKinds[0]}>
                    <TabsList>
                      {activeKinds.map((kind) => (
                        <TabsTrigger key={kind} value={kind}>
                          {SECTION_LABELS[kind]}
                          <Badge variant="outline" className="ml-2 text-xs">
                            {sectionCount(kind)}
                          </Badge>
                        </TabsTrigger>
                      ))}
                    </TabsList>

                    {enabled.CODING && (
                      <TabsContent value="CODING" className="space-y-6 pt-4">
                        <div className="space-y-2">
                          {selectedProblems.length === 0 ? (
                            <p className="py-4 text-center text-sm text-muted-foreground">
                              No problems selected yet — pick from the library below.
                            </p>
                          ) : (
                            selectedProblems.map((problem, index) => (
                              <div
                                key={problem.id}
                                className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-background p-3"
                              >
                                <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary/10 text-sm font-bold text-primary">
                                  {String.fromCharCode(65 + index)}
                                </span>
                                <p className="min-w-0 flex-1 truncate font-medium text-foreground">
                                  {problem.title}
                                </p>
                                <DifficultyBadge difficulty={problem.difficulty} />
                                <label className="flex items-center gap-1 text-xs text-muted-foreground">
                                  Points
                                  <Input
                                    type="number"
                                    min={0}
                                    max={1000}
                                    value={problem.points}
                                    onChange={(e) =>
                                      setSelectedProblems(
                                        selectedProblems.map((p) =>
                                          p.id === problem.id
                                            ? { ...p, points: Number(e.target.value) }
                                            : p,
                                        ),
                                      )
                                    }
                                    className="h-8 w-20 border-input bg-card text-foreground"
                                  />
                                </label>
                                <label className="flex items-center gap-1 text-xs text-muted-foreground">
                                  Bonus
                                  <Input
                                    type="number"
                                    min={0}
                                    max={500}
                                    value={problem.bonus}
                                    onChange={(e) =>
                                      setSelectedProblems(
                                        selectedProblems.map((p) =>
                                          p.id === problem.id
                                            ? { ...p, bonus: Number(e.target.value) }
                                            : p,
                                        ),
                                      )
                                    }
                                    className="h-8 w-20 border-input bg-card text-foreground"
                                  />
                                </label>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 text-destructive"
                                  onClick={() =>
                                    setSelectedProblems(
                                      selectedProblems.filter((p) => p.id !== problem.id),
                                    )
                                  }
                                >
                                  <X className="h-4 w-4" />
                                </Button>
                              </div>
                            ))
                          )}
                        </div>

                        <div>
                          <div className="relative mb-3 max-w-md">
                            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                            <Input
                              placeholder="Search problems..."
                              value={searchQuery}
                              onChange={(e) => setSearchQuery(e.target.value)}
                              className="border-input bg-background pl-9 text-foreground"
                            />
                          </div>

                          {problemsLoading ? (
                            <div className="flex items-center justify-center py-8">
                              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                            </div>
                          ) : availableProblems.length === 0 ? (
                            <p className="py-6 text-center text-sm text-muted-foreground">
                              {allProblems.length === 0
                                ? "No problems in the library yet."
                                : "No matching problems."}
                            </p>
                          ) : (
                            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                              {availableProblems.map((problem) => (
                                <div
                                  key={problem.id}
                                  className="flex items-center justify-between rounded-lg border border-border bg-background p-3 transition-colors hover:bg-card"
                                >
                                  <div className="min-w-0">
                                    <p className="truncate font-medium text-foreground">
                                      {problem.title}
                                    </p>
                                    <div className="mt-1 flex items-center gap-2">
                                      <DifficultyBadge difficulty={problem.difficulty} />
                                      {!problem.isPublic && (
                                        <Badge
                                          variant="outline"
                                          className="border-warning/30 bg-warning/10 text-xs text-warning"
                                        >
                                          Draft
                                        </Badge>
                                      )}
                                    </div>
                                  </div>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() =>
                                      setSelectedProblems([
                                        ...selectedProblems,
                                        { ...problem, points: 100, bonus: 0 },
                                      ])
                                    }
                                  >
                                    <Plus className="mr-1 h-4 w-4" />
                                    Add
                                  </Button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </TabsContent>
                    )}

                    {(["APTITUDE", "TECHNICAL"] as const).map(
                      (kind) =>
                        enabled[kind] && (
                          <TabsContent key={kind} value={kind} className="pt-4">
                            <McqSectionEditor
                              kind={kind}
                              state={mcq[kind]}
                              onChange={(next) => setMcq({ ...mcq, [kind]: next })}
                              bank={bank}
                              bankLoading={bankLoading}
                            />
                          </TabsContent>
                        ),
                    )}
                  </Tabs>
                )}
              </CardContent>
            </Card>
          )}

          {/* Step 3: Rules & Review */}
          {step === 3 && (
            <div className="space-y-6">
              <Card className="border-border bg-card">
                <CardHeader>
                  <CardTitle className="text-foreground">Rules (optional)</CardTitle>
                </CardHeader>
                <CardContent>
                  <Textarea
                    value={rules}
                    onChange={(e) => setRules(e.target.value)}
                    placeholder={"1. No plagiarism\n2. Individual participation only"}
                    rows={5}
                    className="border-input bg-background text-foreground"
                  />
                </CardContent>
              </Card>

              <Card className="border-border bg-card">
                <CardHeader>
                  <CardTitle className="text-foreground">Review</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <ReviewRow label="Title" value={logistics.title || "—"} />
                  <ReviewRow label="Slug" value={logistics.slug || "—"} />
                  <ReviewRow
                    label="Starts"
                    value={
                      logistics.startDate && logistics.startTime
                        ? new Date(`${logistics.startDate}T${logistics.startTime}`).toLocaleString()
                        : "—"
                    }
                  />
                  <ReviewRow
                    label="Ends"
                    value={
                      logistics.endDate && logistics.endTime
                        ? new Date(`${logistics.endDate}T${logistics.endTime}`).toLocaleString()
                        : "—"
                    }
                  />
                  <ReviewRow
                    label="Overall time"
                    value={`${logistics.durationMinutes || "—"} minutes`}
                  />
                  <ReviewRow label="Type" value={logistics.type} />

                  <div className="flex gap-3">
                    <span className="w-24 shrink-0 text-muted-foreground">Sections</span>
                    <div className="space-y-1">
                      {activeKinds.map((kind) => (
                        <p key={kind} className="text-foreground">
                          {SECTION_LABELS[kind]} — {sectionCount(kind)}{" "}
                          {kind === "CODING" ? "problem(s)" : "question(s)"}
                          {durations[kind].trim()
                            ? `, ${durations[kind]} min`
                            : ", whole contest window"}
                        </p>
                      ))}
                    </div>
                  </div>

                  <p className="pt-2 text-xs text-muted-foreground">
                    The contest is created as a DRAFT — schedule it from the contests page when
                    you&apos;re ready.
                  </p>
                </CardContent>
              </Card>
            </div>
          )}

          {/* Navigation */}
          <div className="mt-8 flex items-center justify-between gap-4">
            <Button
              variant="outline"
              onClick={() => setStep((s) => Math.max(1, s - 1) as Step)}
              disabled={step === 1 || isSubmitting}
            >
              <ArrowLeft className="mr-2 h-4 w-4" />
              Back
            </Button>

            {isSubmitting && progress && (
              <span className="truncate text-xs text-muted-foreground">{progress}</span>
            )}

            {step < 3 ? (
              <Button onClick={handleNext}>
                Next
                <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            ) : (
              <Button onClick={handleSubmit} disabled={isSubmitting}>
                {isSubmitting ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Save className="mr-2 h-4 w-4" />
                )}
                {isSubmitting ? "Creating..." : "Create Contest"}
              </Button>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

function ReviewRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-3">
      <span className="w-24 shrink-0 text-muted-foreground">{label}</span>
      <span className="text-foreground">{value}</span>
    </div>
  );
}
