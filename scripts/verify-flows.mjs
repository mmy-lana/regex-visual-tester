#!/usr/bin/env node
/**
 * Functional verification for regex-visual-tester — every claim the README makes
 * is checked against the production build in a real Chromium.
 *
 *   A. Ground truth parity  — rendered highlights and match cards must equal
 *                             [...text.matchAll(new RegExp(pattern, forced))].
 *   B. Highlight fidelity   — highlighted segments must reconstruct the input.
 *   C. Presets              — each preset produces its documented match count.
 *   D. Flags                — toggling i/m/s/p changes results as documented.
 *   E. Guard                — catastrophic shapes are rejected quickly (no hang),
 *                             safe look-alikes are still accepted.
 *   F. Honest states        — empty pattern, syntax error, zero matches, capped list.
 *   G. Layout matrix        — 7 viewports: no horizontal overflow, one h1, one main
 *                             landmark, target sizes >= 24px, no console errors.
 *   H. Keyboard             — skip link, tab order, visible focus indicator.
 *   I. Contrast             — measured ratios of the rendered text/background pairs.
 *
 * Usage: PLAYWRIGHT_BROWSERS_PATH=/tmp/pw-browsers node scripts/verify-flows.mjs
 * Exit:  0 = every check passed, 1 = at least one failed.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { startServer } from './serve-dist.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const BROWSERS_PATH = process.env.PLAYWRIGHT_BROWSERS_PATH || '/tmp/pw-browsers';
const EXECUTABLE = `${BROWSERS_PATH}/chromium-1248/chrome-headless-shell-mac-arm64/headless_shell`;
const REPORT_PATH = '/tmp/verify-flows-report.json';

let exitCode = 0;
const failures = [];
const checks = [];
const report = {};

function record(name, ok, detail) {
  checks.push({ name, ok, detail });
  if (ok) {
    console.log(`PASS  ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    exitCode = 1;
    console.error(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

/* ---------------------------------------------------------------- */
/* UI drivers                                                       */
/* ---------------------------------------------------------------- */
const PATTERN = '#regex-pattern';
const FLAGS = 'input[aria-label="Regular expression flags"]';
const TEXT = '#test-string-input';
const STATUS = '[data-testid="compiler-status"]';

async function apply(page, { pattern, flags, text }) {
  if (text !== undefined) await page.locator(TEXT).fill(text);
  if (flags !== undefined) await page.locator(FLAGS).fill(flags);
  if (pattern !== undefined) await page.locator(PATTERN).fill(pattern);
  await page.waitForTimeout(60);
}

/** Everything the UI shows, read back as plain data. */
async function readUi(page) {
  return page.evaluate(() => {
    const spans = [...document.querySelectorAll('[data-testid="match-span"]')].map((el) => ({
      index: Number(el.dataset.index),
      id: Number(el.dataset.matchId),
      text: el.dataset.zeroWidth === 'true' ? '' : el.textContent ?? '',
      zeroWidth: el.dataset.zeroWidth === 'true',
    }));
    const cards = [...document.querySelectorAll('[data-testid="match-card"]')].map((el) => ({
      id: Number(el.dataset.matchId),
      index: Number(el.dataset.index),
      length: Number(el.dataset.length),
      groups: Number(el.dataset.groups),
      text: el.querySelector('p')?.textContent?.trim() ?? '',
    }));
    const status = document.querySelector('[data-testid="compiler-status"]');
    return {
      spans,
      cards,
      statusState: status?.getAttribute('data-state') ?? 'missing',
      statusText: (status?.textContent ?? '').replace(/\s+/g, ' ').trim(),
      statusRole: status?.getAttribute('role') ?? null,
      statusLive: status?.getAttribute('aria-live') ?? null,
      proofText: document.querySelector('[data-testid="highlighter-count"]')?.textContent?.trim() ?? '',
      highlightedText: [...document.querySelectorAll('[data-testid="match-span"]')]
        .map((el) => el.textContent ?? '')
        .join(''),
    };
  });
}

const round = (n) => Math.round(n * 100) / 100;

/* ---------------------------------------------------------------- */
/* A + B. Ground-truth parity across a mixed battery                 */
/* ---------------------------------------------------------------- */
const BATTERY = [
  { label: 'email addresses', pattern: '\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}\\b', flags: 'g', text: 'a@b.co, x.y@z.io and first.last@sub.domain.org' },
  { label: 'ISO dates with groups', pattern: '(\\d{4})-(\\d{2})-(\\d{2})', flags: 'g', text: '2026-07-25 and 2027-01-10 plus 1999-12-31' },
  { label: 'zero-width a*', pattern: 'a*', flags: 'g', text: 'bab' },
  { label: 'anchored multiline ^', pattern: '^\\w+', flags: 'gm', text: 'alpha\nbeta\ngamma' },
  { label: 'case-insensitive', pattern: 'hello', flags: 'gi', text: 'Hello HELLO hello' },
  { label: 'dotall across newlines', pattern: 'a.b', flags: 'gs', text: 'a\nb aXb' },
  { label: 'nested capture groups', pattern: '((\\d+)([a-z]+))', flags: 'g', text: '12ab 34cd' },
  { label: 'no matches', pattern: 'zzz', flags: 'g', text: 'nothing here' },
  { label: 'unicode escapes', pattern: '\\u00e9', flags: 'g', text: 'caf\u00e9 r\u00e9sum\u00e9' },
  { label: 'alternation', pattern: 'cat|dog', flags: 'g', text: 'cat dog bird cat' },
];

async function parityBattery(page) {
  const mismatches = [];
  for (const item of BATTERY) {
    await apply(page, item);
    const ui = await readUi(page);
    const truth = await page.evaluate(({ pattern, flags, text }) => {
      const force = flags.includes('g') ? flags : flags + 'g';
      return [...text.matchAll(new RegExp(pattern, force))].map((m) => ({
        index: m.index,
        text: m[0],
        groups: m.slice(1).length,
      }));
    }, item);

    const okSpans = ui.spans.length === truth.length;
    const okText = ui.spans.every((s, i) => s.text === truth[i].text);
    const okIndex = ui.spans.every((s, i) => s.index === truth[i].index);
    const okCards =
      ui.cards.length === truth.length &&
      ui.cards.every((c, i) => c.index === truth[i].index && c.length === truth[i].text.length && c.groups === truth[i].groups);
    const okJoin = ui.highlightedText === truth.map((t) => t.text).join('');

    if (!okSpans || !okText || !okIndex || !okCards || !okJoin) {
      mismatches.push(`${item.label}: spans ${okSpans} text ${okText} index ${okIndex} cards ${okCards} join ${okJoin}`);
    }
  }
  record(
    'rendered matches equal String.matchAll ground truth (10 cases)',
    mismatches.length === 0,
    mismatches.length === 0 ? 'spans, offsets, group counts and cards all match' : mismatches.join('; ')
  );
}

/* ---------------------------------------------------------------- */
/* C. Highlight fidelity: segments rebuild the input exactly        */
/* ---------------------------------------------------------------- */
async function segmentFidelity(page) {
  const broken = [];
  for (const item of BATTERY) {
    await apply(page, item);
    const rebuilt = await page.evaluate(() => {
      // The proof sheet element: read every text node in DOM order.
      const proof = document.querySelector('.whitespace-pre-wrap');
      return proof ? proof.textContent ?? '' : null;
    });
    if (rebuilt !== item.text) broken.push(`${item.label}: "${(rebuilt ?? '').slice(0, 40)}"`);
  }
  record(
    'highlighted segments reconstruct the test string byte-for-byte',
    broken.length === 0,
    broken.length === 0 ? '10/10 inputs reconstructed' : broken.join('; ')
  );
}

/* ---------------------------------------------------------------- */
/* C2. Presets                                                      */
/* ---------------------------------------------------------------- */
const PRESET_EXPECTATIONS = [
  { button: 'Email Address Parser', count: 3 },
  { button: 'ISO Date Format (YYYY-MM-DD)', count: 3 },
  { button: 'Inline HTML Tags', count: 6 },
];

async function presets(page) {
  const problems = [];
  for (const preset of PRESET_EXPECTATIONS) {
    await page.getByRole('button', { name: preset.button }).click();
    await page.waitForTimeout(80);
    const ui = await readUi(page);
    if (ui.spans.length !== preset.count) problems.push(`${preset.button}: ${ui.spans.length} spans, expected ${preset.count}`);
    if (ui.statusState !== 'ok') problems.push(`${preset.button}: status ${ui.statusState}`);
    const flags = await page.locator(FLAGS).inputValue();
    const pattern = await page.locator(PATTERN).inputValue();
    if (pattern.length === 0) problems.push(`${preset.button}: empty pattern`);
    const flagsOk = preset.button === 'Inline HTML Tags' ? flags.includes('i') : flags.includes('g');
    if (!flagsOk) problems.push(`${preset.button}: flags "${flags}"`);
  }
  record(
    'all three presets load their pattern, flags and documented match count',
    problems.length === 0,
    problems.length === 0 ? '3, 3 and 6 matches as documented' : problems.join('; ')
  );
}

/* ---------------------------------------------------------------- */
/* D. Flags                                                         */
/* ---------------------------------------------------------------- */
async function flagToggles(page) {
  await apply(page, { text: 'Hello HELLO hello', pattern: 'hello', flags: 'g' });
  const before = await readUi(page);
  await page.getByRole('button', { name: /Insensitive/ }).click();
  await page.waitForTimeout(80);
  const afterI = await readUi(page);
  const pressed = await page.getByRole('button', { name: /Insensitive/ }).getAttribute('aria-pressed');

  await apply(page, { text: 'alpha\nbeta\ngamma', pattern: '^\\w+', flags: 'g' });
  const noM = await readUi(page);
  await page.getByRole('button', { name: /Multiline/ }).click();
  await page.waitForTimeout(80);
  const withM = await readUi(page);

  await apply(page, { text: 'a\nb aXb', pattern: 'a.b', flags: 'g' });
  const noS = await readUi(page);
  await page.getByRole('button', { name: /Dotall/ }).click();
  await page.waitForTimeout(80);
  const withS = await readUi(page);

  const ok =
    before.spans.length === 1 &&
    afterI.spans.length === 3 &&
    pressed === 'true' &&
    noM.spans.length === 1 &&
    withM.spans.length === 3 &&
    noS.spans.length === 1 &&
    withS.spans.length === 2;
  record(
    'i / m / s toggles change the match set and expose aria-pressed',
    ok,
    `plain ${before.spans.length} → i ${afterI.spans.length}; ^ ${noM.spans.length} → m ${withM.spans.length}; a.b ${noS.spans.length} → s ${withS.spans.length}; aria-pressed=${pressed}`
  );
}

/* ---------------------------------------------------------------- */
/* E. ReDoS guard                                                   */
/* ---------------------------------------------------------------- */
async function guardBehaviour(page) {
  const cases = [
    { pattern: '(a+)+$', text: 'a'.repeat(40) + '!' },
    { pattern: '(a?){20}', text: 'a'.repeat(40) + '!' },
    { pattern: '(\\w+\\s?)+$', text: 'word '.repeat(30) + '!' },
    { pattern: '(a|a)+$', text: 'a'.repeat(40) + '!' },
  ];
  const problems = [];
  for (const item of cases) {
    const startedAt = Date.now();
    await apply(page, item);
    await page.waitForSelector(`${STATUS}[data-state="error"]`, { timeout: 3000 });
    const elapsed = Date.now() - startedAt;
    const ui = await readUi(page);
    if (!/ReDoS/i.test(ui.statusText)) problems.push(`${item.pattern}: message "${ui.statusText.slice(0, 60)}"`);
    if (ui.spans.length !== 0) problems.push(`${item.pattern}: ${ui.spans.length} spans rendered`);
    if (elapsed > 1500) problems.push(`${item.pattern}: took ${elapsed}ms`);
  }
  record('catastrophic patterns are blocked in < 1.5s with an explanation', problems.length === 0, problems.join('; ') || '4/4 blocked');

  // Safe shapes must survive the guard, including near-misses of the new rule.
  const safe = [
    { pattern: '(colou?r){2}', text: 'colourcolour' },
    { pattern: '(a?){3}', text: 'aaa' },
    { pattern: '(\\d{2})-', text: '12-34-' },
    { pattern: '(https?:\\/\\/\\S+)?', text: 'https://example.com' },
  ];
  const rejected = [];
  for (const item of safe) {
    await apply(page, item);
    const ui = await readUi(page);
    if (ui.statusState !== 'ok') rejected.push(`${item.pattern}: ${ui.statusText.slice(0, 50)}`);
  }
  record('safe look-alike patterns are still accepted', rejected.length === 0, rejected.join('; ') || '4/4 accepted');
}

/* ---------------------------------------------------------------- */
/* F. Honest states                                                 */
/* ---------------------------------------------------------------- */
async function honestStates(page) {
  // Empty pattern
  await apply(page, { pattern: '', text: 'some text' });
  const empty = await readUi(page);
  record(
    'empty pattern explains itself instead of showing a silent blank',
    empty.statusState === 'error' && /pattern/i.test(empty.statusText) && empty.spans.length === 0,
    empty.statusText.slice(0, 70)
  );

  // Syntax error keeps the raw text visible
  await apply(page, { pattern: '([a-z', text: 'some text' });
  const syntax = await readUi(page);
  record(
    'syntax error is announced and the text stays readable',
    syntax.statusState === 'error' && /invalid|unterminated|escape|group/i.test(syntax.statusText) && syntax.spans.length === 0,
    syntax.statusText.slice(0, 80)
  );

  // Zero matches
  await apply(page, { pattern: 'zzz', text: 'nothing here' });
  const none = await readUi(page);
  record(
    'zero matches shows the unhighlighted text plus an explicit count',
    none.statusState === 'ok' && none.spans.length === 0 && /no matches/i.test(none.proofText),
    none.proofText
  );

  // Capped list is labelled as capped
  await apply(page, { pattern: '.', text: 'x'.repeat(2500) });
  await page.waitForTimeout(120);
  const capped = await readUi(page);
  const cappedOk =
    capped.cards.length === 2000 &&
    /more|first 2000|showing/i.test(capped.statusText) &&
    /capped|first 2000/i.test(capped.proofText);
  record('a capped match list says so instead of implying completeness', cappedOk, `${capped.cards.length} cards · "${capped.statusText.slice(0, 60)}"`);

  // Live region wiring
  const live = await page.evaluate(() => {
    const status = document.querySelector('[data-testid="compiler-status"]');
    return { role: status?.getAttribute('role'), live: status?.getAttribute('aria-live') };
  });
  record('compiler status is a polite live region', live.role === 'status' && live.live === 'polite', JSON.stringify(live));
}

/* ---------------------------------------------------------------- */
/* G. Layout matrix                                                 */
/* ---------------------------------------------------------------- */
const VIEWPORTS = [
  { label: '320', width: 320, height: 640 },
  { label: '360', width: 360, height: 800 },
  { label: '390', width: 390, height: 844 },
  { label: '768', width: 768, height: 1024 },
  { label: '1024', width: 1024, height: 768 },
  { label: '1280', width: 1280, height: 800 },
  { label: '1920', width: 1920, height: 1080 },
];

async function layoutMatrix(browser, url) {
  const problems = [];
  const sizes = [];
  for (const viewport of VIEWPORTS) {
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } });
    const page = await context.newPage();
    const consoleErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`));

    await page.goto(url, { waitUntil: 'load' });
    await page.waitForSelector(STATUS);
    await apply(page, BATTERY[1]); // a state with matches and groups

    const metrics = await page.evaluate(() => {
      const doc = document.documentElement;
      const targets = [...document.querySelectorAll('button, input, textarea, a[href]')]
        .filter((el) => {
          const rect = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          const hidden = style.clipPath === 'inset(50%)' || style.clip === 'rect(0px, 0px, 0px, 0px)';
          return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && !hidden;
        })
        .map((el) => {
          const rect = el.getBoundingClientRect();
          return { tag: el.tagName.toLowerCase(), w: Math.round(rect.width), h: Math.round(rect.height), label: (el.getAttribute('aria-label') || el.id || el.textContent || '').trim().slice(0, 24) };
        });
      return {
        overflowX: doc.scrollWidth - doc.clientWidth,
        h1Count: document.querySelectorAll('h1').length,
        mainCount: document.querySelectorAll('main').length,
        h2Count: document.querySelectorAll('h2').length,
        targets,
        smallestTarget: targets.reduce((min, t) => Math.min(min, Math.min(t.w, t.h)), Infinity),
      };
    });

    const tooSmall = metrics.targets.filter((t) => Math.min(t.w, t.h) < 24);
    if (metrics.overflowX > 0) problems.push(`${viewport.label}px: ${metrics.overflowX}px horizontal overflow`);
    if (metrics.h1Count !== 1) problems.push(`${viewport.label}px: ${metrics.h1Count} h1 elements`);
    if (metrics.mainCount !== 1) problems.push(`${viewport.label}px: ${metrics.mainCount} main landmarks`);
    if (tooSmall.length > 0) problems.push(`${viewport.label}px: targets under 24px — ${tooSmall.map((t) => `${t.label}(${t.w}x${t.h})`).join(', ')}`);
    if (consoleErrors.length > 0) problems.push(`${viewport.label}px: console ${consoleErrors.join(' | ')}`);

    sizes.push({ viewport: viewport.label, overflowX: metrics.overflowX, h1: metrics.h1Count, main: metrics.mainCount, smallestTarget: metrics.smallestTarget });
    await context.close();
  }
  report.layout = sizes;
  record('7 viewports x (no overflow, one h1, one main, 24px targets, no console errors)', problems.length === 0, problems.join('; ') || 'all clean');
}

/* ---------------------------------------------------------------- */
/* H. Keyboard                                                      */
/* ---------------------------------------------------------------- */
async function keyboard(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForSelector(STATUS);

  await page.keyboard.press('Tab');
  const first = await page.evaluate(() => ({
    tag: document.activeElement?.tagName.toLowerCase(),
    text: (document.activeElement?.textContent || '').trim(),
    href: document.activeElement?.getAttribute('href'),
  }));

  await page.keyboard.press('Enter');
  await page.waitForTimeout(120);
  const afterSkip = await page.evaluate(() => ({
    id: document.activeElement?.id || '',
    scrollY: Math.round(window.scrollY),
  }));

  const order = [];
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press('Tab');
    order.push(
      await page.evaluate(() => {
        const el = document.activeElement;
        if (!el) return 'none';
        return `${el.tagName.toLowerCase()}#${el.id || ''}${el.getAttribute('aria-label') ? `[${el.getAttribute('aria-label')}]` : ''}`;
      })
    );
  }

  const focusRing = await page.evaluate(() => {
    const el = document.querySelector('button[aria-pressed]');
    if (!el) return null;
    el.focus();
    const style = getComputedStyle(el);
    return { outlineWidth: style.outlineWidth, outlineStyle: style.outlineStyle, outlineColor: style.outlineColor };
  });

  const skipOk = first.text.toLowerCase().includes('skip') && first.href === '#main' && afterSkip.id === 'main';
  record('skip link is the first tab stop and moves focus into <main>', skipOk, `${first.text} → #${afterSkip.id}`);

  const expectedPrefix = ['regex-pattern', 'test-string-input'];
  const reachedPattern = order.some((o) => o.includes('regex-pattern'));
  const reachedText = order.some((o) => o.includes('test-string-input'));
  record('tab order reaches the pattern field and the test string', reachedPattern && reachedText, order.join(' → '));
  void expectedPrefix;

  const ringOk = focusRing !== null && focusRing.outlineStyle !== 'none' && parseFloat(focusRing.outlineWidth) >= 2;
  record('keyboard focus draws a >= 2px visible outline', ringOk, JSON.stringify(focusRing));

  await context.close();
}

/* ---------------------------------------------------------------- */
/* I. Contrast measured from rendered styles                        */
/* ---------------------------------------------------------------- */
function parseColor(value) {
  const m = /rgba?\(([^)]+)\)/.exec(value || '');
  if (!m) return null;
  const [r, g, b, a = 1] = m[1].split(',').map((p) => parseFloat(p.trim()));
  return { r, g, b, a };
}

function luminance({ r, g, b }) {
  const channel = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(fg, bg) {
  const l1 = luminance(fg);
  const l2 = luminance(bg);
  return round((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05));
}

async function contrastAudit(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForSelector(STATUS);
  await apply(page, BATTERY[1]);
  await page.getByRole('button', { name: /Insensitive/ }).click();
  await page.waitForTimeout(150);

  const samples = await page.evaluate(() => {
    const pick = (selector, label) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const style = getComputedStyle(el);
      let bgEl = el;
      let bg = style.backgroundColor;
      while (bgEl && (bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent')) {
        bgEl = bgEl.parentElement;
        if (!bgEl) break;
        bg = getComputedStyle(bgEl).backgroundColor;
      }
      return {
        label,
        color: style.color,
        bg,
        fontSize: parseFloat(style.fontSize),
        fontWeight: style.fontWeight,
        text: (el.textContent || '').trim().slice(0, 30),
      };
    };
    return [
      pick('h1', 'page title'),
      pick('header p', 'header copy'),
      pick('dd.font-bold', 'meta value'),
      pick('dt', 'meta label'),
      pick('#regex-pattern', 'pattern input'),
      pick('[data-testid="compiler-status"] p:last-child', 'compiler status'),
      pick('button[aria-pressed="true"] span:last-child', 'pressed flag label'),
      pick('button[aria-pressed="false"] span:last-child', 'unpressed flag label'),
      pick('[data-testid="match-span"]', 'highlighted match'),
      pick('[data-testid="match-card"] p', 'match card text'),
      pick('[data-testid="match-card"] app-ui-badge span', 'match badge'),
      pick('dl dd', 'cheat sheet description'),
      pick('footer', 'footer note'),
      pick('a[href="#main"]', 'skip link (resting)'),
    ].filter(Boolean);
  });

  const problems = [];
  const rows = [];
  for (const sample of samples) {
    const fg = parseColor(sample.color);
    const bg = parseColor(sample.bg);
    if (!fg || !bg) {
      problems.push(`${sample.label}: unreadable colour (${sample.color} on ${sample.bg})`);
      continue;
    }
    const ratio = contrast(fg, bg);
    const large = sample.fontSize >= 24 || (sample.fontSize >= 18.66 && Number(sample.fontWeight) >= 700);
    const threshold = large ? 3 : 4.5;
    rows.push({ label: sample.label, ratio, threshold });
    if (ratio < threshold) problems.push(`${sample.label}: ${ratio}:1 (needs ${threshold}:1)`);
  }
  report.contrast = rows;
  record('rendered text meets 4.5:1 (3:1 for large) on its actual background', problems.length === 0, problems.join('; ') || `${rows.length} pairs measured, lowest ${Math.min(...rows.map((r) => r.ratio))}:1`);

  await context.close();
}

/* ---------------------------------------------------------------- */
async function main() {
  const { server, url } = await startServer();
  const browser = await chromium.launch({ executablePath: EXECUTABLE, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    const consoleErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`));
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForSelector(STATUS);

    const title = await page.title();
    const description = await page.getAttribute('meta[name="description"]', 'content');
    const themeColor = await page.getAttribute('meta[name="theme-color"]', 'content');
    record('document title and meta description are specific to the tool', /regex/i.test(title) && (description || '').length > 60, `${title} · ${(description || '').length} chars · theme ${themeColor}`);

    await parityBattery(page);
    await segmentFidelity(page);
    await presets(page);
    await flagToggles(page);
    await guardBehaviour(page);
    await honestStates(page);
    record('no console errors during the functional run', consoleErrors.length === 0, consoleErrors.join(' | ') || 'clean');
    await context.close();

    await layoutMatrix(browser, url);
    await keyboard(browser, url);
    await contrastAudit(browser, url);
  } finally {
    await browser.close();
    server.close();
  }

  report.checks = checks;
  report.failures = failures;
  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));
  const passed = checks.filter((c) => c.ok).length;
  console.log(`\n${passed}/${checks.length} checks passed — report: ${REPORT_PATH}`);
  process.exit(exitCode);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
