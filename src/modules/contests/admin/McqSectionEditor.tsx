import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DifficultyBadge } from "@/components/ui/difficulty-badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/lib/api";
import type { AptitudeBankQuestion } from "@/modules/aptitude/types";
import { adminContestsApi } from "@/modules/contests/admin/api";
import type { BulkRowError } from "@/modules/contests/admin/types";
import { type ContestSectionKind, SECTION_LABELS } from "@/modules/contests/types";
import { ImageUploader } from "@/modules/media/ImageUploader";
import { ProtectedImage } from "@/modules/media/ProtectedImage";
import type { Difficulty } from "@/modules/problems/types";
import {
  AlertTriangle,
  FileCheck2,
  ImageIcon,
  Loader2,
  Plus,
  Search,
  Upload,
  X,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";

/** A question typed into the form — not yet written to the shared bank. */
export interface WrittenQuestion {
  key: string;
  title: string;
  questionText: string;
  category: string;
  difficulty: Difficulty;
  marks: number;
  negativeMarks: number;
  explanation: string;
  /** Sub-section used to group results: SQL, DSA, OS, Quant... */
  topic: string;
  /** Diagram for the question stem, uploaded via /api/media. */
  imageMediaId?: string | null;
  options: { optionText: string; isCorrect: boolean; imageMediaId?: string | null }[];
}

/** A question chosen from the existing bank. */
export interface PickedQuestion {
  questionId: string;
  title: string;
  questionText: string;
  category: string;
  difficulty: Difficulty;
  marks: number;
  negativeMarks: number;
}

/**
 * A pending bulk upload, kept as the raw text the admin supplied.
 *
 * Deliberately not parsed in the browser: the server already owns the parser,
 * and re-implementing it here is how the two drift apart and start disagreeing
 * about which rows are valid.
 */
export interface PendingUpload {
  id: string;
  label: string;
  format: "csv" | "json" | "text";
  raw: string;
  /** How many valid questions the file contains. */
  validCount: number;
  /**
   * Draw this many at random from the file instead of using all of it, so one
   * bank can feed several contests without every paper being identical.
   * undefined = import everything.
   */
  limit?: number;
  errors: BulkRowError[];
}

export interface McqSectionState {
  picked: PickedQuestion[];
  written: WrittenQuestion[];
  uploads: PendingUpload[];
}

export const emptyMcqSection = (): McqSectionState => ({ picked: [], written: [], uploads: [] });

export function countMcqQuestions(state: McqSectionState): number {
  return (
    state.picked.length +
    state.written.length +
    // A limited upload contributes only the number that will actually be drawn.
    state.uploads.reduce((sum, u) => sum + Math.min(u.limit ?? u.validCount, u.validCount), 0)
  );
}

const CATEGORIES = ["QUANTITATIVE", "LOGICAL", "VERBAL", "BRAIN_TEASER", "TECHNICAL"];
const DIFFICULTIES: Difficulty[] = ["EASY", "MEDIUM", "HARD"];

const CSV_TEMPLATE =
  "question,optionA,optionB,optionC,optionD,correct,difficulty,marks,explanation\n" +
  '"If a train covers 60 km, then 40 km, what is the total?",80 km,100 km,120 km,90 km,B,EASY,4,"60+40=100"';

/** The plain-text question-bank layout, blocks separated by a blank line. */
const TEXT_TEMPLATE = `What is the time complexity of binary search?
A) O(n)
B) O(log n)
C) O(n log n)
D) O(1)
ANSWER: B

Which data structure backs recursion?
A) Queue
B) Heap
C) Stack
D) Array
ANSWER: C`;

const blankOptions = () => [
  { optionText: "", isCorrect: true, imageMediaId: null as string | null },
  { optionText: "", isCorrect: false, imageMediaId: null as string | null },
  { optionText: "", isCorrect: false, imageMediaId: null as string | null },
  { optionText: "", isCorrect: false, imageMediaId: null as string | null },
];

export function McqSectionEditor({
  kind,
  state,
  onChange,
  bank,
  bankLoading,
}: {
  kind: ContestSectionKind;
  state: McqSectionState;
  onChange: (next: McqSectionState) => void;
  bank: AptitudeBankQuestion[];
  bankLoading: boolean;
}) {
  const defaultCategory = kind === "TECHNICAL" ? "TECHNICAL" : "QUANTITATIVE";

  // --- Write tab ---
  const [draft, setDraft] = useState<Omit<WrittenQuestion, "key">>({
    title: "",
    questionText: "",
    category: defaultCategory,
    difficulty: "MEDIUM",
    marks: 10,
    negativeMarks: 0,
    explanation: "",
    topic: "",
    imageMediaId: null,
    options: blankOptions(),
  });

  // --- Upload tab ---
  const [rawUpload, setRawUpload] = useState("");
  const [checking, setChecking] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // --- Bank tab ---
  const [search, setSearch] = useState("");

  const pickedIds = useMemo(() => new Set(state.picked.map((p) => p.questionId)), [state.picked]);

  const availableBank = useMemo(
    () =>
      bank.filter(
        (q) =>
          !pickedIds.has(q.id) &&
          (search === "" ||
            q.title?.toLowerCase().includes(search.toLowerCase()) ||
            q.questionText?.toLowerCase().includes(search.toLowerCase())),
      ),
    [bank, pickedIds, search],
  );

  const addWritten = () => {
    // A diagram-only question is valid ("identify this circuit"), so text is
    // only required when there is no image to carry the question.
    if (!draft.questionText.trim() && !draft.imageMediaId) {
      return toast.error("Add question text or an image");
    }
    const filled = draft.options.filter((o) => o.optionText.trim() || o.imageMediaId);
    if (filled.length < 2) return toast.error("Give at least 2 options");
    if (!filled.some((o) => o.isCorrect)) {
      return toast.error("Mark one option as correct");
    }

    onChange({
      ...state,
      written: [
        ...state.written,
        {
          ...draft,
          key: `w-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          title: draft.title.trim() || draft.questionText.trim().slice(0, 80) || "Image question",
          options: filled,
        },
      ],
    });
    setDraft({
      title: "",
      questionText: "",
      category: draft.category,
      difficulty: draft.difficulty,
      marks: draft.marks,
      negativeMarks: draft.negativeMarks,
      explanation: "",
      // Topic is intentionally sticky: an admin typing twenty SQL questions
      // should not have to retype the topic each time.
      topic: draft.topic,
      imageMediaId: null,
      options: blankOptions(),
    });
    toast.success("Question added");
  };

  /**
   * PDFs are extracted server-side; the returned text is staged and shown so the
   * admin can see exactly what was read out of the file before saving.
   */
  const validatePdf = async (file: File) => {
    setChecking(true);
    try {
      const preview = await adminContestsApi.previewSectionImportPdf(kind, file);
      if (!preview.extractedText || preview.valid === 0) {
        toast.error(preview.errors?.[0]?.message ?? "No questions found in that PDF");
        if (preview.extractedText) setRawUpload(preview.extractedText);
        return;
      }

      setRawUpload(preview.extractedText);
      onChange({
        ...state,
        uploads: [
          ...state.uploads,
          {
            id: `u-${Date.now()}`,
            label: file.name,
            format: "text",
            raw: preview.extractedText,
            validCount: preview.valid,
            errors: preview.errors,
          },
        ],
      });
      if (fileRef.current) fileRef.current.value = "";
      toast.success(
        preview.errors.length
          ? `${preview.valid} questions read from the PDF — ${preview.errors.length} skipped`
          : `${preview.valid} questions read from the PDF`,
      );
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not read that PDF");
    } finally {
      setChecking(false);
    }
  };

  /** Validates the pasted upload server-side before it is allowed into the section. */
  const validateUpload = async (text: string, label: string) => {
    const trimmed = text.trim();
    if (!trimmed) return toast.error("Nothing to upload");

    const looksJson = trimmed.startsWith("[") || trimmed.startsWith("{");
    // Question-bank text: lettered options followed by an ANSWER line.
    const looksText = /^\s*(?:ANSWER|ANS|CORRECT(?:\s+ANSWER)?)\s*[:-]/im.test(trimmed);
    const format: PendingUpload["format"] = looksJson ? "json" : looksText ? "text" : "csv";

    let payload: { csv: string } | { questions: unknown[] };
    if (looksJson) {
      try {
        const parsed = JSON.parse(trimmed);
        payload = { questions: Array.isArray(parsed) ? parsed : (parsed.questions ?? []) };
      } catch {
        return toast.error("That looks like JSON but does not parse");
      }
    } else {
      // Text and CSV both travel as `csv`; the server sniffs which it is.
      payload = { csv: trimmed };
    }

    setChecking(true);
    try {
      const preview = await adminContestsApi.previewSectionImport(kind, payload);
      if (preview.valid === 0) {
        toast.error(preview.errors[0]?.message ?? "No valid questions found");
        return;
      }

      onChange({
        ...state,
        uploads: [
          ...state.uploads,
          {
            id: `u-${Date.now()}`,
            label,
            format,
            raw: trimmed,
            validCount: preview.valid,
            errors: preview.errors,
          },
        ],
      });
      setRawUpload("");
      if (fileRef.current) fileRef.current.value = "";
      toast.success(
        preview.errors.length
          ? `${preview.valid} questions ready — ${preview.errors.length} row(s) skipped`
          : `${preview.valid} questions ready`,
      );
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not validate the upload");
    } finally {
      setChecking(false);
    }
  };

  const total = countMcqQuestions(state);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {total === 0
            ? `No ${SECTION_LABELS[kind].toLowerCase()} questions yet.`
            : `${total} question${total === 1 ? "" : "s"} in this section.`}
        </p>
      </div>

      {/* Everything currently staged for this section */}
      {total > 0 && (
        <div className="space-y-2 rounded-lg border border-border bg-background p-3">
          {state.picked.map((q) => (
            <StagedRow
              key={q.questionId}
              text={q.title || q.questionText}
              origin="Bank"
              difficulty={q.difficulty}
              marks={q.marks}
              onMarks={(marks) =>
                onChange({
                  ...state,
                  picked: state.picked.map((p) =>
                    p.questionId === q.questionId ? { ...p, marks } : p,
                  ),
                })
              }
              onRemove={() =>
                onChange({
                  ...state,
                  picked: state.picked.filter((p) => p.questionId !== q.questionId),
                })
              }
            />
          ))}

          {state.written.map((q) => (
            <StagedRow
              key={q.key}
              text={q.title || q.questionText}
              origin="Written"
              difficulty={q.difficulty}
              marks={q.marks}
              onMarks={(marks) =>
                onChange({
                  ...state,
                  written: state.written.map((w) => (w.key === q.key ? { ...w, marks } : w)),
                })
              }
              onRemove={() =>
                onChange({ ...state, written: state.written.filter((w) => w.key !== q.key) })
              }
            />
          ))}

          {state.uploads.map((u) => (
            <div
              key={u.id}
              className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-card p-3"
            >
              <FileCheck2 className="h-4 w-4 shrink-0 text-success" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{u.label}</p>
                <p className="text-xs text-muted-foreground">
                  {u.limit != null && u.limit < u.validCount
                    ? `${u.limit} drawn at random from ${u.validCount}`
                    : `${u.validCount} question${u.validCount === 1 ? "" : "s"}`}
                  {" · "}
                  {u.format.toUpperCase()}
                  {u.errors.length > 0 && ` · ${u.errors.length} row(s) skipped`}
                </p>

                <label className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  Use
                  <Input
                    type="number"
                    min={1}
                    max={u.validCount}
                    placeholder={String(u.validCount)}
                    value={u.limit ?? ""}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      const next =
                        raw === "" ? undefined : Math.max(1, Math.min(u.validCount, Number(raw)));
                      onChange({
                        ...state,
                        uploads: state.uploads.map((x) =>
                          x.id === u.id ? { ...x, limit: next } : x,
                        ),
                      });
                    }}
                    className="h-7 w-20 border-input bg-background text-foreground"
                  />
                  of {u.validCount}, picked at random. Leave blank to use them all.
                </label>
                {u.errors.length > 0 && (
                  <ul className="mt-1 space-y-0.5">
                    {u.errors.slice(0, 3).map((e) => (
                      <li key={e.row} className="flex items-start gap-1 text-xs text-warning">
                        <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                        Row {e.row}: {e.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-destructive"
                onClick={() =>
                  onChange({ ...state, uploads: state.uploads.filter((x) => x.id !== u.id) })
                }
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </div>
      )}

      <Tabs defaultValue="write">
        <TabsList>
          <TabsTrigger value="write">Write</TabsTrigger>
          <TabsTrigger value="upload">Bulk upload</TabsTrigger>
          <TabsTrigger value="bank">From bank</TabsTrigger>
        </TabsList>

        {/* ---- Write one question ---- */}
        <TabsContent value="write" className="space-y-4 pt-4">
          <div className="space-y-2">
            <Label className="text-foreground">Question</Label>
            <Textarea
              value={draft.questionText}
              onChange={(e) => setDraft({ ...draft, questionText: e.target.value })}
              placeholder="A train covers 60 km in 45 minutes. What is its average speed?"
              rows={3}
              className="border-input bg-background text-foreground"
            />
            <QuestionImageField
              label="Diagram for this question (optional)"
              mediaId={draft.imageMediaId ?? null}
              onChange={(mediaId) => setDraft({ ...draft, imageMediaId: mediaId })}
            />
          </div>

          <div className="space-y-2">
            <Label className="text-foreground">
              Options — click the circle to mark the correct one
            </Label>
            {draft.options.map((opt, i) => (
              <div key={i} className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        options: draft.options.map((o, j) => ({ ...o, isCorrect: j === i })),
                      })
                    }
                    aria-label={`Mark option ${String.fromCharCode(65 + i)} correct`}
                    className={
                      "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold transition-colors " +
                      (opt.isCorrect
                        ? "border-success bg-success/15 text-success"
                        : "border-border text-muted-foreground hover:border-primary")
                    }
                  >
                    {String.fromCharCode(65 + i)}
                  </button>
                  <Input
                    value={opt.optionText}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        options: draft.options.map((o, j) =>
                          j === i ? { ...o, optionText: e.target.value } : o,
                        ),
                      })
                    }
                    placeholder={`Option ${String.fromCharCode(65 + i)}`}
                    className="border-input bg-background text-foreground"
                  />
                </div>
                <div className="pl-9">
                  <QuestionImageField
                    label={`Image for option ${String.fromCharCode(65 + i)}`}
                    mediaId={opt.imageMediaId ?? null}
                    onChange={(mediaId) =>
                      setDraft({
                        ...draft,
                        options: draft.options.map((o, j) =>
                          j === i ? { ...o, imageMediaId: mediaId } : o,
                        ),
                      })
                    }
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <Label className="text-foreground">Topic (optional)</Label>
            <Input
              value={draft.topic}
              onChange={(e) => setDraft({ ...draft, topic: e.target.value })}
              placeholder={
                kind === "TECHNICAL" ? "SQL, DSA, OS, Networks..." : "Quant, Logical, Verbal..."
              }
              className="border-input bg-background text-foreground"
              list="mcq-topic-suggestions"
            />
            {/* Suggests topics already used in this section, so the same bucket
                is not split by a typo ("SQL" vs "Sql") in the report. */}
            <datalist id="mcq-topic-suggestions">
              {[...new Set(state.written.map((w) => w.topic).filter(Boolean))].map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
            <p className="text-xs text-muted-foreground">
              Groups the results. Questions sharing a topic are reported together, so you can see
              how the cohort did on {kind === "TECHNICAL" ? "SQL versus OS" : "Quant versus Verbal"}
              .
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <div className="space-y-2">
              <Label className="text-foreground">Category</Label>
              <Select
                value={draft.category}
                onValueChange={(v) => setDraft({ ...draft, category: v })}
              >
                <SelectTrigger className="border-input bg-background text-foreground">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c.replace("_", " ")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label className="text-foreground">Difficulty</Label>
              <Select
                value={draft.difficulty}
                onValueChange={(v) => setDraft({ ...draft, difficulty: v as Difficulty })}
              >
                <SelectTrigger className="border-input bg-background text-foreground">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DIFFICULTIES.map((d) => (
                    <SelectItem key={d} value={d}>
                      {d}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label className="text-foreground">Marks</Label>
              <Input
                type="number"
                min={1}
                value={draft.marks}
                onChange={(e) => setDraft({ ...draft, marks: Number(e.target.value) })}
                className="border-input bg-background text-foreground"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-foreground">Negative</Label>
              <Input
                type="number"
                min={0}
                step={0.25}
                value={draft.negativeMarks}
                onChange={(e) => setDraft({ ...draft, negativeMarks: Number(e.target.value) })}
                className="border-input bg-background text-foreground"
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label className="text-foreground">Explanation (optional)</Label>
            <Textarea
              value={draft.explanation}
              onChange={(e) => setDraft({ ...draft, explanation: e.target.value })}
              rows={2}
              className="border-input bg-background text-foreground"
            />
          </div>

          <Button onClick={addWritten}>
            <Plus className="mr-2 h-4 w-4" />
            Add question
          </Button>
        </TabsContent>

        {/* ---- Bulk upload ---- */}
        <TabsContent value="upload" className="space-y-4 pt-4">
          <p className="text-sm text-muted-foreground">
            Paste a question bank, CSV, or a JSON array — or choose a file. The format is detected
            for you. Everything is checked before it is saved, and bad blocks are reported rather
            than silently dropped.
          </p>
          <p className="text-xs text-muted-foreground">
            Accepts <code>.txt</code>, <code>.aiken</code>, <code>.csv</code>, <code>.json</code>{" "}
            and <code>.pdf</code>. Question-bank text is the question, then lettered options (
            <code>A)</code>, <code>B)</code> …), then <code>ANSWER: B</code>. A blank line between
            questions is optional.
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.json,.txt,.aiken,.md,.pdf"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                // A PDF is binary — reading it as text yields garbage, so it goes
                // to the server, which extracts the text and hands it back.
                if (file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf") {
                  void validatePdf(file);
                  return;
                }
                const text = await file.text();
                setRawUpload(text);
                void validateUpload(text, file.name);
              }}
            />
            <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={checking}>
              <Upload className="mr-2 h-4 w-4" />
              Choose file
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setRawUpload(TEXT_TEMPLATE)}>
              Text template
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setRawUpload(CSV_TEMPLATE)}>
              CSV template
            </Button>
          </div>

          <Textarea
            value={rawUpload}
            onChange={(e) => setRawUpload(e.target.value)}
            rows={10}
            placeholder={TEXT_TEMPLATE}
            className="border-input bg-background font-mono text-xs text-foreground"
          />

          <Button onClick={() => validateUpload(rawUpload, "Pasted upload")} disabled={checking}>
            {checking ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <FileCheck2 className="mr-2 h-4 w-4" />
            )}
            {checking ? "Checking..." : "Check & add"}
          </Button>
        </TabsContent>

        {/* ---- Pick from the existing bank ---- */}
        <TabsContent value="bank" className="space-y-4 pt-4">
          <div className="relative max-w-md">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search the question bank..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="border-input bg-background pl-9 text-foreground"
            />
          </div>

          {bankLoading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : availableBank.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {bank.length === 0
                ? "The question bank is empty — write or upload questions instead."
                : "No matches."}
            </p>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {availableBank.map((q) => (
                <div
                  key={q.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background p-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {q.title || q.questionText}
                    </p>
                    <div className="mt-1 flex items-center gap-2">
                      <DifficultyBadge difficulty={q.difficulty} />
                      <Badge variant="outline" className="text-xs">
                        {String(q.category || "").replace("_", " ")}
                      </Badge>
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      onChange({
                        ...state,
                        picked: [
                          ...state.picked,
                          {
                            questionId: q.id,
                            title: q.title,
                            questionText: q.questionText,
                            category: q.category,
                            difficulty: q.difficulty,
                            marks: q.points ?? 10,
                            negativeMarks: q.negativePoints ?? 0,
                          },
                        ],
                      })
                    }
                  >
                    <Plus className="mr-1 h-4 w-4" />
                    Add
                  </Button>
                </div>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

/**
 * Upload-or-clear for one diagram.
 *
 * Uploads happen immediately (the API validates format and the 200 KB cap and
 * returns a media id), so what is held here is only the id. Nothing is stored
 * against the question until the contest is saved — an image attached to a
 * question the admin then abandons simply stays unreferenced.
 */
function QuestionImageField({
  label,
  mediaId,
  onChange,
}: {
  label: string;
  mediaId: string | null;
  onChange: (mediaId: string | null) => void;
}) {
  if (mediaId) {
    return (
      <div className="flex items-center gap-2 rounded-md border border-border bg-background p-2">
        <ProtectedImage mediaId={mediaId} alt={label} className="h-14 w-14 rounded object-cover" />
        <span className="flex-1 truncate text-xs text-muted-foreground">Image attached</span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-7 w-7 text-destructive"
          aria-label={`Remove ${label}`}
          onClick={() => onChange(null)}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <ImageIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      <span className="text-xs text-muted-foreground">{label}</span>
      <ImageUploader purpose="problem_image" onUploadSuccess={(id) => onChange(id)} />
    </div>
  );
}

function StagedRow({
  text,
  origin,
  difficulty,
  marks,
  onMarks,
  onRemove,
}: {
  text: string;
  origin: string;
  difficulty: Difficulty;
  marks: number;
  onMarks: (marks: number) => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-card p-3">
      <Badge variant="outline" className="shrink-0 text-xs">
        {origin}
      </Badge>
      <p className="min-w-0 flex-1 truncate text-sm text-foreground">{text}</p>
      <DifficultyBadge difficulty={difficulty} />
      <label className="flex items-center gap-1 text-xs text-muted-foreground">
        Marks
        <Input
          type="number"
          min={1}
          value={marks}
          onChange={(e) => onMarks(Number(e.target.value))}
          className="h-8 w-20 border-input bg-background text-foreground"
        />
      </label>
      <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={onRemove}>
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}
