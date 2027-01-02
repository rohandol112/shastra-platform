import { useMemo } from "react";
import { marked } from "marked";
import DOMPurify from "dompurify";
import { cn } from "@/lib/utils";

marked.setOptions({ gfm: true, breaks: true });

const THINKING_BLOCK_PATTERNS = [
  /<think(?:ing)?\b[^>]*>[\s\S]*?<\/think(?:ing)?>/gi,
  /<\|(?:think|thinking|reasoning)\|>[\s\S]*?<\|(?:end|\/)(?:think|thinking|reasoning)\|>/gi,
];
const LEADING_THINKING_LABEL =
  /^\s*(?:thinking process|chain of thought|internal reasoning|reasoning)\s*:/i;
const FINAL_ANSWER_LABEL = /(?:^|\n)\s*(?:final answer|final response|answer|response)\s*:\s*/i;
const UNTAGGED_REASONING_MARKERS = [
  /self[- ]correction(?:\/refinement)?\s+during\s+thought/i,
  /final\s+check\s+of\s+the\s+prompt/i,
  /output\s+generation/i,
  /all\s+constraints\s+met/i,
  /\bproceeds?\s*\.?(?:\s|$)/i,
  /the\s+user\s+is\s+asking\s+for/i,
  /i\s+(?:need|will|should)\s+(?:to\s+)?(?:provide|respond|answer|draft|structure)/i,
];
const GENERATED_ANSWER_MARKER =
  /\[\s*(?:output\s+generation|final\s+answer|final\s+response)\s*\][^\n]*\n?/gi;

export function stripThinkingForDisplay(content: string | null | undefined) {
  let value = String(content ?? "");
  for (const pattern of THINKING_BLOCK_PATTERNS) value = value.replace(pattern, "");
  value = value.trim();
  if (LEADING_THINKING_LABEL.test(value)) {
    const finalAnswer = value.match(FINAL_ANSWER_LABEL);
    if (!finalAnswer || finalAnswer.index == null) return "";
    value = value.slice(finalAnswer.index + finalAnswer[0].length).trim();
  }
  const reasoningMarkerCount = UNTAGGED_REASONING_MARKERS.reduce(
    (count, pattern) => count + (pattern.test(value) ? 1 : 0),
    0,
  );
  if (reasoningMarkerCount >= 2) {
    const sections = [...value.matchAll(GENERATED_ANSWER_MARKER)];
    const lastSection = sections.at(-1);
    if (lastSection?.index != null) {
      value = value.slice(lastSection.index + lastSection[0].length).trim();
      value = value.replace(/^\s*(?:\([^\n]{0,120}\)\s*)?(?:[-:>]\s*)?/i, "").trim();
    } else {
      return "";
    }
  }
  return value;
}

// Problem text and AI guidance often write powers as 2^(attempt - 1) or
// 2^{attempt - 1}. Turn that small notation into superscript without touching
// fenced or inline code, then sanitize the generated HTML below.
function renderExponentNotation(content: string) {
  return content
    .split(/(```[\s\S]*?```|`[^`\n]+`)/g)
    .map((segment, index) => {
      if (index % 2 === 1) return segment;
      return segment.replace(
        /\^(\([^()\n]{1,80}\)|\{[^{}\n]{1,80}\}|\d+(?:\.\d+)?)/g,
        (_match, rawExponent: string) => {
          const exponent =
            rawExponent.length >= 2 && (rawExponent.startsWith("(") || rawExponent.startsWith("{"))
              ? rawExponent.slice(1, -1)
              : rawExponent;
          return `<sup>${exponent}</sup>`;
        },
      );
    })
    .join("");
}

// Renders markdown (problem statements, formats, constraints) as styled HTML.
// The app has no Tailwind typography plugin, so element styling is applied via
// child selectors here. Output is sanitized before it ever hits the DOM.
const MD_CLASSES =
  "text-sm leading-relaxed text-foreground/90 " +
  "[&_p]:my-2 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0 " +
  "[&_strong]:font-semibold [&_strong]:text-foreground " +
  "[&_em]:italic " +
  "[&_sup]:align-super [&_sup]:text-[0.7em] " +
  "[&_code]:rounded [&_code]:bg-muted [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.85em] [&_code]:text-primary " +
  "[&_pre]:my-3 [&_pre]:max-w-full [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-[#0d1117] [&_pre]:p-3 " +
  "[&_pre_code]:whitespace-pre [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_pre_code]:text-foreground " +
  "[&_h1]:mb-2 [&_h1]:mt-4 [&_h1]:text-xl [&_h1]:font-bold [&_h1]:text-foreground " +
  "[&_h2]:mb-2 [&_h2]:mt-4 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-foreground " +
  "[&_h3]:mb-1.5 [&_h3]:mt-3 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:text-foreground " +
  "[&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:my-1 " +
  "[&_a]:text-primary [&_a]:underline [&_a]:underline-offset-2 " +
  "[&_blockquote]:my-2 [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground " +
  "[&_hr]:my-4 [&_hr]:border-border/50 " +
  "[&_table]:my-3 [&_table]:w-full [&_table]:border-collapse [&_table]:text-sm " +
  "[&_th]:border [&_th]:border-border [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_th]:font-semibold " +
  "[&_td]:border [&_td]:border-border [&_td]:px-2 [&_td]:py-1";

export function Markdown({
  content,
  className,
  hideThinking = false,
}: {
  content: string | null | undefined;
  className?: string;
  hideThinking?: boolean;
}) {
  const html = useMemo(() => {
    const normalized = hideThinking ? stripThinkingForDisplay(content) : String(content ?? "");
    const raw = marked.parse(renderExponentNotation(normalized), { async: false }) as string;
    return DOMPurify.sanitize(raw);
  }, [content, hideThinking]);

  if (!content) return null;
  return <div className={cn(MD_CLASSES, className)} dangerouslySetInnerHTML={{ __html: html }} />;
}
