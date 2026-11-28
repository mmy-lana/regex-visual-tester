import { RegexEngineService } from './regex-engine.service';

interface Fixture {
  name: string;
  pattern: string;
  flags: string;
  text: string;
}

// Battery fixtures: every case is compared against String.prototype.matchAll ground truth.
const FIXTURES: Fixture[] = [
  {
    name: 'default email pattern on default text',
    pattern: '\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}\\b',
    flags: 'g',
    text:
      'Get in touch with support@example.com or reach our tech team at engineering-list@domain.co.uk! Feedback to feedback@agency.org is welcome.'
  },
  { name: 'case-insensitive flag', pattern: 'hello', flags: 'gi', text: 'Hello hello HELLO hEllO' },
  { name: 'multiline anchors flag', pattern: '^\\w+', flags: 'gm', text: 'alpha\nbeta\ngamma' },
  { name: 'dot does not cross newlines without s', pattern: 'a.b', flags: 'g', text: 'a\nb aXb' },
  { name: 'dotAll flag', pattern: 'a.b', flags: 'gs', text: 'a\nb aXb' },
  {
    name: 'capture groups (date parts)',
    pattern: '(\\d{4})-(\\d{2})-(\\d{2})',
    flags: 'g',
    text: 'on 2026-07-25 and 2027-01-10'
  },
  { name: 'optional capture group absent', pattern: '(a)?(b)', flags: 'g', text: 'ab b' },
  {
    name: 'named capture groups',
    pattern: '(?<year>\\d{4})-(?<month>\\d{2})',
    flags: 'g',
    text: '2026-07 and 2027-01'
  },
  { name: 'zero-width matches', pattern: 'a*', flags: 'g', text: 'bab' },
  { name: 'forced global without g configured', pattern: '\\d+', flags: '', text: '1 22 333' },
  { name: 'alternation', pattern: 'cat|dog', flags: 'g', text: 'cat dog catalog dogma' },
  { name: 'unicode word boundary stays ASCII', pattern: '\\b\\w+\\b', flags: 'g', text: 'aa 11 _x  éü' }
];

// Ground truth helper mirroring the engine's forced-'g' compile rule.
function groundTruth(pattern: string, flags: string, text: string): RegExpMatchArray[] {
  const forced = flags.includes('g') ? flags : flags + 'g';
  return [...text.matchAll(new RegExp(pattern, forced))];
}

describe('RegexEngineService — match-highlight vs matchAll ground truth', () => {
  const engine = new RegexEngineService();

  for (const f of FIXTURES) {
    it(`matches equal matchAll: ${f.name}`, () => {
      const result = engine.evaluate(f.pattern, f.flags, f.text);
      expect(result.error).toBeNull();

      const expected = groundTruth(f.pattern, f.flags, f.text);
      expect(result.matches.length).toBe(expected.length);

      expected.forEach((m, i) => {
        const got = result.matches[i];
        const expectedIndex = m.index ?? 0;
        expect(got.id).toBe(i + 1);
        expect(got.text).toBe(m[0]);
        expect(got.index).toBe(expectedIndex);
        expect(got.endIndex).toBe(expectedIndex + m[0].length);
        // Capture groups: 1-based indexes, undefined => '' (panel renders "null")
        expect(got.groups.map((g) => g.index)).toEqual(m.slice(1).map((_, idx) => idx + 1));
        expect(got.groups.map((g) => g.value)).toEqual(m.slice(1).map((v) => v ?? ''));
      });
    });
  }

  it('segments concatenate back to the input and align with matches', () => {
    for (const f of FIXTURES) {
      const result = engine.evaluate(f.pattern, f.flags, f.text);
      expect(result.segments.map((s) => s.text).join('')).toBe(f.text);

      const matchSegs = result.segments.filter((s) => s.isMatch);
      expect(matchSegs.length).toBe(result.matches.length);
      matchSegs.forEach((s, i) => {
        expect(s.text).toBe(result.matches[i].text);
        expect(s.matchId).toBe(result.matches[i].id);
        expect(s.index).toBe(result.matches[i].index);
      });

      // Offsets are contiguous: every segment starts where the previous one ended
      let offset = 0;
      for (const s of result.segments) {
        expect(s.index).toBe(offset);
        offset += s.text.length;
      }
      expect(offset).toBe(f.text.length);
    }
  });

  it('groups: nested capture groups follow matchAll', () => {
    const result = engine.evaluate('((a)(b))|(c)', 'g', 'ab c ab');
    const expected = groundTruth('((a)(b))|(c)', 'g', 'ab c ab');
    expect(result.matches.length).toBe(3);
    expected.forEach((m, i) => {
      expect(result.matches[i].groups.map((g) => g.value)).toEqual(m.slice(1).map((v) => v ?? ''));
    });
    expect(result.matches[0].groups.map((g) => g.value)).toEqual(['ab', 'a', 'b', '']);
    expect(result.matches[1].groups.map((g) => g.value)).toEqual(['', '', '', 'c']);
  });

  it('zero-width match list is finite and segment-safe', () => {
    const result = engine.evaluate('a*', 'g', 'bab');
    expect(result.matches.map((m) => m.text)).toEqual(['', 'a', '', '']);
    expect(result.matches.map((m) => m.index)).toEqual([0, 1, 2, 3]);
    expect(result.segments.map((s) => s.text).join('')).toBe('bab');
  });

  it('compile errors surface gracefully and keep the raw text visible', () => {
    const result = engine.evaluate('([', 'g', 'abc');
    expect(result.error).not.toBeNull();
    expect(result.matches).toEqual([]);
    expect(result.segments).toEqual([{ isMatch: false, text: 'abc', index: 0 }]);
  });

  it('empty pattern and empty text keep defined behavior', () => {
    expect(engine.evaluate('', 'g', 'abc').error).toBe('Please enter a valid search pattern');
    const emptyText = engine.evaluate('a', 'g', '');
    expect(emptyText.error).toBeNull();
    expect(emptyText.matches).toEqual([]);
    expect(emptyText.segments).toEqual([]);
  });

  it('duplicate flags produce a graceful compile error', () => {
    const result = engine.evaluate('a', 'gg', 'a');
    expect(result.error).not.toBeNull();
  });
});

describe('RegexEngineService — ReDoS resilience (guard + budget)', () => {
  const engine = new RegexEngineService();

  // Catastrophic shapes (incl. the audit's named `(a+)+$`) must be rejected fast.
  const catastrophic: Array<[string, string]> = [
    ['(a+)+$', 'a'.repeat(30) + '!'],
    ['(a*)*b', 'a'.repeat(30)],
    ['(\\w+\\s?)+$', 'word '.repeat(30) + '!'],
    ['(a|a)+$', 'a'.repeat(30) + '!'],
    ['(a|ab)+$', 'ab'.repeat(20) + '!'],
    ['([a-z]+)+!', 'a'.repeat(30) + '?'],
    ['(\\d{2,})+', '1'.repeat(30) + '!'],
    ['(a?)+$', 'a'.repeat(30) + '!'],
    ['((a+))+$', 'a'.repeat(30) + '!'],
    ['(a+){2,4}$', 'a'.repeat(30) + '!'],
    ['(\\d|\\w)+$', '1'.repeat(30) + '!']
  ];

  for (const [pattern, input] of catastrophic) {
    it(`rejects catastrophic pattern without hanging: ${pattern}`, () => {
      const startedAt = Date.now();
      const result = engine.evaluate(pattern, 'g', input);
      const elapsed = Date.now() - startedAt;

      expect(result.error).toMatch(/ReDoS/i);
      expect(result.matches).toEqual([]);
      expect(result.segments).toEqual([{ isMatch: false, text: input, index: 0 }]);
      expect(elapsed).toBeLessThan(500);
    });
  }

  it('emptyable-body repetition is rejected at the limit and accepted below it', () => {
    expect(engine.catastrophicRisk('(a?){7}')).toBeNull();
    expect(engine.catastrophicRisk('(a?){8}')).toMatch(/match empty/i);
    expect(engine.catastrophicRisk('(a?){20}')).toMatch(/ReDoS|empty|20/i);
    const rejected = engine.evaluate('(a?){20}', 'g', 'a'.repeat(40));
    expect(rejected.error).toMatch(/ReDoS guard/);
    expect(rejected.matches).toEqual([]);
  });

  it('single slow match step is reported instead of freezing silently', () => {
    // The guard cannot see this shape (`(a?){7}` is legal), so drive the loop with a
    // pathological-but-permitted pattern and assert the outcome is always an explicit
    // error or a bounded match list — never an unbounded sweep.
    const startedAt = Date.now();
    const result = engine.evaluate('(a?){7}', 'g', 'a'.repeat(60));
    expect(Date.now() - startedAt).toBeLessThan(2000);
    if (result.error !== null) {
      expect(result.error).toMatch(/budget|timed out|stopped/i);
    } else {
      expect(result.matches.length).toBeLessThanOrEqual(2000);
    }
  });

  it('long adversarial input is rejected by the guard, not by backtracking', () => {
    const startedAt = Date.now();
    const result = engine.evaluate('(a+)+$', 'g', 'a'.repeat(5000));
    expect(result.error).toMatch(/ReDoS/i);
    expect(Date.now() - startedAt).toBeLessThan(500);
  });

  // Safe patterns (including all shipped presets) must NOT be rejected.
  const safe: Array<[string, string, string]> = [
    ['\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}\\b', 'g', 'a@b.co x@y.io'],
    ['\\b\\d{4}-\\d{2}-\\d{2}\\b', 'g', '2026-07-25'],
    ['<\\/?[a-z][a-z0-9]*\\b[^>]*>', 'gi', '<div>x</div>'],
    ['^(\\d{4})-(\\d{2})-(\\d{2})$', 'gm', '2026-07-25\n2027-01-10'],
    ['(\\d{2})+', 'g', '123412'],
    ['(cat|dog)+', 'g', 'catdog'],
    ['(https?:\\/\\/\\S+)?', 'g', 'https://example.com'],
    ['a+b*c?', 'g', 'aaabbc'],
    ['(?:ab)+', 'g', 'abab'],
    ['([a-z]+)-([0-9]+)', 'g', 'abc-123'],
    // emptyable bodies stay legal below the repetition limit
    ['(colou?r){2}', 'g', 'colourcolour'],
    ['(a?){3}', 'g', 'aaa'],
    ['(\\d{2}){4}', 'g', '12345678']
  ];

  for (const [pattern, flags, text] of safe) {
    it(`accepts safe pattern: ${pattern}`, () => {
      const result = engine.evaluate(pattern, flags, text);
      expect(result.error).toBeNull();
    });
  }

  it('overlong patterns hit the safety limit', () => {
    const result = engine.evaluate('a'.repeat(1001), 'g', 'a');
    expect(result.error).toMatch(/safety limit/i);
  });

  it('catastrophicRisk is a pure static check (no evaluation happens during guard)', () => {
    const startedAt = Date.now();
    for (let i = 0; i < 1000; i++) {
      engine.catastrophicRisk('(a+)+$');
      engine.catastrophicRisk('(\\d{4})-(\\d{2})-(\\d{2})');
    }
    expect(Date.now() - startedAt).toBeLessThan(500);
  });
});
