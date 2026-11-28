#!/usr/bin/env node
/**
 * Accessibility + performance probe for regex-visual-tester.
 *
 *   A. Axe pass — axe-core 4.14.0 against the production build in every
 *      meaningful UI state (default, empty pattern, syntax error, ReDoS guard,
 *      no matches, many matches with groups, flag toggles), at a phone
 *      (390x844) and a desktop (1440x900) viewport.
 *   B. Honest measurements — navigation timing, FCP/LCP, long tasks, keystroke
 *      to rendered-match latency, and dist bundle sizes (raw + gzip).
 *
 * Honesty contract: every number printed is measured in headless Chromium
 * against the same production build; nothing is extrapolated. A metric that
 * cannot be measured in this environment is reported as a gap, never guessed.
 *
 * Usage: PLAYWRIGHT_BROWSERS_PATH=/tmp/pw-browsers node scripts/axe-perf-probe.mjs
 * Exit:  0 = no axe violations and the probe finished, 1 = violation or failure.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { DIST_DIR, startServer } from './serve-dist.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const BROWSERS_PATH = process.env.PLAYWRIGHT_BROWSERS_PATH || '/tmp/pw-browsers';
const AXE_SOURCE = fs.readFileSync(
  path.join(path.dirname(require.resolve('axe-core')), 'axe.min.js'),
  'utf8'
);
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'];

let exitCode = 0;
const failures = [];
const axeReport = [];
const perfReport = {};

function fail(message) {
  failures.push(message);
  exitCode = 1;
  console.error(`FAIL  ${message}`);
}

function findExecutable(root) {
  const found = [];
  const walk = (dir, depth) => {
    if (depth > 6) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full, depth + 1);
      else if (entry.name === 'chrome' || entry.name === 'headless_shell') found.push(full);
    }
  };
  walk(root, 0);
  return found.find((p) => p.includes('headless_shell')) || found[0];
}

/* ---------------------------------------------------------------- */
/* State drivers: each mutates the real UI, never internal state.     */
/* ---------------------------------------------------------------- */
async function setPattern(page, pattern) {
  await page.locator('#regex-pattern').fill(pattern);
}
async function setText(page, text) {
  await page.locator('#test-string-input').fill(text);
}

const RICH_TEXT =
  'Invoice INV-2026-0042 issued 2026-07-25 to sales@company.com; rush order INV-2026-0043 issued 2026-11-12 to ops@domain.co.jp.';

const STATES = [
  {
    name: 'default',
    setup: async (page) => {
      await page.waitForSelector('[data-testid="compiler-status"]');
    },
  },
  {
    name: 'empty-pattern',
    setup: async (page) => {
      await setPattern(page, '');
      await page.waitForSelector('[data-testid="compiler-status"][data-state="error"]');
    },
  },
  {
    name: 'syntax-error',
    setup: async (page) => {
      await setText(page, 'text to test');
      await setPattern(page, '([a-z');
      await page.waitForSelector('[data-testid="compiler-status"][data-state="error"]');
    },
  },
  {
    name: 'redos-guard',
    setup: async (page) => {
      await setText(page, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!');
      await setPattern(page, '(a+)+$');
      await page.waitForSelector('[data-testid="compiler-status"][data-state="error"]');
    },
  },
  {
    name: 'no-matches',
    setup: async (page) => {
      await setText(page, RICH_TEXT);
      await setPattern(page, 'zzz-nothing-here');
      await page.waitForSelector('[data-testid="compiler-status"][data-state="ok"]');
    },
  },
  {
    name: 'many-matches-groups',
    setup: async (page) => {
      await setText(page, RICH_TEXT);
      await setPattern(page, '(INV)-(\\d{4})-(\\d{4})');
      await page.waitForFunction(
        () => document.querySelectorAll('[data-testid="match-card"]').length === 2
      );
    },
  },
  {
    name: 'flags-toggled',
    setup: async (page) => {
      await setText(page, 'Hello HELLO hello');
      await setPattern(page, 'hello');
      await page.getByRole('button', { name: /Insensitive/ }).click();
      await page.waitForFunction(
        () => document.querySelectorAll('[data-testid="match-span"]').length === 3
      );
    },
  },
];

const VIEWPORTS = [
  { label: 'phone', width: 390, height: 844 },
  { label: 'desktop', width: 1440, height: 900 },
];

async function runAxe(page, stateName, viewport) {
  // Let any CSS transition settle so axe measures the resting state.
  await page.waitForTimeout(200);
  await page.evaluate((source) => {
    if (!window.axe) {
      const script = document.createElement('script');
      script.textContent = source;
      document.head.appendChild(script);
    }
  }, AXE_SOURCE);

  const violations = await page.evaluate(async (tags) => {
    const result = await window.axe.run(document, { runOnly: { type: 'tag', values: tags } });
    return result.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      nodes: v.nodes.length,
      targets: v.nodes.slice(0, 3).map((n) => n.target.join(' ')),
    }));
  }, AXE_TAGS);

  axeReport.push({ state: stateName, viewport: viewport.label, violations });
  if (violations.length === 0) {
    console.log(`axe[${stateName} @ ${viewport.label}]: 0 violations`);
    return;
  }
  for (const v of violations) {
    fail(`axe[${stateName} @ ${viewport.label}] ${v.impact}/${v.id} (${v.nodes}): ${v.help} — ${v.targets.join(' | ')}`);
  }
}

async function measurePerf(page, url) {
  const nav = await page.evaluate(async () => {
    const navEntry = performance.getEntriesByType('navigation')[0];
    const paint = performance.getEntriesByType('paint');
    const fcp = paint.find((p) => p.name === 'first-contentful-paint')?.startTime ?? null;

    // LCP is only available through a buffered observer, and some headless
    // builds do not emit it at all — report null rather than invent a number.
    const lcp = await new Promise((resolve) => {
      let done = false;
      const finish = (value) => {
        if (!done) {
          done = true;
          resolve(value);
        }
      };
      try {
        const observer = new PerformanceObserver((list) => {
          const entries = list.getEntries();
          if (entries.length > 0) finish(Math.round(entries.at(-1).startTime));
        });
        observer.observe({ type: 'largest-contentful-paint', buffered: true });
      } catch {
        finish(null);
      }
      setTimeout(() => finish(null), 1200);
    });

    return {
      ttfb: Math.round(navEntry.responseStart),
      domContentLoaded: Math.round(navEntry.domContentLoadedEventEnd),
      load: Math.round(navEntry.loadEventEnd),
      fcp: fcp === null ? null : Math.round(fcp),
      lcp,
      transferKB: Math.round(
        performance
          .getEntriesByType('resource')
          .reduce((total, r) => total + (r.transferSize || 0), 0) / 1024
      ),
    };
  });

  const longTasks = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const entries = [];
        const observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) entries.push(Math.round(entry.duration));
        });
        try {
          observer.observe({ type: 'longtask', buffered: true });
        } catch {
          resolve({ supported: false, durations: [] });
          return;
        }
        setTimeout(() => {
          observer.disconnect();
          resolve({ supported: true, durations: entries });
        }, 500);
      })
  );

  // Keystroke -> rendered matches latency (main-thread cost of the app itself).
  const typedLatency = await page.evaluate(async () => {
    const input = document.querySelector('#regex-pattern');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const samples = [];
    for (const pattern of ['\\d', '\\d{4}', '\\d{4}-\\d{2}', '\\d{4}-\\d{2}-\\d{2}']) {
      const start = performance.now();
      setter.call(input, pattern);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      // Wait for the DOM to reflect the new match count.
      await new Promise((resolve) => {
        const tick = () => {
          if (document.querySelectorAll('[data-testid="match-card"]').length > 0) resolve();
          else requestAnimationFrame(tick);
        };
        tick();
      });
      samples.push(Math.round(performance.now() - start));
    }
    return samples;
  });

  perfReport.navigation = nav;
  perfReport.longTasks = longTasks;
  perfReport.keystrokeToRenderMs = typedLatency;
  perfReport.url = url;

  console.log(
    `perf: TTFB ${nav.ttfb}ms · DCL ${nav.domContentLoaded}ms · load ${nav.load}ms · ` +
      `FCP ${fmt(nav.fcp)} · LCP ${fmt(nav.lcp)} · transfer ${nav.transferKB}kB · ` +
      `long tasks ${longTasks.supported ? longTasks.durations.join('/') || 'none' : 'unsupported'} · ` +
      `keystroke→render ${typedLatency.join('/')}ms`
  );
}

const fmt = (ms) => (ms === null ? 'n/a' : `${ms}ms`);

function bundleSizes() {
  const files = fs
    .readdirSync(DIST_DIR)
    .filter((f) => /\.(js|css|html|ico)$/.test(f))
    .map((f) => {
      const raw = fs.readFileSync(path.join(DIST_DIR, f));
      return { file: f, rawKB: +(raw.length / 1024).toFixed(1), gzipKB: +(zlib.gzipSync(raw).length / 1024).toFixed(1) };
    });
  perfReport.bundles = files;
  for (const f of files) console.log(`bundle: ${f.file} — ${f.rawKB} kB raw / ${f.gzipKB} kB gzip`);
  const js = files.filter((f) => f.file.endsWith('.js')).reduce((t, f) => t + f.gzipKB, 0);
  perfReport.jsGzipTotalKB = +js.toFixed(1);
  if (js > 400) fail(`JS payload ${js} kB gzip exceeds the 400 kB budget`);
}

/* ---------------------------------------------------------------- */
async function main() {
  const { server, url } = await startServer();
  const executablePath = findExecutable(BROWSERS_PATH);
  if (!executablePath) throw new Error(`No Chromium under ${BROWSERS_PATH}`);

  const browser = await chromium.launch({
    executablePath,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  try {
    for (const viewport of VIEWPORTS) {
      const context = await browser.newContext({ viewport });
      for (const state of STATES) {
        const page = await context.newPage();
        const consoleErrors = [];
        page.on('console', (msg) => {
          if (msg.type() === 'error') consoleErrors.push(msg.text());
        });
        page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`));

        await page.goto(url, { waitUntil: 'load' });
        await state.setup(page);
        await runAxe(page, state.name, viewport);

        if (consoleErrors.length > 0) {
          fail(`console[${state.name} @ ${viewport.label}]: ${consoleErrors.join(' | ')}`);
        }
        await page.close();
      }
      await context.close();
    }

    const perfContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const perfPage = await perfContext.newPage();
    await perfPage.goto(url, { waitUntil: 'load' });
    await perfPage.waitForSelector('[data-testid="compiler-status"]');
    await measurePerf(perfPage, url);
    await perfContext.close();

    bundleSizes();
  } finally {
    await browser.close();
    server.close();
  }

  const totalViolations = axeReport.reduce((t, r) => t + r.violations.length, 0);
  console.log(`\naxe: ${totalViolations} violation(s) across ${axeReport.length} probes`);
  fs.writeFileSync('/tmp/axe-perf-report.json', JSON.stringify({ axeReport, perfReport, failures }, null, 2));
  console.log(`report: /tmp/axe-perf-report.json`);
  process.exit(exitCode);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
