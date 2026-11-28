import { Injectable } from '@angular/core';
import { ContentSegment, MatchGroup, RegexMatch } from '../models/regex.model';

export interface CompileResult {
  regex: RegExp | null;
  error: string | null;
}

export interface MatchListResult {
  matches: RegexMatch[];
  error: string | null;
  /** True when the match cap stopped the sweep: more matches exist than are listed. */
  truncated: boolean;
}

export interface EvaluationResult {
  regex: RegExp | null;
  error: string | null;
  matches: RegexMatch[];
  segments: ContentSegment[];
  /** True when only the first MAX_MATCHES matches are listed. */
  truncated: boolean;
}

const MAX_MATCHES = 2000;
const MATCH_TIME_BUDGET_MS = 250;
const MAX_PATTERN_LENGTH = 1000;
/**
 * A bounded repetition repeated at least this many times over a body that can
 * match empty (e.g. `(a?){20}`) is treated as catastrophic: the engine must
 * retry the whole group for every combination of empty/non-empty matches.
 */
const EMPTYABLE_REPEAT_LIMIT = 8;

interface RepeatInfo {
  end: number;
  kind: 'unbounded' | 'bounded';
  max: number;
}

interface FirstAtom {
  literal: string | null;
  cls: 'word' | 'digit' | 'space' | 'any' | null;
  negated: boolean;
}

/**
 * Pure regex evaluation core. All matching follows `String.prototype.matchAll`
 * ground truth (forced `g` flag, zero-width advancement, 1-based capture groups)
 * and is protected by a static ReDoS guard plus a wall-clock evaluation budget,
 * so catastrophic patterns are rejected instead of hanging the main thread.
 */
@Injectable({ providedIn: 'root' })
export class RegexEngineService {
  evaluate(pattern: string, flags: string, text: string): EvaluationResult {
    const compiled = this.compile(pattern, flags);
    if (compiled.error !== null || compiled.regex === null) {
      return {
        regex: null,
        error: compiled.error,
        matches: [],
        segments: text ? [{ isMatch: false, text, index: 0 }] : [],
        truncated: false
      };
    }
    const regex = compiled.regex;
    if (!text) {
      return { regex, error: null, matches: [], segments: [], truncated: false };
    }
    const found = this.findMatches(regex, text);
    return {
      regex,
      error: found.error,
      matches: found.matches,
      segments: this.buildSegments(text, found.matches),
      truncated: found.truncated
    };
  }

  compile(pattern: string, flags: string): CompileResult {
    if (!pattern) {
      return { regex: null, error: 'Please enter a valid search pattern' };
    }
    if (pattern.length > MAX_PATTERN_LENGTH) {
      return { regex: null, error: `Pattern exceeds the ${MAX_PATTERN_LENGTH} character safety limit` };
    }
    const risk = this.catastrophicRisk(pattern);
    if (risk !== null) {
      return { regex: null, error: `Pattern rejected by ReDoS guard — ${risk}` };
    }
    try {
      // Force 'g' for list semantics; matching still follows the configured flags.
      const regex = new RegExp(pattern, flags.includes('g') ? flags : flags + 'g');
      return { regex, error: null };
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : '';
      return { regex: null, error: message || 'Syntax error inside pattern syntax' };
    }
  }

  /** Iterative exec loop equivalent to [...text.matchAll(regex)] with safety bounds. */
  findMatches(regex: RegExp, text: string): MatchListResult {
    const list: RegexMatch[] = [];
    const startedAt = Date.now();
    let match: RegExpExecArray | null;
    let limit = MAX_MATCHES;
    regex.lastIndex = 0;

    while (limit-- > 0) {
      const stepStartedAt = Date.now();
      match = regex.exec(text);
      const stepMs = Date.now() - stepStartedAt;
      if (stepMs > MATCH_TIME_BUDGET_MS) {
        // A single exec cannot be interrupted, so report it rather than pretend.
        return {
          matches: [],
          error: `Evaluation stopped — a single match step took ${stepMs} ms, over the ${MATCH_TIME_BUDGET_MS} ms budget`,
          truncated: false
        };
      }
      if (match === null) break;
      if (Date.now() - startedAt > MATCH_TIME_BUDGET_MS) {
        return {
          matches: [],
          error: 'Evaluation timed out — the pattern is too expensive to evaluate on this input',
          truncated: false
        };
      }
      if (match.index === regex.lastIndex) {
        regex.lastIndex++; // Advance past zero-width matches to avoid infinite loops
      }
      const groups: MatchGroup[] = match.slice(1).map((value, idx) => ({
        index: idx + 1,
        value: value ?? ''
      }));
      list.push({
        id: list.length + 1,
        text: match[0],
        index: match.index,
        endIndex: match.index + match[0].length,
        groups
      });
      if (!regex.global) break;
    }
    // limit went negative only when the cap (not the text) ended the sweep.
    return { matches: list, error: null, truncated: limit < 0 };
  }

  /** Flat alternating segments for the visual highlighter; concatenation reproduces the input. */
  buildSegments(text: string, matches: RegexMatch[]): ContentSegment[] {
    if (!text) return [];
    if (matches.length === 0) {
      return [{ isMatch: false, text, index: 0 }];
    }
    const segments: ContentSegment[] = [];
    let lastIndex = 0;

    for (const m of matches) {
      if (m.index > lastIndex) {
        segments.push({ isMatch: false, text: text.slice(lastIndex, m.index), index: lastIndex });
      }
      segments.push({ isMatch: true, text: m.text, matchId: m.id, index: m.index });
      lastIndex = m.endIndex;
    }
    if (lastIndex < text.length) {
      segments.push({ isMatch: false, text: text.slice(lastIndex), index: lastIndex });
    }
    return segments;
  }

  /**
   * Static ReDoS heuristic (star-height style). Returns a reason string when the
   * pattern can backtrack catastrophically, otherwise null. Coverage:
   *  - unbounded quantifier over a group containing a quantifier (e.g. `(a+)+$`)
   *  - repeated group (count >= 2) containing an unbounded quantifier (e.g. `(a+){2,4}`)
   *  - unbounded quantifier over alternation with overlapping branches (e.g. `(a|a)+$`)
   *  - bounded repetition (count >= 8) of a group whose body can match empty (e.g. `(a?){20}`)
   * Known limitation: only these shapes are rejected statically; any other pattern that is
   * still slow falls back to the per-exec and total evaluation budget, which reports a
   * timeout instead of freezing silently.
   */
  catastrophicRisk(pattern: string): string | null {
    const n = pattern.length;
    const openStack: number[] = [];
    const groupPairs = new Map<number, number>(); // close index -> open index
    let inClass = false;

    for (let i = 0; i < n; i++) {
      const ch = pattern[i];
      if (ch === '\\') {
        i++;
        continue;
      }
      if (inClass) {
        if (ch === ']') inClass = false;
        continue;
      }
      if (ch === '[') {
        inClass = true;
        continue;
      }
      if (ch === '(') {
        openStack.push(i);
        continue;
      }
      if (ch === ')') {
        const open = openStack.pop();
        if (open !== undefined) groupPairs.set(i, open);
        continue;
      }

      const repeat = this.readRepeat(pattern, i);
      if (repeat === null) continue;

      // Only quantified GROUPS can nest backtracking; atoms like `[a-z]+` are linear.
      if (i > 0 && pattern[i - 1] === ')') {
        const open = groupPairs.get(i - 1);
        if (open !== undefined) {
          const body = stripGroupPrefix(pattern.slice(open + 1, i - 1));
          if (repeat.kind === 'unbounded') {
            if (this.bodyHasQuantifier(body, 'starlike')) {
              return 'nested quantifiers can backtrack catastrophically';
            }
            if (this.ambiguousAlternation(body)) {
              return 'quantified alternation with overlapping branches can backtrack catastrophically';
            }
          } else if (repeat.max >= 2 && this.bodyHasQuantifier(body, 'unbounded')) {
            return 'repeated group with nested unbounded quantifiers can backtrack catastrophically';
          } else if (repeat.max >= EMPTYABLE_REPEAT_LIMIT && this.bodyHasQuantifier(body, 'emptyable')) {
            return `a group repeated ${repeat.max} times whose body can match empty must retry every combination`;
          }
        }
      }
      i = repeat.end - 1;
    }
    return null;
  }

  /** Parse a repeat token starting at i; null when the character is not a quantifier. */
  private readRepeat(pattern: string, i: number): RepeatInfo | null {
    const ch = pattern[i];
    if (ch === '*' || ch === '+') {
      return { end: i + 1, kind: 'unbounded', max: Infinity };
    }
    if (ch === '{') {
      const m = /^\{(\d+)(,(\d*)?)?\}/.exec(pattern.slice(i));
      if (m === null) return null; // Literal '{'
      const min = parseInt(m[1], 10);
      if (m[2] === undefined) {
        return { end: i + m[0].length, kind: 'bounded', max: min };
      }
      if (m[3] === undefined || m[3] === '') {
        return { end: i + m[0].length, kind: 'unbounded', max: Infinity };
      }
      return { end: i + m[0].length, kind: 'bounded', max: parseInt(m[3], 10) };
    }
    return null;
  }

  /**
   * Does the group body contain an inner quantifier of the requested class?
   * 'starlike' = `*`, `+`, `?`, `{n,}` (variable-length repetition, ambiguity source);
   * 'unbounded' = `*`, `+`, `{n,}` only. Bounded braces (`{2}`, `{2,3}`) never count.
   * 'emptyable' = every quantifier that can match zero characters: `*`, `?`, `{0,...}`.
   */
  private bodyHasQuantifier(body: string, mode: 'starlike' | 'unbounded' | 'emptyable'): boolean {
    let inClass = false;
    for (let i = 0; i < body.length; i++) {
      const ch = body[i];
      if (ch === '\\') {
        i++;
        continue;
      }
      if (inClass) {
        if (ch === ']') inClass = false;
        continue;
      }
      if (ch === '[') {
        inClass = true;
        continue;
      }
      if (ch === '*' || ch === '+') return true;
      if (ch === '{') {
        const repeat = this.readRepeat(body, i);
        if (repeat !== null) {
          if (repeat.kind === 'unbounded') return true;
          if (mode === 'emptyable' && repeat.max >= 0 && body.slice(i + 1).startsWith('0')) return true;
          i = repeat.end - 1;
        }
        continue;
      }
      if (ch === '?') {
        // `?` right after `(` is a group prefix (?:, ?=, ?!, ?<=, ?<!, ?<name>), not a quantifier.
        const isGroupPrefix = i > 0 && body[i - 1] === '(';
        if (!isGroupPrefix && (mode === 'starlike' || mode === 'emptyable')) return true;
      }
    }
    return false;
  }

  /** Top-level `|` whose branches can match the same first character (e.g. `a|a`, `\d|\w`). */
  private ambiguousAlternation(body: string): boolean {
    const branches = this.splitTopLevel(body);
    if (branches.length < 2) return false;
    const atoms = branches.map((b) => this.firstAtom(b));
    for (let i = 0; i < atoms.length; i++) {
      for (let j = i + 1; j < atoms.length; j++) {
        if (this.atomsOverlap(atoms[i], atoms[j])) return true;
      }
    }
    return false;
  }

  private splitTopLevel(body: string): string[] {
    const parts: string[] = [];
    let depth = 0;
    let inClass = false;
    let start = 0;
    for (let i = 0; i < body.length; i++) {
      const ch = body[i];
      if (ch === '\\') {
        i++;
        continue;
      }
      if (inClass) {
        if (ch === ']') inClass = false;
        continue;
      }
      if (ch === '[') {
        inClass = true;
        continue;
      }
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      else if (ch === '|' && depth === 0) {
        parts.push(body.slice(start, i));
        start = i + 1;
      }
    }
    parts.push(body.slice(start));
    return parts;
  }

  private firstAtom(branch: string): FirstAtom | null {
    if (branch.length === 0) return { literal: null, cls: 'any', negated: false }; // Empty branch overlaps everything
    const ch = branch[0];
    if (ch === '\\') {
      const c = branch[1];
      if (c === undefined) return { literal: '\\', cls: null, negated: false };
      if ('wWdDsS'.includes(c)) {
        return { literal: null, cls: c.toLowerCase() as 'word' | 'digit' | 'space', negated: c === c.toUpperCase() };
      }
      const escapes: Record<string, string> = { n: '\n', t: '\t', r: '\r', f: '\f', v: '\v', '0': '\0' };
      return { literal: escapes[c] ?? c, cls: null, negated: false };
    }
    if (ch === '[') return { literal: null, cls: 'any', negated: false };
    if (ch === '.') return { literal: null, cls: 'any', negated: false };
    return { literal: ch, cls: null, negated: false };
  }

  private atomsOverlap(a: FirstAtom | null, b: FirstAtom | null): boolean {
    if (a === null || b === null) return true; // Unknown -> conservative
    if (a.literal !== null && b.literal !== null) return a.literal === b.literal;
    if (a.literal !== null && b.cls !== null) return this.clsMatches(b, a.literal);
    if (b.literal !== null && a.cls !== null) return this.clsMatches(a, b.literal);
    if (a.cls !== null && b.cls !== null) {
      if (a.cls === 'any' || b.cls === 'any') return true;
      if (a.cls === b.cls) return a.negated === b.negated;
      if (a.negated !== b.negated) return false; // e.g. \w vs \W are disjoint
      return true; // e.g. \d vs \w overlap
    }
    return true;
  }

  private clsMatches(atom: FirstAtom, literal: string): boolean {
    const hit =
      atom.cls === 'any'
        ? true
        : atom.cls === 'word'
          ? /\w/.test(literal)
          : atom.cls === 'digit'
            ? /\d/.test(literal)
            : /\s/.test(literal);
    return atom.negated ? !hit : hit;
  }
}

/** Strip `?:`, `?=`, `?!`, `?<=`, `?<!`, `?<name>` group prefixes before body analysis. */
function stripGroupPrefix(body: string): string {
  return body.replace(/^\?(?:[=!:]|<[=!]|[A-Za-z_$][A-Za-z0-9_$]*>)/, '');
}
