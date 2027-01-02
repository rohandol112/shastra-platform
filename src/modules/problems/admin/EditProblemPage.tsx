import { ApiError } from "@/lib/api";
import { adminProblemsApi } from "@/modules/problems/admin/api";
import type {
  AdminProblemDetail,
  AdminTestCase,
  InputSpecField,
} from "@/modules/problems/admin/types";
import type { Difficulty } from "@/modules/problems/types";
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";

import {
  ArrowLeft,
  Check,
  Download,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Pencil,
  Plus,
  Save,
  Trash2,
  Upload,
  Wand2,
  X,
} from "lucide-react";

import { canGenerateTestCases, useAuthStore } from "@/modules/auth/useAuthStore";
import {
  ProblemAssessmentFields,
  type ProblemAssessmentValues,
} from "@/modules/problems/admin/ProblemAssessmentFields";
import { parseTestCaseZip, uploadTestCasesInChunks } from "@/modules/problems/testcaseZip";
import { LANGUAGES } from "@/modules/workspace/useWorkspaceStore";

export function EditProblemPage() {
  const params = useParams();
  const problemId = params.id as string;

  const [problem, setProblem] = useState<AdminProblemDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Editable fields
  const [form, setForm] = useState({
    title: "",
    slug: "",
    difficulty: "MEDIUM" as Difficulty,
    statement: "",
    inputFormat: "",
    outputFormat: "",
    constraints: "",
    hints: "",
    tags: [] as string[],
    timeLimit: 1000,
    memoryLimit: 262144,
    isPublic: false,
    assessment: {
      type: "STANDARD" as ProblemAssessmentValues["type"],
      aiSubtype: null,
      aiEnabled: false,
      aiTokenBudget: 4000,
      aiSystemPrompt: "",
      aiAllowedFullCode: false,
      starterCode: "",
    } as ProblemAssessmentValues,
  });
  const [newTag, setNewTag] = useState("");
  const [examples, setExamples] = useState<EditableExample[]>([]);

  // Test cases
  const [testCases, setTestCases] = useState<AdminTestCase[]>([]);
  const [tcLoading, setTcLoading] = useState(true);
  const flushTestCasesRef = useRef<(() => Promise<boolean>) | null>(null);

  useEffect(() => {
    Promise.all([adminProblemsApi.problem(problemId), adminProblemsApi.testCases(problemId)])
      .then(([p, tcs]) => {
        setProblem(p);
        setForm({
          title: p.title,
          slug: p.slug,
          difficulty: p.difficulty,
          statement: p.statement ?? "",
          inputFormat: p.inputFormat ?? "",
          outputFormat: p.outputFormat ?? "",
          constraints: p.constraints ?? "",
          hints: p.hints ?? "",
          tags: p.tags ?? [],
          timeLimit: p.timeLimit,
          memoryLimit: p.memoryLimit,
          isPublic: p.isPublic,
          assessment: {
            type: p.type || "STANDARD",
            aiSubtype: p.aiSubtype || null,
            aiEnabled: p.aiEnabled ?? false,
            aiTokenBudget: p.aiTokenBudget ?? 4000,
            aiSystemPrompt: p.aiSystemPrompt ?? "",
            aiAllowedFullCode: p.aiAllowedFullCode ?? false,
            starterCode:
              p.starterCode && typeof p.starterCode === "object"
                ? p.starterCode
                : p.starterCode || "",
          },
        });
        setExamples(
          (p.examples ?? []).map((ex) => ({
            input: ex.input ?? "",
            output: ex.output ?? "",
            explanation: ex.explanation ?? "",
          })),
        );
        setTestCases(tcs.testCases);
      })
      .catch((err) => toast.error(err instanceof ApiError ? err.message : "Failed to load problem"))
      .finally(() => {
        setLoading(false);
        setTcLoading(false);
      });
  }, [problemId]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const testCasesSaved = (await flushTestCasesRef.current?.()) ?? true;
      await adminProblemsApi.updateProblem(problemId, {
        title: form.title,
        slug: form.slug,
        difficulty: form.difficulty,
        statement: form.statement,
        inputFormat: form.inputFormat || null,
        outputFormat: form.outputFormat || null,
        constraints: form.constraints || null,
        hints: form.hints || null,
        tags: form.tags,
        timeLimit: form.timeLimit,
        memoryLimit: form.memoryLimit,
        isPublic: form.isPublic,
        type: form.assessment.type,
        aiSubtype: form.assessment.aiSubtype,
        aiEnabled: form.assessment.aiEnabled,
        aiTokenBudget: form.assessment.aiTokenBudget,
        aiSystemPrompt: form.assessment.aiSystemPrompt || null,
        aiAllowedFullCode: form.assessment.aiAllowedFullCode,
        starterCode: form.assessment.starterCode || null,
        examples: examples
          .filter((ex) => ex.input.trim() || ex.output.trim())
          .map((ex) => ({
            input: ex.input,
            output: ex.output,
            explanation: ex.explanation.trim() || undefined,
          })),
      });
      if (testCasesSaved) {
        toast.success("Problem saved — changes are live immediately");
      } else {
        toast.warning(
          "Problem saved, but an unsaved test case could not be saved — check the Test Cases section",
        );
      }
    } catch (err) {
      if (err instanceof ApiError && err.errors?.length) {
        toast.error(
          `${err.message}: ${err.errors.map((e) => `${e.field} — ${e.message}`).join(", ")}`,
        );
      } else {
        toast.error(err instanceof ApiError ? err.message : "Save failed");
      }
    } finally {
      setSaving(false);
    }
  };

  const addTag = () => {
    const tag = newTag.trim().toLowerCase();
    if (tag && !form.tags.includes(tag)) {
      setForm({ ...form, tags: [...form.tags, tag] });
      setNewTag("");
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!problem) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4">
        <h1 className="text-xl font-bold text-foreground">Problem not found</h1>
        <Link to="/admin/problems" className="mt-4">
          <Button variant="outline">Back to Problems</Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />

      <main className="flex-1 pt-16">
        <div className="mx-auto max-w-5xl px-4 py-8 lg:px-6">
          {/* Header */}
          <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <Link to="/admin/problems" className="mb-2 inline-block">
                <Button variant="ghost" size="sm">
                  <ArrowLeft className="mr-2 h-4 w-4" />
                  Back to Problems
                </Button>
              </Link>
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-2xl font-bold text-foreground">Edit Problem</h1>
                <Badge
                  variant="outline"
                  className={
                    form.isPublic
                      ? "border-success/30 bg-success/10 text-success"
                      : "border-warning/30 bg-warning/10 text-warning"
                  }
                >
                  {form.isPublic ? "Published — edits go live instantly" : "Draft"}
                </Badge>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Link to={`/problems/${form.slug}`} target="_blank">
                <Button variant="outline">
                  <Eye className="mr-2 h-4 w-4" />
                  Preview
                </Button>
              </Link>
              <Button onClick={handleSave} disabled={saving}>
                {saving ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Save className="mr-2 h-4 w-4" />
                )}
                Save Changes
              </Button>
            </div>
          </div>

          <div className="space-y-6">
            {/* Basic info */}
            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle className="text-foreground">Basic Information</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label className="text-foreground">Title</Label>
                    <Input
                      value={form.title}
                      onChange={(e) => setForm({ ...form, title: e.target.value })}
                      className="border-input bg-background text-foreground"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-foreground">Slug</Label>
                    <Input
                      value={form.slug}
                      onChange={(e) => setForm({ ...form, slug: e.target.value })}
                      pattern="[a-z0-9-]+"
                      className="border-input bg-background font-mono text-foreground"
                    />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-2">
                    <Label className="text-foreground">Difficulty</Label>
                    <Select
                      value={form.difficulty}
                      onValueChange={(v) => setForm({ ...form, difficulty: v as Difficulty })}
                    >
                      <SelectTrigger className="border-input bg-background text-foreground">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="EASY">Easy</SelectItem>
                        <SelectItem value="MEDIUM">Medium</SelectItem>
                        <SelectItem value="HARD">Hard</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label className="text-foreground">Time Limit (ms)</Label>
                    <Input
                      type="number"
                      min={100}
                      max={15000}
                      value={form.timeLimit}
                      onChange={(e) => setForm({ ...form, timeLimit: Number(e.target.value) })}
                      className="border-input bg-background text-foreground"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-foreground">Memory Limit (KB)</Label>
                    <Input
                      type="number"
                      min={16384}
                      value={form.memoryLimit}
                      onChange={(e) => setForm({ ...form, memoryLimit: Number(e.target.value) })}
                      className="border-input bg-background text-foreground"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label className="text-foreground">Tags</Label>
                  <div className="flex flex-wrap gap-2">
                    {form.tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 rounded-full bg-secondary px-3 py-1 text-sm text-secondary-foreground"
                      >
                        {tag}
                        <button
                          type="button"
                          onClick={() =>
                            setForm({ ...form, tags: form.tags.filter((t) => t !== tag) })
                          }
                          className="ml-1 hover:text-destructive"
                        >
                          &times;
                        </button>
                      </span>
                    ))}
                    <div className="flex items-center gap-2">
                      <Input
                        value={newTag}
                        onChange={(e) => setNewTag(e.target.value)}
                        placeholder="Add tag"
                        className="w-32 border-input bg-background text-foreground"
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addTag();
                          }
                        }}
                      />
                      <Button type="button" variant="outline" size="sm" onClick={addTag}>
                        <Plus className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3 rounded-lg border border-border bg-background p-4">
                  <Switch
                    checked={form.isPublic}
                    onCheckedChange={(checked) => setForm({ ...form, isPublic: checked })}
                  />
                  <div>
                    <Label className="text-foreground">Published</Label>
                    <p className="text-xs text-muted-foreground">
                      {form.isPublic
                        ? "Visible to all students."
                        : "Hidden from students until published."}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>

            <ProblemAssessmentFields
              value={form.assessment}
              onChange={(assessment) => setForm({ ...form, assessment })}
            />

            {/* Statement */}
            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle className="text-foreground">Statement & Formats</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <Textarea
                  value={form.statement}
                  onChange={(e) => setForm({ ...form, statement: e.target.value })}
                  rows={10}
                  className="border-input bg-background text-foreground"
                />
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label className="text-muted-foreground">Input Format</Label>
                    <Textarea
                      value={form.inputFormat}
                      onChange={(e) => setForm({ ...form, inputFormat: e.target.value })}
                      rows={3}
                      className="border-input bg-background text-foreground"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-muted-foreground">Output Format</Label>
                    <Textarea
                      value={form.outputFormat}
                      onChange={(e) => setForm({ ...form, outputFormat: e.target.value })}
                      rows={3}
                      className="border-input bg-background text-foreground"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label className="text-muted-foreground">Constraints (one per line)</Label>
                  <Textarea
                    value={form.constraints}
                    onChange={(e) => setForm({ ...form, constraints: e.target.value })}
                    rows={3}
                    className="border-input bg-background font-mono text-foreground"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-muted-foreground">Hints (one per line)</Label>
                  <Textarea
                    value={form.hints}
                    onChange={(e) => setForm({ ...form, hints: e.target.value })}
                    rows={2}
                    className="border-input bg-background text-foreground"
                  />
                </div>
              </CardContent>
            </Card>

            <Card className="border-border bg-card">
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-foreground">Examples (shown to users)</CardTitle>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={examples.length >= MAX_EXAMPLES}
                  onClick={() =>
                    setExamples([...examples, { input: "", output: "", explanation: "" }])
                  }
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Add Example
                </Button>
              </CardHeader>
              <CardContent className="space-y-4">
                {examples.length === 0 ? (
                  <p className="py-4 text-center text-sm text-muted-foreground">
                    No examples. Students still see every non-hidden test case as a sample.
                  </p>
                ) : (
                  examples.map((example, index) => (
                    <div key={index} className="rounded-lg border border-border bg-background p-4">
                      <div className="mb-3 flex items-center justify-between">
                        <span className="font-medium text-foreground">Example {index + 1}</span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => setExamples(examples.filter((_, i) => i !== index))}
                          className="h-8 w-8 text-destructive hover:text-destructive"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-2">
                          <Label className="text-muted-foreground">Input</Label>
                          <Textarea
                            value={example.input}
                            onChange={(e) =>
                              setExamples(
                                examples.map((ex, i) =>
                                  i === index ? { ...ex, input: e.target.value } : ex,
                                ),
                              )
                            }
                            rows={2}
                            className="max-h-40 overflow-y-auto border-input bg-card font-mono text-foreground"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label className="text-muted-foreground">Output</Label>
                          <Textarea
                            value={example.output}
                            onChange={(e) =>
                              setExamples(
                                examples.map((ex, i) =>
                                  i === index ? { ...ex, output: e.target.value } : ex,
                                ),
                              )
                            }
                            rows={2}
                            className="max-h-40 overflow-y-auto border-input bg-card font-mono text-foreground"
                          />
                        </div>
                      </div>
                      <div className="mt-4 space-y-2">
                        <Label className="text-muted-foreground">Explanation (optional)</Label>
                        <Textarea
                          value={example.explanation}
                          onChange={(e) =>
                            setExamples(
                              examples.map((ex, i) =>
                                i === index ? { ...ex, explanation: e.target.value } : ex,
                              ),
                            )
                          }
                          rows={2}
                          className="border-input bg-card text-foreground"
                        />
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            {/* Stress-test generator — random inputs from a generator program,
                correct outputs from a reference solution, both via Judge0. */}
            <TestCaseGenerator
              problemId={problemId}
              onGenerated={(created) => setTestCases((prev) => [...prev, ...created])}
            />

            {/* Test cases — live editing, saved per row immediately */}
            <TestCaseManager
              problemId={problemId}
              testCases={testCases}
              setTestCases={setTestCases}
              loading={tcLoading}
              flushRef={flushTestCasesRef}
            />
          </div>
        </div>
      </main>
    </div>
  );
}

const MAX_EXAMPLES = 10;

type EditableExample = { input: string; output: string; explanation: string };

// ---------------------------------------------------------------------------

const ALPHA_LOWER = "abcdefghijklmnopqrstuvwxyz";

function emptyField(kind: InputSpecField["kind"]): InputSpecField {
  if (kind === "int") return { kind: "int", name: "", min: "1", max: "100" };
  if (kind === "ints")
    return { kind: "ints", count: "N", min: "1", max: "1000000000", layout: "lines" };
  return { kind: "string", minLen: "1", maxLen: "100", alphabet: ALPHA_LOWER };
}

const TEMPLATE_ARRAY: InputSpecField[] = [
  { kind: "int", name: "N", min: "1", max: "100000" },
  { kind: "int", name: "K", min: "1", max: "N" },
  { kind: "int", name: "X", min: "1", max: "1000000000000000000" },
  { kind: "ints", count: "N", min: "1", max: "1000000000", layout: "lines" },
];
const TEMPLATE_STRING: InputSpecField[] = [
  { kind: "string", minLen: "1", maxLen: "2000", alphabet: ALPHA_LOWER },
  { kind: "string", minLen: "1", maxLen: "2000", alphabet: ALPHA_LOWER },
  { kind: "int", min: "0", max: "100000" },
];

function TestCaseGenerator({
  problemId,
  onGenerated,
}: {
  problemId: string;
  onGenerated: (created: AdminTestCase[]) => void;
}) {
  const user = useAuthStore((s) => s.user);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [solutionLanguage, setSolutionLanguage] = useState("python");
  const [solutionCode, setSolutionCode] = useState("");
  const [count, setCount] = useState(10);
  const [points, setPoints] = useState(10);
  const [isHidden, setIsHidden] = useState(true);
  const [fields, setFields] = useState<InputSpecField[]>(TEMPLATE_ARRAY);

  // Scoped to super admins, college admins, and teachers (no moderators).
  if (!canGenerateTestCases(user)) return null;

  const updateField = (i: number, patch: Record<string, string>) =>
    setFields((prev) =>
      prev.map((f, idx) => (idx === i ? ({ ...f, ...patch } as InputSpecField) : f)),
    );
  const changeKind = (i: number, kind: InputSpecField["kind"]) =>
    setFields((prev) => prev.map((f, idx) => (idx === i ? emptyField(kind) : f)));
  const addField = () => setFields((prev) => [...prev, emptyField("int")]);
  const removeField = (i: number) => setFields((prev) => prev.filter((_, idx) => idx !== i));

  // Drop blank names so an int without a name never creates a "" variable.
  const payloadFields = (): InputSpecField[] =>
    fields.map((f) => (f.kind === "int" && !f.name?.trim() ? { ...f, name: undefined } : f));

  const handlePreview = async () => {
    setPreviewing(true);
    setPreview(null);
    try {
      const res = await adminProblemsApi.previewInputSpec({ fields: payloadFields() });
      setPreview(res.input);
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Could not build a sample input from this spec",
      );
    } finally {
      setPreviewing(false);
    }
  };

  const handleGenerate = async () => {
    if (!solutionCode.trim()) {
      toast.error("Paste your reference solution first");
      return;
    }
    if (fields.length === 0) {
      toast.error("Describe the input with at least one field");
      return;
    }
    setBusy(true);
    setProgress(null);
    try {
      const started = await adminProblemsApi.generateFromSolution(problemId, {
        solutionCode,
        solutionLanguage,
        spec: { fields: payloadFields() },
        count,
        isHidden,
        points,
      });
      // Bounded poll — the backend job may outlive this, in which case cases
      // still appear on refresh.
      const deadline = Date.now() + 15 * 60_000;
      let job = await adminProblemsApi.pollGenerateTestCases(started.jobId);
      while (job.status === "PENDING") {
        if (Date.now() > deadline) {
          toast.error(
            "Generation is taking longer than expected — check back in a moment and refresh.",
          );
          return;
        }
        if (job.progress) setProgress(job.progress);
        await new Promise((r) => setTimeout(r, 1500));
        job = await adminProblemsApi.pollGenerateTestCases(started.jobId);
      }
      if (job.status === "COMPLETED" && job.testCases) {
        onGenerated(job.testCases);
        const n = job.testCases.length;
        toast.success(`Generated ${n} test case${n === 1 ? "" : "s"} — added below`);
        setOpen(false);
        setSolutionCode("");
      } else {
        toast.error(job.error || "Generation failed");
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Generation failed");
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const opInput = (
    value: string,
    onChange: (v: string) => void,
    placeholder: string,
    width = "w-28",
  ) => (
    <Input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className={`h-8 ${width} border-input bg-card font-mono text-xs text-foreground`}
    />
  );

  return (
    <Card className="border-border bg-card">
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle className="text-foreground">Generate Test Cases from a Solution</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            Paste your correct solution and describe the input shape below — we create random
            inputs, run your solution to get the answers, and add the cases. No generator code
            needed.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => setOpen((v) => !v)}>
          <Wand2 className="mr-2 h-4 w-4" />
          {open ? "Close" : "Generate"}
        </Button>
      </CardHeader>
      {open && (
        <CardContent className="space-y-5">
          {/* Reference solution */}
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <Label className="text-foreground">Reference Solution</Label>
              <Select value={solutionLanguage} onValueChange={setSolutionLanguage}>
                <SelectTrigger className="h-8 w-40 border-input bg-background text-foreground">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LANGUAGES.map((l) => (
                    <SelectItem key={l.value} value={l.value}>
                      {l.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Textarea
              value={solutionCode}
              onChange={(e) => setSolutionCode(e.target.value)}
              placeholder="Reads input from stdin, prints the correct answer to stdout. Its output becomes the expected output for each generated case — so it must be correct and fast."
              rows={8}
              className="border-input bg-background font-mono text-xs text-foreground"
            />
          </div>

          {/* Input spec builder */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="text-foreground">Input Format</Label>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setFields(TEMPLATE_ARRAY)}
                >
                  Array template
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setFields(TEMPLATE_STRING)}
                >
                  String template
                </Button>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Fields are printed in order, each on its own line. A count/min/max can be a number, a
              big number like <code className="font-mono">1000000000000000000</code>, or the{" "}
              <em>name</em> of an integer field above it (e.g. an array of length{" "}
              <code className="font-mono">N</code>).
            </p>

            <div className="space-y-2">
              {fields.map((f, i) => (
                <div
                  key={i}
                  className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-background p-3"
                >
                  <Select
                    value={f.kind}
                    onValueChange={(v) => changeKind(i, v as InputSpecField["kind"])}
                  >
                    <SelectTrigger className="h-8 w-36 border-input bg-card text-foreground">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="int">Integer</SelectItem>
                      <SelectItem value="ints">Integer list</SelectItem>
                      <SelectItem value="string">String</SelectItem>
                    </SelectContent>
                  </Select>

                  {f.kind === "int" && (
                    <>
                      {opInput(
                        f.name ?? "",
                        (v) => updateField(i, { name: v }),
                        "name (opt)",
                        "w-28",
                      )}
                      <span className="text-xs text-muted-foreground">min</span>
                      {opInput(f.min, (v) => updateField(i, { min: v }), "1")}
                      <span className="text-xs text-muted-foreground">max</span>
                      {opInput(f.max, (v) => updateField(i, { max: v }), "100")}
                    </>
                  )}

                  {f.kind === "ints" && (
                    <>
                      <span className="text-xs text-muted-foreground">count</span>
                      {opInput(f.count, (v) => updateField(i, { count: v }), "N", "w-20")}
                      <span className="text-xs text-muted-foreground">min</span>
                      {opInput(f.min, (v) => updateField(i, { min: v }), "1")}
                      <span className="text-xs text-muted-foreground">max</span>
                      {opInput(f.max, (v) => updateField(i, { max: v }), "1e9")}
                      <Select value={f.layout} onValueChange={(v) => updateField(i, { layout: v })}>
                        <SelectTrigger className="h-8 w-32 border-input bg-card text-foreground">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="lines">one per line</SelectItem>
                          <SelectItem value="spaced">space-separated</SelectItem>
                        </SelectContent>
                      </Select>
                    </>
                  )}

                  {f.kind === "string" && (
                    <>
                      <span className="text-xs text-muted-foreground">len</span>
                      {opInput(f.minLen, (v) => updateField(i, { minLen: v }), "1", "w-20")}
                      <span className="text-xs text-muted-foreground">to</span>
                      {opInput(f.maxLen, (v) => updateField(i, { maxLen: v }), "2000", "w-20")}
                      <span className="text-xs text-muted-foreground">alphabet</span>
                      {opInput(f.alphabet, (v) => updateField(i, { alphabet: v }), "abc…", "w-44")}
                    </>
                  )}

                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="ml-auto h-8 w-8 text-destructive hover:text-destructive"
                    onClick={() => removeField(i)}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>

            <Button type="button" variant="outline" size="sm" onClick={addField}>
              <Plus className="mr-2 h-4 w-4" />
              Add field
            </Button>
          </div>

          {/* Sample-input preview */}
          <div className="space-y-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handlePreview}
              disabled={previewing}
            >
              {previewing ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Eye className="mr-2 h-4 w-4" />
              )}
              Preview a sample input
            </Button>
            {preview !== null && (
              <pre className="max-h-40 overflow-auto rounded-md bg-[#0d1117] p-3 font-mono text-xs text-foreground ring-1 ring-border/40">
                {preview}
              </pre>
            )}
          </div>

          {/* Controls */}
          <div className="flex flex-wrap items-center gap-6 rounded-lg border border-border bg-background p-4">
            <label className="flex items-center gap-2 text-sm text-foreground">
              How many
              <Input
                type="number"
                min={1}
                max={50}
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
                className="h-8 w-20 border-input bg-card text-foreground"
              />
            </label>
            <label className="flex items-center gap-2 text-sm text-foreground">
              Points each
              <Input
                type="number"
                min={0}
                max={100}
                value={points}
                onChange={(e) => setPoints(Number(e.target.value))}
                className="h-8 w-20 border-input bg-card text-foreground"
              />
            </label>
            <label className="flex items-center gap-2 text-sm text-foreground">
              <Switch checked={isHidden} onCheckedChange={setIsHidden} />
              Hidden
            </label>
          </div>

          <div className="flex items-center justify-end gap-3">
            {busy && progress && (
              <span className="text-sm text-muted-foreground">
                Generating {progress.done}/{progress.total}…
              </span>
            )}
            <Button onClick={handleGenerate} disabled={busy}>
              {busy ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Wand2 className="mr-2 h-4 w-4" />
              )}
              {busy ? "Generating…" : "Generate Test Cases"}
            </Button>
          </div>
        </CardContent>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------

function TestCaseManager({
  problemId,
  testCases,
  setTestCases,
  loading,
  flushRef,
}: {
  problemId: string;
  testCases: AdminTestCase[];
  setTestCases: React.Dispatch<React.SetStateAction<AdminTestCase[]>>;
  loading: boolean;
  flushRef: React.MutableRefObject<(() => Promise<boolean>) | null>;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{
    input: string;
    expectedOutput: string;
    isHidden: boolean;
    points: number;
    evaluatorType: AdminTestCase["evaluatorType"];
    evaluatorConfigText: string;
  }>({
    input: "",
    expectedOutput: "",
    isHidden: true,
    points: 10,
    evaluatorType: "EXACT_MATCH",
    evaluatorConfigText: "",
  });
  const [busy, setBusy] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [newTc, setNewTc] = useState({
    input: "",
    expectedOutput: "",
    isHidden: true,
    points: 10,
    evaluatorType: "EXACT_MATCH" as AdminTestCase["evaluatorType"],
    evaluatorConfigText: "",
  });

  const startEdit = (tc: AdminTestCase) => {
    setEditingId(tc.id);
    setDraft({
      input: tc.input,
      expectedOutput: tc.expectedOutput,
      isHidden: tc.isHidden,
      points: tc.points,
      evaluatorType: tc.evaluatorType || "EXACT_MATCH",
      evaluatorConfigText: tc.evaluatorConfig ? JSON.stringify(tc.evaluatorConfig) : "",
    });
  };

  const saveEdit = async (): Promise<boolean> => {
    if (!editingId) return true;
    setBusy(true);
    try {
      const updated = await adminProblemsApi.updateTestCase(editingId, {
        input: draft.input,
        expectedOutput: draft.expectedOutput,
        isHidden: draft.isHidden,
        points: draft.points,
        evaluatorType: draft.evaluatorType,
        evaluatorConfig: parseEvaluatorConfig(draft.evaluatorConfigText),
      });
      setTestCases((prev) => prev.map((tc) => (tc.id === editingId ? { ...tc, ...updated } : tc)));
      setEditingId(null);
      toast.success("Test case updated — live immediately");
      return true;
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Update failed");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const deleteTc = async (id: string) => {
    if (!confirm("Delete this test case?")) return;
    setBusy(true);
    try {
      await adminProblemsApi.deleteTestCase(id);
      setTestCases((prev) => prev.filter((tc) => tc.id !== id));
      if (editingId === id) setEditingId(null);
      toast.success("Test case deleted");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Delete failed");
    } finally {
      setBusy(false);
    }
  };

  const nextOrderIndex = () =>
    testCases.reduce((max, tc) => Math.max(max, tc.orderIndex ?? 0), -1) + 1;

  const toggleHidden = async (tc: AdminTestCase) => {
    setTogglingId(tc.id);
    try {
      const updated = await adminProblemsApi.updateTestCase(tc.id, { isHidden: !tc.isHidden });
      setTestCases((prev) => prev.map((t) => (t.id === tc.id ? { ...t, ...updated } : t)));
      toast.success(
        updated.isHidden
          ? "Test case is now hidden"
          : "Test case is now public — students can see it",
      );
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not change visibility");
    } finally {
      setTogglingId(null);
    }
  };

  const importZip = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      const { testCases: parsed, unpaired } = await parseTestCaseZip(file);
      if (parsed.length === 0) {
        toast.error("No valid input/output pairs found in ZIP");
        return;
      }
      const created = await uploadTestCasesInChunks(problemId, parsed, nextOrderIndex());
      setTestCases((prev) => [...prev, ...created]);
      const publicCount = created.filter((tc) => !tc.isHidden).length;
      toast.success(
        `Imported ${created.length} test cases (${publicCount} public) — live immediately`,
      );
      if (unpaired.length > 0) {
        toast.warning(
          `Skipped ${unpaired.length} file(s) with no matching input/output: ${unpaired.slice(0, 5).join(", ")}`,
        );
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "ZIP import failed");
      adminProblemsApi
        .testCases(problemId)
        .then((res) => setTestCases(res.testCases))
        .catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };

  const addNew = async (): Promise<boolean> => {
    if (!newTc.expectedOutput.trim()) {
      toast.error("Expected output is required");
      return false;
    }
    setBusy(true);
    try {
      const created = await adminProblemsApi.addTestCase(problemId, {
        input: newTc.input,
        expectedOutput: newTc.expectedOutput,
        isHidden: newTc.isHidden,
        points: newTc.points,
        evaluatorType: newTc.evaluatorType,
        evaluatorConfig: parseEvaluatorConfig(newTc.evaluatorConfigText),
        orderIndex: nextOrderIndex(),
      });
      setTestCases((prev) => [...prev, created]);
      setNewTc({
        input: "",
        expectedOutput: "",
        isHidden: true,
        points: 10,
        evaluatorType: "EXACT_MATCH",
        evaluatorConfigText: "",
      });
      setAdding(false);
      toast.success("Test case added — live immediately");
      return true;
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Add failed");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const parseEvaluatorConfig = (value: string) => {
    if (!value.trim()) return null;
    try {
      return JSON.parse(value) as Record<string, unknown>;
    } catch {
      return { pattern: value };
    }
  };
  useEffect(() => {
    flushRef.current = async () => {
      let saved = await saveEdit();
      if (adding && (newTc.input.trim() || newTc.expectedOutput.trim())) {
        saved = (await addNew()) && saved;
      }
      return saved;
    };
  });

  return (
    <Card className="border-border bg-card">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-foreground">
          Test Cases{" "}
          <span className="text-sm font-normal text-muted-foreground">({testCases.length})</span>
        </CardTitle>
        <div className="flex items-center gap-2">
          {testCases.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                adminProblemsApi
                  .exportTestCasesZip(problemId)
                  .catch((err) => toast.error(err instanceof Error ? err.message : "Export failed"))
              }
            >
              <Download className="mr-2 h-4 w-4" />
              Export ZIP
            </Button>
          )}
          <Label
            htmlFor="edit-zip-upload"
            className={busy ? "pointer-events-none opacity-50" : "cursor-pointer"}
          >
            <span className="inline-flex h-9 items-center justify-center rounded-md border border-input bg-background px-3 text-sm font-medium hover:bg-accent hover:text-accent-foreground">
              <Upload className="mr-2 h-4 w-4" />
              Import .zip
            </span>
          </Label>
          <input
            id="edit-zip-upload"
            type="file"
            accept=".zip"
            className="hidden"
            onChange={importZip}
            disabled={busy}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setAdding(true)}
            disabled={adding}
          >
            <Plus className="mr-2 h-4 w-4" />
            Add Test Case
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {loading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            {adding && (
              <div className="rounded-lg border border-primary/30 bg-background p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="font-medium text-foreground">New Test Case</span>
                  <div className="flex items-center gap-4">
                    <label className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Switch
                        checked={newTc.isHidden}
                        onCheckedChange={(v) => setNewTc({ ...newTc, isHidden: v })}
                      />
                      {newTc.isHidden ? "Hidden" : "Public (shown to students)"}
                    </label>
                    <label className="flex items-center gap-2 text-xs text-muted-foreground">
                      Points
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        value={newTc.points}
                        onChange={(e) => setNewTc({ ...newTc, points: Number(e.target.value) })}
                        className="h-8 w-20 border-input bg-card text-foreground"
                      />
                    </label>
                  </div>
                </div>
                <div className="mb-3 grid gap-3 sm:grid-cols-[180px_1fr]">
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Evaluator</Label>
                    <Select
                      value={newTc.evaluatorType}
                      onValueChange={(value) =>
                        setNewTc({
                          ...newTc,
                          evaluatorType: value as AdminTestCase["evaluatorType"],
                        })
                      }
                    >
                      <SelectTrigger className="h-8 border-input bg-card text-xs text-foreground">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="EXACT_MATCH">Exact match</SelectItem>
                        <SelectItem value="NORMALIZED_EXACT_MATCH">Normalized exact</SelectItem>
                        <SelectItem value="REGEX">Regex</SelectItem>
                        <SelectItem value="JSON">JSON values</SelectItem>
                        <SelectItem value="NUMERIC">Numeric tolerance</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">
                      Evaluator config (JSON or pattern)
                    </Label>
                    <Input
                      value={newTc.evaluatorConfigText}
                      onChange={(event) =>
                        setNewTc({ ...newTc, evaluatorConfigText: event.target.value })
                      }
                      placeholder='e.g. {"tolerance": 0.01} or ^answer:'
                      className="h-8 border-input bg-card font-mono text-xs text-foreground"
                    />
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Textarea
                    value={newTc.input}
                    onChange={(e) => setNewTc({ ...newTc, input: e.target.value })}
                    placeholder="Input"
                    rows={3}
                    className="border-input bg-card font-mono text-foreground"
                  />
                  <Textarea
                    value={newTc.expectedOutput}
                    onChange={(e) => setNewTc({ ...newTc, expectedOutput: e.target.value })}
                    placeholder="Expected output"
                    rows={3}
                    className="border-input bg-card font-mono text-foreground"
                  />
                </div>
                <div className="mt-3 flex justify-end gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setAdding(false)}
                    disabled={busy}
                  >
                    Cancel
                  </Button>
                  <Button size="sm" onClick={addNew} disabled={busy}>
                    {busy && <Loader2 className="mr-2 h-3 w-3 animate-spin" />}
                    Add
                  </Button>
                </div>
              </div>
            )}

            {testCases.length === 0 && !adding ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No test cases yet — submissions will fail until you add at least one.
              </p>
            ) : (
              testCases.map((tc, index) => (
                <div key={tc.id} className="rounded-lg border border-border bg-background p-4">
                  {editingId === tc.id ? (
                    <>
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-foreground">Test Case {index + 1}</span>
                        <div className="flex items-center gap-4">
                          <label className="flex items-center gap-2 text-xs text-muted-foreground">
                            <Switch
                              checked={draft.isHidden}
                              onCheckedChange={(v) => setDraft({ ...draft, isHidden: v })}
                            />
                            {draft.isHidden ? "Hidden" : "Public (shown to students)"}
                          </label>
                          <label className="flex items-center gap-2 text-xs text-muted-foreground">
                            Points
                            <Input
                              type="number"
                              min={0}
                              max={100}
                              value={draft.points}
                              onChange={(e) =>
                                setDraft({ ...draft, points: Number(e.target.value) })
                              }
                              className="h-8 w-20 border-input bg-card text-foreground"
                            />
                          </label>
                        </div>
                      </div>
                      <div className="mb-3 grid gap-3 sm:grid-cols-[180px_1fr]">
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">Evaluator</Label>
                          <Select
                            value={draft.evaluatorType}
                            onValueChange={(value) =>
                              setDraft({
                                ...draft,
                                evaluatorType: value as AdminTestCase["evaluatorType"],
                              })
                            }
                          >
                            <SelectTrigger className="h-8 border-input bg-card text-xs text-foreground">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="EXACT_MATCH">Exact match</SelectItem>
                              <SelectItem value="NORMALIZED_EXACT_MATCH">
                                Normalized exact
                              </SelectItem>
                              <SelectItem value="REGEX">Regex</SelectItem>
                              <SelectItem value="JSON">JSON values</SelectItem>
                              <SelectItem value="NUMERIC">Numeric tolerance</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">
                            Evaluator config (JSON or pattern)
                          </Label>
                          <Input
                            value={draft.evaluatorConfigText}
                            onChange={(event) =>
                              setDraft({ ...draft, evaluatorConfigText: event.target.value })
                            }
                            placeholder='e.g. {"tolerance": 0.01} or ^answer:'
                            className="h-8 border-input bg-card font-mono text-xs text-foreground"
                          />
                        </div>
                      </div>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <Textarea
                          value={draft.input}
                          onChange={(e) => setDraft({ ...draft, input: e.target.value })}
                          rows={3}
                          className="border-input bg-card font-mono text-foreground"
                        />
                        <Textarea
                          value={draft.expectedOutput}
                          onChange={(e) => setDraft({ ...draft, expectedOutput: e.target.value })}
                          rows={3}
                          className="border-input bg-card font-mono text-foreground"
                        />
                      </div>
                      <div className="mt-3 flex justify-end gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setEditingId(null)}
                          disabled={busy}
                        >
                          <X className="mr-1 h-3 w-3" />
                          Cancel
                        </Button>
                        <Button size="sm" onClick={saveEdit} disabled={busy}>
                          {busy ? (
                            <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                          ) : (
                            <Check className="mr-1 h-3 w-3" />
                          )}
                          Save
                        </Button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-foreground">Test Case {index + 1}</span>
                          <button
                            type="button"
                            onClick={() => toggleHidden(tc)}
                            disabled={togglingId === tc.id || busy}
                            title={
                              tc.isHidden ? "Click to make public" : "Click to hide from students"
                            }
                            className="disabled:opacity-50"
                          >
                            <Badge
                              variant="outline"
                              className={
                                tc.isHidden
                                  ? "cursor-pointer border-warning/30 bg-warning/10 text-warning"
                                  : "cursor-pointer border-success/30 bg-success/10 text-success"
                              }
                            >
                              {togglingId === tc.id ? (
                                <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                              ) : tc.isHidden ? (
                                <EyeOff className="mr-1 h-3 w-3" />
                              ) : (
                                <Globe className="mr-1 h-3 w-3" />
                              )}
                              {tc.isHidden ? "Hidden" : "Public"}
                            </Badge>
                          </button>
                          <span className="text-xs text-muted-foreground">{tc.points} pts</span>
                          <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">
                            {(tc.evaluatorType || "EXACT_MATCH").replace(/_/g, " ")}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            onClick={() => startEdit(tc)}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive hover:text-destructive"
                            onClick={() => deleteTc(tc.id)}
                            disabled={busy}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <pre className="max-h-28 overflow-auto rounded-md bg-[#0d1117] p-2.5 font-mono text-xs text-foreground">
                          {tc.input}
                        </pre>
                        <pre className="max-h-28 overflow-auto rounded-md bg-[#0d1117] p-2.5 font-mono text-xs text-foreground">
                          {tc.expectedOutput}
                        </pre>
                      </div>
                    </>
                  )}
                </div>
              ))
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
