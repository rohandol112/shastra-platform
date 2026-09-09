/**
 * Text extraction for uploaded PDF question banks.
 *
 * unpdf bundles pdf.js, which is heavy and requires Node >= 22. It is imported
 * lazily so it is only loaded when someone actually uploads a PDF — a top-level
 * import would put it in the server's startup graph, where any failure takes the
 * whole API down instead of failing one upload.
 */
export async function extractPdfText(bytes: Uint8Array): Promise<string> {
  let extractText: any;
  let getDocumentProxy: any;

  try {
    ({ extractText, getDocumentProxy } = await import('unpdf'));
  } catch (err: any) {
    throw new Error(`PDF support is unavailable on this server: ${err.message}`);
  }

  let text: string;
  try {
    const doc = await getDocumentProxy(bytes);
    // mergePages joins the pages into one string; a question routinely straddles
    // a page break, and per-page parsing would split it in half.
    const result = await extractText(doc, { mergePages: true });
    text = Array.isArray(result?.text) ? result.text.join('\n') : String(result?.text ?? '');
  } catch (err: any) {
    throw new Error(`Could not read that PDF: ${err.message}`);
  }

  if (!text.trim()) {
    throw new Error(
      'No text found in that PDF. Scanned or image-only PDFs need OCR first — export a text PDF, or paste the questions instead.'
    );
  }

  return normalisePdfText(text);
}

/**
 * PDF extraction loses reliable line breaks: text comes back as runs positioned
 * on the page, so options frequently arrive glued onto the question or onto each
 * other. Re-break before an option marker or an ANSWER label so the block parser
 * sees the structure it expects.
 */
export function normalisePdfText(raw: string): string {
  return (
    raw
      // Normalise the unicode punctuation PDFs are full of.
      .replace(/\r\n?/g, '\n')
      .replace(/[‘’]/g, "'")
      .replace(/[“”]/g, '"')
      .replace(/[–—]/g, '-')
      .replace(/ /g, ' ')
      // Collapse runs of spaces/tabs, but keep newlines.
      .replace(/[ \t]+/g, ' ')
      // Isolate the ANSWER label AND break straight after its key. Without the
      // trailing break the next question's text rides along on the answer line
      // ("ANSWER: B What is 3+3?"), which makes the key unresolvable.
      .replace(/\s*\b(?:ANSWER|ANS|CORRECT(?:\s+ANSWER)?)\s*[:\-]\s*\(?([A-Fa-f])\)?[.)]?(?=\s|$)/gi, '\nANSWER: $1\n\n')
      // Start a new line before "A)" / "B." / "(C)" style option markers.
      .replace(/[ \t]+(\(?[A-Fa-f]\)?\s*[).:]\s)/g, '\n$1')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}
