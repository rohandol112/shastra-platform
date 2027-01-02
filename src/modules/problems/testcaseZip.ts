import { adminProblemsApi } from "@/modules/problems/admin/api";
import type { AdminTestCase } from "@/modules/problems/admin/types";
import JSZip from "jszip";

export interface DraftTestCase {
  input: string;
  expectedOutput: string;
  isHidden: boolean;
  points: number;
  evaluatorType?: AdminTestCase["evaluatorType"];
  evaluatorConfig?: Record<string, unknown> | null;
}

export interface ParsedZip {
  testCases: DraftTestCase[];
  unpaired: string[];
}

const INPUT_DIRS = new Set(["input", "inputs", "in"]);
const OUTPUT_DIRS = new Set(["output", "outputs", "out", "answers", "answer", "ans"]);

type Role = "in" | "out";

function classify(path: string): { role: Role; key: string } | null {
  const parts = path.split("/").filter(Boolean);
  const file = parts.pop() ?? "";
  if (!file || file.startsWith(".") || parts.includes("__MACOSX")) return null;

  const lowerFile = file.toLowerCase();
  let role: Role | null = null;
  let base = file.replace(/\.[^.]+$/, "");

  if (/\.(in|input)$/i.test(lowerFile)) role = "in";
  else if (/\.(out|output|ans|answer)$/i.test(lowerFile)) role = "out";

  const dirs = [...parts];
  const parentDir = dirs[dirs.length - 1]?.toLowerCase();
  if (!role && parentDir && INPUT_DIRS.has(parentDir)) {
    role = "in";
    dirs.pop();
  } else if (!role && parentDir && OUTPUT_DIRS.has(parentDir)) {
    role = "out";
    dirs.pop();
  }

  if (!role && /\.txt$/i.test(lowerFile)) {
    if (/^in(put)?/i.test(base)) role = "in";
    else if (/^out(put)?|^ans(wer)?/i.test(base)) role = "out";
  }
  if (!role) return null;

  base = base.replace(/^(input|output|answer|in|out|ans)[-_ ]?/i, "");
  const key = [...dirs, base].join("/").toLowerCase();
  return { role, key };
}

function manifestKey(file: unknown): string {
  return String(file)
    .replace(/\.[^.]+$/, "")
    .toLowerCase();
}

export async function parseTestCaseZip(file: File): Promise<ParsedZip> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const pairs = new Map<string, { input?: string; output?: string }>();
  const flags = new Map<string, { isHidden?: unknown; points?: unknown }>();

  for (const [path, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue;
    if (/(^|\/)manifest\.json$/i.test(path)) {
      try {
        const parsed = JSON.parse(await entry.async("text"));
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item && item.file !== undefined) flags.set(manifestKey(item.file), item);
          }
        }
      } catch {
        continue;
      }
      continue;
    }
    const hit = classify(path);
    if (!hit) continue;
    const content = (await entry.async("text")).trim();
    const existing = pairs.get(hit.key) ?? {};
    pairs.set(
      hit.key,
      hit.role === "in" ? { ...existing, input: content } : { ...existing, output: content },
    );
  }

  const keys = [...pairs.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const testCases: DraftTestCase[] = [];
  const unpaired: string[] = [];
  for (const key of keys) {
    const pair = pairs.get(key)!;
    if (pair.input === undefined || pair.output === undefined) {
      unpaired.push(key);
      continue;
    }
    const flag = flags.get(key.split("/").pop() ?? key) ?? flags.get(key);
    const points =
      typeof flag?.points === "number" && flag.points >= 0 && flag.points <= 100
        ? Math.round(flag.points)
        : 10;
    testCases.push({
      input: pair.input,
      expectedOutput: pair.output,
      isHidden: flag?.isHidden !== false,
      points,
    });
  }
  return { testCases, unpaired };
}

const MAX_CASES_PER_REQUEST = 50;
const MAX_BYTES_PER_REQUEST = 8 * 1024 * 1024;

export async function uploadTestCasesInChunks(
  problemId: string,
  cases: DraftTestCase[],
  startIndex: number,
): Promise<AdminTestCase[]> {
  const created: AdminTestCase[] = [];
  let batch: (DraftTestCase & { orderIndex: number })[] = [];
  let batchBytes = 0;

  const flush = async () => {
    if (batch.length === 0) return;
    const res = await adminProblemsApi.bulkAddTestCases(problemId, batch);
    created.push(...(res?.testCases ?? []));
    batch = [];
    batchBytes = 0;
  };

  for (let i = 0; i < cases.length; i++) {
    const tc = cases[i];
    const size = tc.input.length + tc.expectedOutput.length;
    if (
      batch.length >= MAX_CASES_PER_REQUEST ||
      (batch.length > 0 && batchBytes + size > MAX_BYTES_PER_REQUEST)
    ) {
      await flush();
    }
    batch.push({ ...tc, orderIndex: startIndex + i });
    batchBytes += size;
  }
  await flush();
  return created;
}
