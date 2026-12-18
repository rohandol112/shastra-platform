export type EvaluatorType =
  | 'EXACT_MATCH'
  | 'NORMALIZED_EXACT_MATCH'
  | 'REGEX'
  | 'JSON'
  | 'NUMERIC';

export interface EvaluationResult {
  passed: boolean;
  score: number; // 0 to 1 scale multiplier
  feedback: string;
}

export interface EvaluatorConfig {
  pattern?: string;
  ignoreCase?: boolean;
  trimWhitespace?: boolean;
  collapseWhitespace?: boolean;
  regexFlags?: string;
  tolerance?: number;
  requiredJsonKeys?: string[];
  /** Compatibility aliases used by imported prompt-bank definitions. */
  required_keys?: string[];
  require_valid_json?: boolean;
  allowExtraKeys?: boolean;
  allow_extra_keys?: boolean;
  compare?: string;
  strict_type_checking?: boolean;
  exactJsonKeyOrder?: boolean;
  strictTypeChecking?: boolean;
  /** Hard safety bound; regular expressions run in the API process. */
  maxPatternLength?: number;
}

export interface Evaluator {
  readonly type: EvaluatorType;
  evaluate(expected: string, actual: string, config?: EvaluatorConfig | null): EvaluationResult;
}

/**
 * EXACT_MATCH: Checks for direct equality after optional whitespace trimming.
 */
export class ExactMatchEvaluator implements Evaluator {
  readonly type: EvaluatorType = 'EXACT_MATCH';

  evaluate(expected: string, actual: string): EvaluationResult {
    const normExpected = (expected ?? '').trim();
    const normActual = (actual ?? '').trim();

    const passed = normExpected === normActual;
    return {
      passed,
      score: passed ? 1 : 0,
      feedback: passed ? 'Output matched expected response.' : 'Output did not match expected response.',
    };
  }
}

/**
 * NORMALIZED_EXACT_MATCH: Normalizes whitespace, line breaks, and optionally case.
 */
export class NormalizedExactMatchEvaluator implements Evaluator {
  readonly type: EvaluatorType = 'NORMALIZED_EXACT_MATCH';

  private normalize(str: string, config?: EvaluatorConfig | null): string {
    let s = (str ?? '')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((l) => l.trimEnd())
      .join('\n')
      .trim();

    if (config?.collapseWhitespace) {
      s = s.replace(/[ \t]+/g, ' ');
    }
    if (config?.ignoreCase) {
      s = s.toLowerCase();
    }
    return s;
  }

  evaluate(expected: string, actual: string, config?: EvaluatorConfig | null): EvaluationResult {
    const normExpected = this.normalize(expected, config);
    const normActual = this.normalize(actual, config);

    const passed = normExpected === normActual;
    return {
      passed,
      score: passed ? 1 : 0,
      feedback: passed ? 'Normalized output matched.' : 'Normalized output did not match expected value.',
    };
  }
}

/**
 * REGEX: Evaluates actual output against regular expression pattern(s).
 */
export class RegexEvaluator implements Evaluator {
  readonly type: EvaluatorType = 'REGEX';

  evaluate(expectedPattern: string, actual: string, config?: EvaluatorConfig | null): EvaluationResult {
    try {
      const pattern = String(config?.pattern ?? expectedPattern).trim();
      const maxPatternLength = Math.max(1, Math.min(4096, Number(config?.maxPatternLength ?? 512)));
      if (pattern.length > maxPatternLength) {
        return {
          passed: false,
          score: 0,
          feedback: `Regex pattern is too long (maximum ${maxPatternLength} characters).`,
        };
      }

      // Node's RegExp engine has no per-match timeout. Reject the common
      // nested-quantifier shape that can turn a candidate-controlled pattern
      // into catastrophic backtracking. This keeps V1 deterministic without
      // introducing an unsafe executable assertion engine.
      if (/\([^()]*[+*][^()]*\)[+*?{]/.test(pattern) || /(?:\.\*|\.\+).*(?:\.\*|\.\+)/.test(pattern)) {
        return { passed: false, score: 0, feedback: 'Regex pattern is unsafe and was rejected.' };
      }

      const flags = config?.regexFlags ?? (config?.ignoreCase ? 'i' : '');
      const regex = new RegExp(pattern, flags);
      const passed = regex.test(actual.trim());
      return {
        passed,
        score: passed ? 1 : 0,
        feedback: passed
          ? 'Output satisfied required pattern.'
          : 'Output failed to match expected regex pattern.',
      };
    } catch (err: any) {
      return {
        passed: false,
        score: 0,
        feedback: `Invalid regular expression pattern: ${err.message}`,
      };
    }
  }
}

/**
 * JSON: Validates JSON format, required keys, field types, and optional deep equality.
 */
export class JsonEvaluator implements Evaluator {
  readonly type: EvaluatorType = 'JSON';

  private extractJsonCandidate(raw: string): string {
    const trimmed = raw.trim();
    // Support markdown code blocks e.g. ```json ... ```
    const codeBlockMatch = trimmed.match(/```(?:[a-z0-9_+-]+)?\s*([\s\S]*?)\s*```/i);
    if (codeBlockMatch) return codeBlockMatch[1].trim();

    // Or find first '{' or '[' to last '}' or ']'
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return trimmed.slice(firstBrace, lastBrace + 1);
    }
    const firstBracket = trimmed.indexOf('[');
    const lastBracket = trimmed.lastIndexOf(']');
    if (firstBracket !== -1 && lastBracket > firstBracket) {
      return trimmed.slice(firstBracket, lastBracket + 1);
    }

    return trimmed;
  }

  evaluate(expected: string, actual: string, config?: EvaluatorConfig | null): EvaluationResult {
    const candidate = this.extractJsonCandidate(actual);
    let parsedActual: any;

    try {
      parsedActual = JSON.parse(candidate);
    } catch (err: any) {
      return {
        passed: false,
        score: 0,
        feedback: `Output is not valid JSON: ${err.message}`,
      };
    }

    // If expected JSON is specified, compare structure or values
    if (expected && expected.trim()) {
      let parsedExpected: any;
      try {
        parsedExpected = JSON.parse(this.extractJsonCandidate(expected));
      } catch {
        // expected wasn't JSON, ignore deep compare
      }

      if (parsedExpected !== undefined) {
        if (
          typeof parsedExpected === 'object' &&
          parsedExpected !== null &&
          typeof parsedActual === 'object' &&
          parsedActual !== null &&
          !Array.isArray(parsedExpected) &&
          !Array.isArray(parsedActual)
        ) {
          // Expected object keys are required by default. Extra output keys
          // are allowed, but values for every expected/explicitly required key
          // must match; checking keys/types alone made contradictory JSON pass.
          const requiredKeys = config?.requiredJsonKeys || config?.required_keys || Object.keys(parsedExpected);
          const strictTypeChecking = config?.strictTypeChecking ?? config?.strict_type_checking ?? false;
          const allowExtraKeys = config?.allowExtraKeys ?? config?.allow_extra_keys;
          if (allowExtraKeys === false) {
            const extraKeys = Object.keys(parsedActual).filter((key) => !requiredKeys.includes(key));
            if (extraKeys.length > 0) {
              return {
                passed: false,
                score: 0,
                feedback: `Unexpected JSON key: "${extraKeys[0]}"`,
              };
            }
          }
          for (const key of requiredKeys) {
            if (!(key in parsedActual)) {
              return {
                passed: false,
                score: 0,
                feedback: `Missing required JSON key: "${key}"`,
              };
            }
            if (strictTypeChecking && key in parsedExpected && typeof parsedActual[key] !== typeof parsedExpected[key]) {
              return {
                passed: false,
                score: 0,
                feedback: `Type mismatch for key "${key}": expected ${typeof parsedExpected[key]}, got ${typeof parsedActual[key]}`,
              };
            }
            if (key in parsedExpected && !jsonEqual(parsedActual[key], parsedExpected[key])) {
              return {
                passed: false,
                score: 0,
                feedback: `JSON value mismatch for key "${key}".`,
              };
            }
          }

          return {
            passed: true,
            score: 1,
            feedback: 'Valid JSON matching all expected keys and values.',
          };
        }

        if (jsonEqual(parsedActual, parsedExpected)) {
          return { passed: true, score: 1, feedback: 'Valid JSON matching the expected value.' };
        }

        return { passed: false, score: 0, feedback: 'Valid JSON did not match the expected value.' };
      }
    }

    // Check custom required keys
    if (config?.requiredJsonKeys && Array.isArray(config.requiredJsonKeys)) {
      for (const key of config.requiredJsonKeys) {
        if (
          !parsedActual ||
          typeof parsedActual !== 'object' ||
          !(key in (parsedActual as Record<string, unknown>))
        ) {
          return {
            passed: false,
            score: 0,
            feedback: `Missing required JSON key: "${key}"`,
          };
        }
      }
    }

    return {
      passed: true,
      score: 1,
      feedback: 'Valid JSON meeting all required criteria.',
    };
  }
}

function jsonEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (typeof left !== typeof right || left === null || right === null) return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    return left.every((value, index) => jsonEqual(value, right[index]));
  }
  if (typeof left === 'object' && typeof right === 'object') {
    const leftRecord = left as Record<string, unknown>;
    const rightRecord = right as Record<string, unknown>;
    const leftKeys = Object.keys(leftRecord).sort();
    const rightKeys = Object.keys(rightRecord).sort();
    return leftKeys.length === rightKeys.length && leftKeys.every((key, index) => key === rightKeys[index] && jsonEqual(leftRecord[key], rightRecord[key]));
  }
  return false;
}

/**
 * NUMERIC: Extracts numbers and checks exact match or tolerance bounds.
 */
export class NumericEvaluator implements Evaluator {
  readonly type: EvaluatorType = 'NUMERIC';

  private extractNumber(str: string): number | null {
    if (!str) return null;
    const match = str.match(/-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/);
    if (!match) return null;
    const n = parseFloat(match[0]);
    return Number.isFinite(n) ? n : null;
  }

  evaluate(expected: string, actual: string, config?: EvaluatorConfig | null): EvaluationResult {
    const expectedNum = this.extractNumber(expected);
    const actualNum = this.extractNumber(actual);

    if (expectedNum === null) {
      return { passed: false, score: 0, feedback: 'Invalid expected numeric test value.' };
    }
    if (actualNum === null) {
      return { passed: false, score: 0, feedback: 'Could not extract numeric value from model output.' };
    }

    const tolerance = config?.tolerance ?? 0.0001;
    const diff = Math.abs(actualNum - expectedNum);
    const passed = diff <= tolerance;

    return {
      passed,
      score: passed ? 1 : 0,
      feedback: passed
        ? `Numeric value ${actualNum} matches expected ${expectedNum} within tolerance ±${tolerance}.`
        : `Numeric mismatch: got ${actualNum}, expected ${expectedNum} (diff: ${diff} > ±${tolerance}).`,
    };
  }
}

const evaluators: Record<EvaluatorType, Evaluator> = {
  EXACT_MATCH: new ExactMatchEvaluator(),
  NORMALIZED_EXACT_MATCH: new NormalizedExactMatchEvaluator(),
  REGEX: new RegexEvaluator(),
  JSON: new JsonEvaluator(),
  NUMERIC: new NumericEvaluator(),
};

function expectedLooksLikeJson(expected: string): boolean {
  const trimmed = String(expected ?? '').trim();
  return (trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'));
}

function hasJsonConfig(config?: EvaluatorConfig | null): boolean {
  if (!config) return false;
  return config.require_valid_json === true
    || config.compare?.toLowerCase() === 'deep_equal'
    || Array.isArray(config.requiredJsonKeys)
    || Array.isArray(config.required_keys)
    || typeof config.allowExtraKeys === 'boolean'
    || typeof config.allow_extra_keys === 'boolean';
}

/**
 * Imported question banks historically marked JSON cases as EXACT_MATCH while
 * storing JSON evaluator metadata. Resolve that legacy shape before judging so
 * formatting never changes the semantic result.
 */
export function resolveEvaluatorType(type?: string, expected?: string, config?: EvaluatorConfig | null): EvaluatorType {
  const normType = (type || 'EXACT_MATCH').toUpperCase() as EvaluatorType;
  if ((normType === 'EXACT_MATCH' || normType === 'NORMALIZED_EXACT_MATCH') && (expectedLooksLikeJson(expected || '') || hasJsonConfig(config))) {
    return 'JSON';
  }
  return normType;
}

export function getEvaluator(type?: string, expected?: string, config?: EvaluatorConfig | null): Evaluator {
  const normType = resolveEvaluatorType(type, expected, config);
  return evaluators[normType] || evaluators['EXACT_MATCH'];
}
