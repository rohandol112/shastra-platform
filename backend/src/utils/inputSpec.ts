import { randomBytes } from 'crypto';

// Declarative input specification. Staff describe the SHAPE of a valid input
// (not a generator program), and we synthesize random inputs from it in-process
// — then run their reference solution to get the expected outputs. Expressive
// enough for the common competitive shapes: scalars, integer lists sized by an
// earlier scalar, and random strings.

export type Operand = number | string; // literal number, big-int-as-string, or a named-var reference

export interface IntField {
  kind: 'int';
  name?: string; // so later fields can reference this value (e.g. a list count)
  min: Operand;
  max: Operand;
}
export interface IntsField {
  kind: 'ints';
  count: Operand; // literal or a named int (e.g. "N")
  min: Operand;
  max: Operand;
  layout: 'lines' | 'spaced';
}
export interface StringField {
  kind: 'string';
  minLen: Operand;
  maxLen: Operand;
  alphabet: string;
}
export type SpecField = IntField | IntsField | StringField;

// In-browser generation is bounded: a list can't exceed this many elements and
// the whole input can't exceed this many bytes (both to protect the Judge0
// payload and to keep generation fast). For genuinely huge cases, build the
// files offline and upload via the ZIP path.
export const MAX_LIST_LEN = 200_000;
export const MAX_INPUT_BYTES = 5 * 1024 * 1024;

const SAFE = BigInt(Number.MAX_SAFE_INTEGER);

function resolveBig(operand: Operand, vars: Map<string, bigint>): bigint {
  if (typeof operand === 'number') {
    if (!Number.isFinite(operand)) throw new Error('A numeric bound is not a finite number.');
    return BigInt(Math.trunc(operand));
  }
  const s = operand.trim();
  if (/^-?\d+$/.test(s)) return BigInt(s);
  const v = vars.get(s);
  if (v === undefined) {
    throw new Error(`Unknown variable "${s}" — name an earlier integer field before referencing it.`);
  }
  return v;
}

function randInRange(min: bigint, max: bigint): bigint {
  if (max < min) [min, max] = [max, min];
  const range = max - min + 1n;
  if (range <= 1n) return min;
  // Fast path when the whole range fits in a JS-safe integer.
  if (max <= SAFE && min >= -SAFE) {
    return min + BigInt(Math.floor(Math.random() * Number(range)));
  }
  // Big-int path: rejection sampling on the range's bit width.
  const bits = range.toString(2).length;
  const bytes = Math.ceil(bits / 8);
  const mask = (1n << BigInt(bits)) - 1n;
  for (;;) {
    const buf = randomBytes(bytes);
    let x = 0n;
    for (const b of buf) x = (x << 8n) | BigInt(b);
    x &= mask;
    if (x < range) return min + x;
  }
}

function randChars(len: number, alphabet: string): string {
  const chars = new Array(len);
  const n = alphabet.length;
  for (let i = 0; i < len; i++) chars[i] = alphabet[Math.floor(Math.random() * n)];
  return chars.join('');
}

/**
 * Generate one random input string from a spec. Deterministic in shape, random
 * in content. Throws with a human-readable message on an invalid spec
 * (unknown variable reference, oversized input) so the caller can surface it.
 */
export function generateInputFromSpec(fields: SpecField[]): string {
  const vars = new Map<string, bigint>();
  const lines: string[] = [];
  let totalBytes = 0;
  const push = (s: string) => {
    totalBytes += s.length + 1;
    if (totalBytes > MAX_INPUT_BYTES) {
      throw new Error('Generated input exceeds the 5 MB limit — lower the max sizes in your spec.');
    }
    lines.push(s);
  };

  const resolveCount = (op: Operand): number => {
    let n = Number(resolveBig(op, vars));
    if (!Number.isFinite(n) || n < 0) n = 0;
    return Math.min(Math.floor(n), MAX_LIST_LEN);
  };

  for (const f of fields) {
    if (f.kind === 'int') {
      const v = randInRange(resolveBig(f.min, vars), resolveBig(f.max, vars));
      if (f.name) vars.set(f.name, v);
      push(v.toString());
    } else if (f.kind === 'ints') {
      const n = resolveCount(f.count);
      const min = resolveBig(f.min, vars);
      const max = resolveBig(f.max, vars);
      const vals = new Array<string>(n);
      for (let i = 0; i < n; i++) vals[i] = randInRange(min, max).toString();
      if (f.layout === 'spaced') push(vals.join(' '));
      else for (const v of vals) push(v);
    } else {
      if (!f.alphabet || f.alphabet.length === 0) throw new Error('A string field needs a non-empty alphabet.');
      const lo = resolveCount(f.minLen);
      const hi = Math.max(lo, resolveCount(f.maxLen));
      const len = lo + Math.floor(Math.random() * (hi - lo + 1));
      push(randChars(len, f.alphabet));
    }
  }
  return lines.join('\n') + '\n';
}
