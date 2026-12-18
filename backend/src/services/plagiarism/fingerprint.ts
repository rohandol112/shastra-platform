// In-house structural code fingerprinting (MOSS-style winnowing). No ML, no
// API keys — pure token analysis. Robust to variable/function renaming and
// reformatting because identifiers/numbers/strings are normalized away while
// language structure (keywords, operators, punctuation) is preserved. Selected
// fingerprints carry the source line-span they cover, which is what powers the
// side-by-side "matched lines" highlighting in the review UI.

const K_GRAM = 5; // tokens per fingerprint window
const WINNOW = 4; // winnowing window (fingerprint density)

// Common keywords across the supported languages. Anything here keeps its
// identity (structure); every other identifier collapses to "V" so renaming a
// variable or function can't hide a copy.
const KEYWORDS = new Set([
  'if', 'else', 'elif', 'for', 'while', 'do', 'return', 'break', 'continue', 'switch', 'case', 'default',
  'function', 'func', 'def', 'fn', 'lambda', 'class', 'struct', 'interface', 'enum', 'trait', 'impl',
  'public', 'private', 'protected', 'static', 'final', 'const', 'let', 'var', 'val', 'new', 'delete',
  'void', 'int', 'long', 'short', 'float', 'double', 'char', 'bool', 'boolean', 'string', 'auto', 'unsigned',
  'try', 'catch', 'finally', 'throw', 'throws', 'raise', 'except', 'with', 'using', 'namespace', 'package',
  'import', 'from', 'include', 'require', 'export', 'module', 'async', 'await', 'yield', 'go', 'defer',
  'true', 'false', 'null', 'none', 'nil', 'undefined', 'and', 'or', 'not', 'in', 'is', 'as', 'of',
  'this', 'self', 'super', 'typeof', 'instanceof', 'sizeof', 'typedef', 'template', 'operator',
  'print', 'println', 'printf', 'scanf', 'cout', 'cin', 'endl', 'main', 'system', 'out', 'std',
  'map', 'set', 'vector', 'list', 'dict', 'array', 'range', 'len', 'push', 'pop', 'append', 'sort',
]);

interface Token {
  v: string; // normalized value
  line: number; // 1-based source line
}

function isIdentStart(c: string): boolean {
  return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_' || c === '$';
}
function isIdentPart(c: string): boolean {
  return isIdentStart(c) || (c >= '0' && c <= '9');
}
function isDigit(c: string): boolean {
  return c >= '0' && c <= '9';
}

/** Tokenize + normalize. Strips comments and string/number/identifier content. */
function tokenize(code: string): Token[] {
  const tokens: Token[] = [];
  let line = 1;
  const n = code.length;
  let i = 0;

  const pushTriple = (quote: string) => {
    // triple-quoted string (Python-style docstrings)
    i += 3;
    while (i < n) {
      if (code[i] === '\n') line++;
      if (code[i] === quote && code[i + 1] === quote && code[i + 2] === quote) {
        i += 3;
        break;
      }
      i++;
    }
  };

  while (i < n) {
    const c = code[i];

    if (c === '\n') {
      line++;
      i++;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v') {
      i++;
      continue;
    }

    // line comments: // or #
    if ((c === '/' && code[i + 1] === '/') || c === '#') {
      while (i < n && code[i] !== '\n') i++;
      continue;
    }
    // block comment /* ... */
    if (c === '/' && code[i + 1] === '*') {
      i += 2;
      while (i < n && !(code[i] === '*' && code[i + 1] === '/')) {
        if (code[i] === '\n') line++;
        i++;
      }
      i += 2;
      continue;
    }

    // triple-quoted strings
    if ((c === '"' || c === "'") && code[i + 1] === c && code[i + 2] === c) {
      pushTriple(c);
      tokens.push({ v: 'S', line });
      continue;
    }
    // normal strings / chars / template literals
    if (c === '"' || c === "'" || c === '`') {
      const startLine = line;
      const quote = c;
      i++;
      while (i < n && code[i] !== quote) {
        if (code[i] === '\\') i++; // skip escaped char
        else if (code[i] === '\n') line++;
        i++;
      }
      i++; // closing quote
      tokens.push({ v: 'S', line: startLine });
      continue;
    }

    // numbers (incl. hex/float suffixes — good enough for normalization)
    if (isDigit(c) || (c === '.' && isDigit(code[i + 1]))) {
      while (i < n && (isIdentPart(code[i]) || code[i] === '.')) i++;
      tokens.push({ v: 'N', line });
      continue;
    }

    // identifiers / keywords
    if (isIdentStart(c)) {
      let j = i + 1;
      while (j < n && isIdentPart(code[j])) j++;
      const word = code.slice(i, j);
      tokens.push({ v: KEYWORDS.has(word.toLowerCase()) ? word.toLowerCase() : 'V', line });
      i = j;
      continue;
    }

    // operators / punctuation — one char per token (structure preserved)
    tokens.push({ v: c, line });
    i++;
  }

  return tokens;
}

function hashGram(values: string[]): string {
  // FNV-1a over the joined k-gram — compact, fast, good spread.
  let h = 0x811c9dc5;
  const s = values.join('');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export interface Fingerprint {
  /** hash -> the set of 1-based lines that hash covers in this submission */
  lines: Map<string, Set<number>>;
  tokenCount: number;
}

/** Build the winnowed fingerprint set for a piece of code. */
export function fingerprint(code: string): Fingerprint {
  const tokens = tokenize(code);
  const lines = new Map<string, Set<number>>();
  const tokenCount = tokens.length;

  if (tokens.length < K_GRAM) {
    return { lines, tokenCount };
  }

  // k-gram hashes + the line span each covers
  const grams: { h: string; ls: number; le: number }[] = [];
  for (let i = 0; i + K_GRAM <= tokens.length; i++) {
    const slice = tokens.slice(i, i + K_GRAM);
    grams.push({
      h: hashGram(slice.map((t) => t.v)),
      ls: slice[0].line,
      le: slice[K_GRAM - 1].line,
    });
  }

  // Winnowing: pick the minimum hash in each sliding window of WINNOW grams
  // (rightmost on ties) — the classic document-fingerprinting selection.
  const record = (g: { h: string; ls: number; le: number }) => {
    let set = lines.get(g.h);
    if (!set) {
      set = new Set<number>();
      lines.set(g.h, set);
    }
    for (let ln = g.ls; ln <= g.le; ln++) set.add(ln);
  };

  if (grams.length < WINNOW) {
    for (const g of grams) record(g);
    return { lines, tokenCount };
  }

  let prevMin = -1;
  for (let i = 0; i + WINNOW <= grams.length; i++) {
    let minIdx = i;
    for (let j = i + 1; j < i + WINNOW; j++) {
      if (grams[j].h <= grams[minIdx].h) minIdx = j; // <= => rightmost min
    }
    if (minIdx !== prevMin) {
      record(grams[minIdx]);
      prevMin = minIdx;
    }
  }

  return { lines, tokenCount };
}

export interface FingerprintMatch {
  /** max containment of the two submissions, 0-100 */
  similarity: number;
  sharedCount: number;
  matchedLinesA: number[];
  matchedLinesB: number[];
}

/** Compare two fingerprint sets. Similarity = how much of the more-covered
 *  submission is shared (containment), which catches partial copies. */
export function compareFingerprints(a: Fingerprint, b: Fingerprint): FingerprintMatch {
  const sizeA = a.lines.size;
  const sizeB = b.lines.size;
  if (sizeA === 0 || sizeB === 0) {
    return { similarity: 0, sharedCount: 0, matchedLinesA: [], matchedLinesB: [] };
  }

  const [small, large] = sizeA <= sizeB ? [a, b] : [b, a];
  const linesA = new Set<number>();
  const linesB = new Set<number>();
  let shared = 0;

  for (const [h, smallLines] of small.lines) {
    const largeLines = large.lines.get(h);
    if (!largeLines) continue;
    shared++;
    const aLines = a.lines.get(h);
    const bLines = b.lines.get(h);
    if (aLines) for (const l of aLines) linesA.add(l);
    if (bLines) for (const l of bLines) linesB.add(l);
  }

  const containment = shared / Math.min(sizeA, sizeB);
  return {
    similarity: Math.round(containment * 100),
    sharedCount: shared,
    matchedLinesA: [...linesA].sort((x, y) => x - y),
    matchedLinesB: [...linesB].sort((x, y) => x - y),
  };
}
