import { TestBed } from '@angular/core/testing';
import { TesterStateService } from './tester-state.service';
import { TesterComponent } from '../tester.component';
import { RegexInputComponent } from '../components/regex-input/regex-input.component';
import { RegexEngineService } from '../../../core/services/regex-engine.service';

describe('TesterStateService — flags, groups, and error behavior', () => {
  let state: TesterStateService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    state = TestBed.inject(TesterStateService);
  });

  it('forces the g flag while honoring the configured flags', () => {
    state.pattern.set('\\d+');
    state.flags.set('i'); // no g configured
    state.testString.set('1 22 333');
    expect(state.regexResult().regex?.flags).toContain('g');
    expect(state.matches().length).toBe(3);
  });

  it('i flag toggles case sensitivity', () => {
    state.pattern.set('hello');
    state.testString.set('Hello HELLO');
    state.flags.set('g');
    expect(state.matches().length).toBe(0);
    state.flags.set('gi');
    expect(state.matches().length).toBe(2);
  });

  it('m flag anchors ^ to line starts', () => {
    state.pattern.set('^\\w+');
    state.testString.set('alpha\nbeta');
    state.flags.set('g');
    expect(state.matches().map((m) => m.text)).toEqual(['alpha']);
    state.flags.set('gm');
    expect(state.matches().map((m) => m.text)).toEqual(['alpha', 'beta']);
  });

  it('s flag lets the dot cross newlines', () => {
    state.pattern.set('a.b');
    state.testString.set('a\nb');
    state.flags.set('g');
    expect(state.matches().length).toBe(0);
    state.flags.set('gs');
    expect(state.matches().length).toBe(1);
  });

  it('capture groups reach the explanation panel data', () => {
    state.pattern.set('(\\d{4})-(\\d{2})-(\\d{2})');
    state.flags.set('g');
    state.testString.set('due 2026-11-12');
    const [match] = state.matches();
    expect(match.groups.map((g) => g.value)).toEqual(['2026', '11', '12']);
    expect(match.groups.map((g) => g.index)).toEqual([1, 2, 3]);
  });

  it('shows a graceful error for invalid patterns', () => {
    state.pattern.set('([');
    expect(state.regexResult().error).not.toBeNull();
    expect(state.matches()).toEqual([]);
  });

  it('rejects catastrophic patterns through the ReDoS guard without hanging', () => {
    state.pattern.set('(a+)+$');
    state.testString.set('a'.repeat(30) + '!');
    const startedAt = Date.now();
    expect(state.regexResult().error).toMatch(/ReDoS/i);
    expect(Date.now() - startedAt).toBeLessThan(500);
    expect(state.matches()).toEqual([]);
    expect(state.segments().map((s) => s.text).join('')).toBe('a'.repeat(30) + '!');
  });

  it('default state (email pattern) evaluates cleanly', () => {
    expect(state.regexResult().error).toBeNull();
    expect(state.matches().length).toBe(3);
    expect(state.matches().map((m) => m.text)).toEqual([
      'support@example.com',
      'engineering-list@domain.co.uk',
      'feedback@agency.org'
    ]);
    expect(state.segments().map((s) => s.text).join('')).toBe(state.testString());
  });
});

describe('Preset accuracy (TesterComponent presets vs matchAll ground truth)', () => {
  const engine = new RegexEngineService();
  let tester: TesterComponent;
  let state: TesterStateService;

  const expectedCounts: Record<string, number> = {
    'Email Address Parser': 3,
    'ISO Date Format (YYYY-MM-DD)': 3,
    'Inline HTML Tags': 6
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [TesterComponent] }).compileComponents();
    const fixture = TestBed.createComponent(TesterComponent);
    await fixture.whenStable();
    tester = fixture.componentInstance;
    state = TestBed.inject(TesterStateService);
  });

  it('ships exactly the audited preset set', () => {
    expect(tester.presets.map((p) => p.name)).toEqual([
      'Email Address Parser',
      'ISO Date Format (YYYY-MM-DD)',
      'Inline HTML Tags'
    ]);
  });

  it('every preset matches String.matchAll ground truth with the expected count', () => {
    for (const preset of tester.presets) {
      const forced = preset.flags.includes('g') ? preset.flags : preset.flags + 'g';
      const expected = [...preset.text.matchAll(new RegExp(preset.pattern, forced))];
      expect(expected.length).toBe(expectedCounts[preset.name]);

      const result = engine.evaluate(preset.pattern, preset.flags, preset.text);
      expect(result.error).toBeNull();
      expect(result.matches.map((m) => m.text)).toEqual(expected.map((m) => m[0]));
      expect(result.matches.map((m) => m.index)).toEqual(expected.map((m) => m.index));
    }
  });

  it('preset match spot-checks (accuracy, not just parity)', () => {
    const byName = new Map(tester.presets.map((p) => [p.name, p]));

    const email = engine.evaluate(
      byName.get('Email Address Parser')!.pattern,
      'g',
      byName.get('Email Address Parser')!.text
    );
    expect(email.matches.map((m) => m.text)).toEqual([
      'sales@company.com',
      'engineering@domain.co.jp',
      'payment-team@finance.org'
    ]);

    const iso = engine.evaluate(
      byName.get('ISO Date Format (YYYY-MM-DD)')!.pattern,
      'g',
      byName.get('ISO Date Format (YYYY-MM-DD)')!.text
    );
    expect(iso.matches.map((m) => m.text)).toEqual(['2026-07-25', '2026-11-12', '2027-01-10']);

    const html = engine.evaluate(
      byName.get('Inline HTML Tags')!.pattern,
      'gi',
      byName.get('Inline HTML Tags')!.text
    );
    expect(html.matches.map((m) => m.text)).toEqual([
      '<div>',
      '<b>',
      '</b>',
      '<i>',
      '</i>',
      '</div>'
    ]);
  });

  it('applyPreset wires pattern, flags, and text into the shared state end-to-end', () => {
    for (const preset of tester.presets) {
      tester.applyPreset(preset);
      expect(state.pattern()).toBe(preset.pattern);
      expect(state.flags()).toBe(preset.flags);
      expect(state.testString()).toBe(preset.text);
      expect(state.regexResult().error).toBeNull();
      expect(state.matches().length).toBe(expectedCounts[preset.name]);
      expect(state.segments().map((s) => s.text).join('')).toBe(preset.text);
    }
  });
});

describe('TesterStateService — truncation reporting', () => {
  let state: TesterStateService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    state = TestBed.inject(TesterStateService);
  });

  it('reports an uncapped list as not truncated', () => {
    state.pattern.set('a');
    state.testString.set('aaa');
    expect(state.regexResult().truncated).toBe(false);
    expect(state.matches().length).toBe(3);
  });

  it('caps at 2000 matches and flags the list as truncated', () => {
    state.pattern.set('.');
    state.testString.set('x'.repeat(2500));
    expect(state.regexResult().truncated).toBe(true);
    expect(state.matches().length).toBe(2000);
    // Highlighted segments still reconstruct the whole input.
    expect(state.segments().map((s) => s.text).join('')).toBe('x'.repeat(2500));
  });
});

describe('RegexInputComponent — flag toggles', () => {
  let input: RegexInputComponent;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [RegexInputComponent] });
    const fixture = TestBed.createComponent(RegexInputComponent);
    input = fixture.componentInstance;
  });

  it('typed flags are lowercased and sanitized to gims', () => {
    const el = document.createElement('input');
    el.value = 'Gixq!';
    input.onFlagsInput({ target: el } as unknown as Event);
    expect(input.state.flags()).toBe('gi');
  });

  it('toggleFlag adds and removes individual flags', () => {
    input.state.flags.set('g');
    input.toggleFlag('i');
    expect(input.state.flags()).toBe('gi');
    expect(input.hasFlag('i')).toBe(true);
    input.toggleFlag('i');
    expect(input.state.flags()).toBe('g');
    expect(input.hasFlag('i')).toBe(false);
  });
});
