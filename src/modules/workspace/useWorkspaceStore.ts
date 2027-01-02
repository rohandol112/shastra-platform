import { ApiError } from "@/lib/api";
import { submissionsApi } from "@/modules/submissions/api";
import type {
  RunResult,
  SampleCaseResult,
  SampleRunResult,
  SubmissionDetail,
  SubmissionStatus,
} from "@/modules/submissions/types";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export const LANGUAGES = [
  {
    value: "python",
    label: "Python 3",
    template:
      "# Read input from stdin, print the answer to stdout\nimport sys\n\ndef main():\n    data = sys.stdin.read().split()\n    # Write your code here\n\nmain()",
  },
  {
    value: "javascript",
    label: "JavaScript",
    template:
      "// Read input from stdin, print the answer to stdout\nconst data = require('fs').readFileSync(0, 'utf8').trim();\n// Write your code here\n",
  },
  {
    value: "cpp",
    label: "C++",
    template:
      "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n    // Write your code here\n    return 0;\n}",
  },
  {
    value: "java",
    label: "Java",
    template:
      "import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        // Write your code here\n    }\n}",
  },
  {
    value: "c",
    label: "C",
    template: "#include <stdio.h>\n\nint main() {\n    // Write your code here\n    return 0;\n}",
  },
  {
    value: "go",
    label: "Go",
    template:
      'package main\n\nimport (\n\t"bufio"\n\t"fmt"\n\t"os"\n)\n\nfunc main() {\n\treader := bufio.NewReader(os.Stdin)\n\t_ = reader\n\t_ = fmt.Sprint\n\t// Write your code here\n}',
  },
  {
    value: "typescript",
    label: "TypeScript",
    template:
      "// Read input from stdin, print the answer to stdout\nconst data = require('fs').readFileSync(0, 'utf8').trim();\n// Write your code here\n",
  },
  {
    value: "rust",
    label: "Rust",
    template:
      "use std::io::{self, Read};\n\nfn main() {\n    let mut input = String::new();\n    io::stdin().read_to_string(&mut input).unwrap();\n    // Write your code here\n}\n",
  },
  {
    value: "csharp",
    label: "C#",
    template:
      "using System;\n\npublic class Program {\n    public static void Main() {\n        // Read input and write your solution here\n    }\n}\n",
  },
  {
    value: "kotlin",
    label: "Kotlin",
    template:
      "import java.io.BufferedReader\nimport java.io.InputStreamReader\n\nfun main() {\n    val input = BufferedReader(InputStreamReader(System.`in`))\n    // Write your code here\n}\n",
  },
  {
    value: "swift",
    label: "Swift",
    template:
      'import Foundation\n\nlet data = String(data: FileHandle.standardInput.readDataToEndOfFile(), encoding: .utf8) ?? ""\n// Write your code here\n',
  },
  {
    value: "ruby",
    label: "Ruby",
    template:
      "# Read input from stdin, print the answer to stdout\ndata = STDIN.read.split\n# Write your code here\n",
  },
  {
    value: "php",
    label: "PHP",
    template: "<?php\n$input = trim(stream_get_contents(STDIN));\n// Write your code here\n",
  },
] as const;

export type WorkspaceResult = {
  kind: "run" | "submit" | "samples";
  status: SubmissionStatus | string;
  runtime?: string;
  memory?: string;
  stdout?: string | null;
  stderr?: string | null;
  compileOutput?: string | null;
  score?: number | null;
  testCasesPassed?: number;
  totalTestCases?: number;
  /** Per-case breakdown for a "Run against samples" execution. */
  cases?: SampleCaseResult[];
};

interface WorkspaceState {
  /** Persisted code drafts keyed by `${scope}:${problemSlug}:${language}` */
  drafts: Record<string, string>;
  /**
   * Who is editing and where. Drafts are namespaced by it, so practice work
   * never appears inside a contest and one student never sees another's code on
   * a shared lab machine. Not persisted — each page sets it on mount.
   */
  scope: string;
  language: string;

  isRunning: boolean;
  isSubmitting: boolean;
  result: WorkspaceResult | null;
  resultOpen: boolean;

  setLanguage: (language: string) => void;
  /** Namespaces drafts. Call on mount: practice passes no contestId. */
  setScope: (userId: string | null | undefined, contestId?: string | null) => void;
  /** Wipes every stored draft. Used on logout so a shared machine is clean. */
  clearDrafts: () => void;
  getCode: (problemSlug: string) => string;
  setCode: (problemSlug: string, code: string) => void;
  resetCode: (problemSlug: string) => void;

  runCode: (problemSlug: string, stdin: string) => Promise<void>;
  runSamples: (problemSlug: string, problemId: string) => Promise<void>;
  submitCode: (
    problemSlug: string,
    problemId: string,
    contestId?: string | null,
    attemptId?: string | null,
  ) => Promise<SubmissionDetail | null>;
  closeResult: () => void;
}

type PersistedWorkspace = Pick<WorkspaceState, "drafts" | "language">;

interface StoredWorkspace {
  state?: Partial<PersistedWorkspace>;
  version?: number;
}

/**
 * Drafts are namespaced by who is editing and where.
 *
 * Keying on the slug alone meant a practice attempt and a contest attempt at
 * the same problem shared one draft, so a student who had solved it in the
 * playground was handed their solution back inside the exam. It also meant two
 * students on the same lab machine shared drafts, since localStorage is per
 * browser, not per account.
 */
function draftKey(scope: string, slug: string, language: string) {
  return `${scope}:${slug}:${language}`;
}

export function makeScope(userId: string | null | undefined, contestId?: string | null): string {
  return `${userId || "anon"}:${contestId || "practice"}`;
}

/** Practice drafts are the only ones allowed to outlive the browser session. */
function isPracticeKey(key: string): boolean {
  return key.split(":")[1] === "practice";
}

/**
 * Practice drafts go to localStorage; contest drafts go to sessionStorage.
 *
 * A contest must never hand a student code they wrote somewhere else, so
 * nothing from a contest is allowed to persist across sessions. sessionStorage
 * rather than no storage at all is deliberate: it dies with the tab, so no
 * solution survives into a later sitting or to the next student on a shared
 * machine, but an accidental refresh mid-exam does not wipe the work in
 * progress — losing a student's answer to a stray F5 is the worse failure.
 */
const splitStorage = {
  getItem: (name: string): string | null => {
    if (typeof window === "undefined") return null;
    const readDrafts = (raw: string | null): Record<string, string> => {
      try {
        return JSON.parse(raw || "")?.state?.drafts ?? {};
      } catch {
        return {};
      }
    };
    const localRaw = window.localStorage.getItem(name);
    if (!localRaw) return null;

    let parsed: StoredWorkspace;
    try {
      parsed = JSON.parse(localRaw);
    } catch {
      return null;
    }
    const drafts = {
      ...readDrafts(localRaw),
      ...readDrafts(window.sessionStorage.getItem(name)),
    };
    return JSON.stringify({ ...parsed, state: { ...parsed.state, drafts } });
  },

  setItem: (name: string, value: string): void => {
    if (typeof window === "undefined") return;
    let parsed: StoredWorkspace;
    try {
      parsed = JSON.parse(value);
    } catch {
      return;
    }
    const drafts: Record<string, string> = parsed?.state?.drafts ?? {};

    const practice: Record<string, string> = {};
    const contest: Record<string, string> = {};
    for (const [k, v] of Object.entries(drafts)) {
      if (isPracticeKey(k)) practice[k] = v;
      else contest[k] = v;
    }

    window.localStorage.setItem(
      name,
      JSON.stringify({ ...parsed, state: { ...parsed.state, drafts: practice } }),
    );
    window.sessionStorage.setItem(
      name,
      JSON.stringify({ ...parsed, state: { ...parsed.state, drafts: contest } }),
    );
  },

  removeItem: (name: string): void => {
    if (typeof window === "undefined") return;
    window.localStorage.removeItem(name);
    window.sessionStorage.removeItem(name);
  },
};

function templateFor(language: string): string {
  return LANGUAGES.find((l) => l.value === language)?.template ?? "";
}

function passedFromResults(submission: SubmissionDetail): { passed?: number; total?: number } {
  const results = submission.testCaseResults;
  if (!Array.isArray(results) || results.length === 0) return {};
  const passed = results.filter((r) => r.status === "ACCEPTED" || r.status === "PASSED").length;
  return { passed, total: results.length };
}

export const useWorkspaceStore = create<WorkspaceState>()(
  persist(
    (set, get) => ({
      drafts: {},
      scope: makeScope(null, null),
      language: "python",

      isRunning: false,
      isSubmitting: false,
      result: null,
      resultOpen: false,

      setLanguage(language) {
        set({ language });
      },

      setScope(userId, contestId) {
        const next = makeScope(userId, contestId);
        if (get().scope !== next) set({ scope: next });
      },

      clearDrafts() {
        set({ drafts: {} });
      },

      getCode(problemSlug) {
        const { drafts, language, scope } = get();
        return drafts[draftKey(scope, problemSlug, language)] ?? templateFor(language);
      },

      setCode(problemSlug, code) {
        const { language, scope } = get();
        set((state) => ({
          drafts: { ...state.drafts, [draftKey(scope, problemSlug, language)]: code },
        }));
      },

      resetCode(problemSlug) {
        const { language, scope } = get();
        set((state) => ({
          drafts: {
            ...state.drafts,
            [draftKey(scope, problemSlug, language)]: templateFor(language),
          },
        }));
      },

      async runCode(problemSlug, stdin) {
        const { language } = get();
        const code = get().getCode(problemSlug);
        set({ isRunning: true, resultOpen: false, result: null });
        try {
          const run: RunResult = await submissionsApi.run({ language, code, stdin });
          set({
            isRunning: false,
            resultOpen: true,
            result: {
              kind: "run",
              status: run.status,
              runtime: `${Math.round(run.time)} ms`,
              memory: run.memory ? `${(run.memory / 1024).toFixed(1)} MB` : undefined,
              stdout: run.stdout,
              stderr: run.stderr,
              compileOutput: run.compilationError,
            },
          });
        } catch (err) {
          set({
            isRunning: false,
            resultOpen: true,
            result: {
              kind: "run",
              status: "FAILED",
              stderr:
                err instanceof ApiError ? err.message : "Code execution failed. Please try again.",
            },
          });
        }
      },

      async runSamples(problemSlug, problemId) {
        const { language } = get();
        const code = get().getCode(problemSlug);
        set({ isRunning: true, resultOpen: false, result: null });
        try {
          const run: SampleRunResult = await submissionsApi.runSamples({
            problemId,
            language,
            code,
          });
          const slowest = run.cases.reduce((m, c) => Math.max(m, c.time), 0);
          const peakMem = run.cases.reduce((m, c) => Math.max(m, c.memory), 0);
          set({
            isRunning: false,
            resultOpen: true,
            result: {
              kind: "samples",
              status: run.status,
              runtime: run.cases.length ? `${Math.round(slowest)} ms` : undefined,
              memory: peakMem ? `${(peakMem / 1024).toFixed(1)} MB` : undefined,
              compileOutput: run.compileOutput,
              stderr: run.stderr,
              cases: run.cases,
              testCasesPassed: run.passed,
              totalTestCases: run.total,
            },
          });
        } catch (err) {
          set({
            isRunning: false,
            resultOpen: true,
            result: {
              kind: "samples",
              status: "FAILED",
              stderr:
                err instanceof ApiError ? err.message : "Code execution failed. Please try again.",
            },
          });
        }
      },

      async submitCode(problemSlug, problemId, contestId, attemptId) {
        const { language } = get();
        const code = get().getCode(problemSlug);
        set({ isSubmitting: true, resultOpen: false, result: null });
        try {
          const created = await submissionsApi.create({
            problemId,
            language,
            code,
            contestId: contestId ?? undefined,
            attemptId: attemptId ?? undefined,
          });
          const verdict = await submissionsApi.waitForVerdict(created.id);
          const { passed, total } = passedFromResults(verdict);
          set({
            isSubmitting: false,
            resultOpen: true,
            result: {
              kind: "submit",
              status: verdict.status,
              runtime: verdict.time != null ? `${Math.round(verdict.time)} ms` : undefined,
              memory:
                verdict.memory != null ? `${(verdict.memory / 1024).toFixed(1)} MB` : undefined,
              stdout: verdict.stdout,
              stderr: verdict.stderr,
              compileOutput: verdict.compileOutput,
              score: verdict.score,
              testCasesPassed: passed,
              totalTestCases: total,
            },
          });
          return verdict;
        } catch (err) {
          set({
            isSubmitting: false,
            resultOpen: true,
            result: {
              kind: "submit",
              status: "FAILED",
              stderr:
                err instanceof ApiError ? err.message : "Submission failed. Please try again.",
            },
          });
          return null;
        }
      },

      closeResult() {
        set({ resultOpen: false });
      },
    }),
    {
      name: "shastra-workspace",
      // Practice -> localStorage, contest -> sessionStorage. See splitStorage.
      storage: createJSONStorage(() => splitStorage),
      // `scope` is deliberately not persisted: it is set per page from the
      // logged-in user, so it must never be restored from a previous session.
      partialize: (state) => ({ drafts: state.drafts, language: state.language }),
      // v1 drafts were keyed by slug alone, so they are not attributable to any
      // user or contest. Dropping them once on upgrade is the only safe move —
      // keeping them would leave exactly the leak this change closes.
      version: 2,
      migrate: (persisted, version) => {
        const stored = persisted as PersistedWorkspace;
        if (version < 2) return { drafts: {}, language: stored?.language ?? "python" };
        return stored;
      },
    },
  ),
);
