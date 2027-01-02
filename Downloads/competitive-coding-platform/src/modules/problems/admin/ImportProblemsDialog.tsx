import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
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
import { ApiError } from "@/lib/api";
import { adminProblemsApi } from "@/modules/problems/admin/api";
import type { ImportResult } from "@/modules/problems/admin/types";
import { Download, FileJson, Loader2, Upload } from "lucide-react";
import { useState, type ChangeEvent } from "react";
import { toast } from "sonner";

const STANDARD_IMPORT_TEMPLATE = JSON.stringify(
  {
    format: "shastra.problem.v1",
    publish: false,
    problems: [
      {
        title: "Language-neutral sample",
        slug: "language-neutral-sample",
        type: "STANDARD",
        difficulty: "MEDIUM",
        tags: ["arrays"],
        statement: "Describe the task here in Markdown.",
        inputFormat: "Describe the input shape.",
        outputFormat: "Describe the output shape.",
        constraints: "1 <= n <= 100000",
        questionTimeLimitMinutes: null,
        sourceLimit: 50000,
        examples: [{ input: "1", output: "1", explanation: "Explain the example." }],
        // Use one string for every language or a map for language-specific
        // scaffolds. No language is required by the import format.
        starterCode: {
          cpp: "// starter code",
          python: "# starter code",
          java: "// starter code",
          javascript: "// starter code",
          typescript: "// starter code",
          c: "/* starter code */",
          go: "// starter code",
          rust: "// starter code",
          csharp: "// starter code",
          kotlin: "// starter code",
          swift: "// starter code",
          ruby: "# starter code",
          php: "<?php // starter code",
        },
        assessment: {
          type: "STANDARD",
          aiSubtype: null,
          aiEnabled: false,
          aiTokenBudget: null,
          aiSystemPrompt: null,
          aiAllowedFullCode: false,
        },
        testCases: [
          {
            input: "1",
            expectedOutput: "1",
            isHidden: false,
            points: 10,
            evaluatorType: "EXACT_MATCH",
            evaluatorConfig: null,
          },
        ],
      },
    ],
  },
  null,
  2,
);

export function ImportProblemsDialog({ onImported }: { onImported: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [publish, setPublish] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);

  // "From API" tab
  const [source, setSource] = useState<"leetcode" | "codeforces">("leetcode");
  const [refsText, setRefsText] = useState("");

  // "Paste JSON" tab
  const [jsonText, setJsonText] = useState("");

  const handleFetch = async () => {
    const refs = refsText
      .split(/[\n,]/)
      .map((r) => r.trim())
      .filter(Boolean);
    if (refs.length === 0) {
      toast.error(
        source === "leetcode"
          ? "Enter problem slugs (e.g. two-sum)"
          : "Enter problem ids (e.g. 1850A)",
      );
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const res = await adminProblemsApi.importFetch(source, refs, publish);
      setResult(res);
      toast.success(`Imported ${res.imported} problems`);
      onImported();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Import failed");
    } finally {
      setBusy(false);
    }
  };

  const importJsonPayload = async (parsed: unknown) => {
    const problems = Array.isArray(parsed)
      ? parsed
      : parsed &&
          typeof parsed === "object" &&
          Array.isArray((parsed as { problems?: unknown[] }).problems)
        ? (parsed as { problems: unknown[] }).problems
        : [parsed];
    if (
      problems.length === 0 ||
      problems.some((problem) => !problem || typeof problem !== "object")
    ) {
      toast.error("The import must contain at least one problem object");
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const res = await adminProblemsApi.importProblems(problems, publish);
      setResult(res);
      toast.success(`Imported ${res.imported} problems`);
      onImported();
    } catch (err) {
      if (err instanceof ApiError && err.errors?.length) {
        toast.error(`${err.message}: ${err.errors[0].field} — ${err.errors[0].message}`);
      } else {
        toast.error(err instanceof ApiError ? err.message : "Import failed");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleJson = async () => {
    try {
      await importJsonPayload(JSON.parse(jsonText));
    } catch {
      toast.error("Invalid JSON");
    }
  };

  const handleJsonFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      setJsonText(JSON.stringify(parsed, null, 2));
      await importJsonPayload(parsed);
    } catch {
      toast.error("That file is not valid JSON");
    }
  };

  const downloadTemplate = () => {
    const blob = new Blob([STANDARD_IMPORT_TEMPLATE], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "shastra-problem-v1.template.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Download className="mr-2 h-4 w-4" />
          Import
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto border-border/50 bg-card sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-foreground">Import Problems</DialogTitle>
          <DialogDescription>
            Import one standard JSON package for standard coding, AI-assisted coding, and prompt
            engineering. Starter code can be a language map, so the format is not Java-specific.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="api">
          <TabsList className="bg-background">
            <TabsTrigger value="api">From LeetCode / Codeforces</TabsTrigger>
            <TabsTrigger value="json">Standard JSON</TabsTrigger>
          </TabsList>

          <TabsContent value="api" className="space-y-4 pt-2">
            <div className="space-y-2">
              <Label className="text-foreground">Source</Label>
              <Select
                value={source}
                onValueChange={(v) => setSource(v as "leetcode" | "codeforces")}
              >
                <SelectTrigger className="border-input bg-background text-foreground">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="leetcode">LeetCode</SelectItem>
                  <SelectItem value="codeforces">Codeforces</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label className="text-foreground">
                {source === "leetcode"
                  ? "Problem slugs (one per line)"
                  : "Problem ids (one per line)"}
              </Label>
              <Textarea
                value={refsText}
                onChange={(e) => setRefsText(e.target.value)}
                placeholder={source === "leetcode" ? "two-sum\nadd-two-numbers" : "1850A\n4A"}
                rows={5}
                className="border-input bg-background font-mono text-sm text-foreground"
              />
            </div>
            <Button onClick={handleFetch} disabled={busy} className="w-full">
              {busy ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Download className="mr-2 h-4 w-4" />
              )}
              Fetch & Import
            </Button>
          </TabsContent>

          <TabsContent value="json" className="space-y-4 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background p-3">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <FileJson className="h-4 w-4 text-violet-300" />
                <span>
                  <code>shastra.problem.v1</code> · one format for every assessment type
                </span>
              </div>
              <Button type="button" variant="ghost" size="sm" onClick={downloadTemplate}>
                Download template
              </Button>
            </div>
            <div className="space-y-2">
              <Label className="text-foreground">
                Standard JSON package (array, single problem, or package wrapper)
              </Label>
              <Textarea
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
                placeholder='{"format":"shastra.problem.v1","problems":[{"title":"...","type":"PROMPT_ENGINEERING","statement":"...","testCases":[...]}]}'
                rows={8}
                className="border-input bg-background font-mono text-xs text-foreground"
              />
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Label
                htmlFor="standard-json-upload"
                className="flex h-10 cursor-pointer items-center justify-center rounded-md border border-input bg-background px-3 text-sm font-medium text-foreground hover:bg-accent"
              >
                <Upload className="mr-2 h-4 w-4" />
                Choose JSON & import
              </Label>
              <input
                id="standard-json-upload"
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={handleJsonFile}
              />
              <Button onClick={handleJson} disabled={busy}>
                {busy ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Download className="mr-2 h-4 w-4" />
                )}
                Import pasted JSON
              </Button>
            </div>
          </TabsContent>
        </Tabs>

        <label className="flex items-center gap-3 rounded-lg border border-border bg-background p-3 text-sm">
          <Switch checked={publish} onCheckedChange={setPublish} />
          <span className="text-foreground">
            Publish immediately
            <span className="block text-xs text-muted-foreground">
              Off = imported as drafts for review
            </span>
          </span>
        </label>

        {result && (
          <div className="rounded-lg border border-success/30 bg-success/5 p-3 text-sm">
            <p className="font-medium text-foreground">
              Imported {result.imported} · Skipped {result.skipped}
            </p>
            {result.problems.slice(0, 5).map((p) => (
              <p key={p.id} className="text-xs text-muted-foreground">
                ✓ {p.title} ({p.testCases} test cases)
              </p>
            ))}
            {result.errors.slice(0, 3).map((e, i) => (
              <p key={i} className="text-xs text-destructive">
                ✗ {e.title}: {e.reason}
              </p>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
