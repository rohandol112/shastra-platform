import { useMemo } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";

interface KatexRendererProps {
  equation: string;
  displayMode?: boolean;
  className?: string;
}

export function KatexRenderer({
  equation,
  displayMode = true,
  className = "",
}: KatexRendererProps) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(equation, {
        displayMode,
        throwOnError: false,
      });
    } catch {
      return equation;
    }
  }, [equation, displayMode]);

  return (
    <div
      className={`katex-latex-block select-none ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
