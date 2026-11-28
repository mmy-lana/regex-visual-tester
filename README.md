# Regex Visual Tester

A browser-only regular expression workbench: type a pattern, run it against your own text and
read every match back with its exact offsets and capture groups. There is no backend, no request
and no upload — the pattern is compiled and evaluated inside the tab.

Built with Angular 22.3.0 (standalone components, signals) and Tailwind CSS v4 (CSS-first `@theme`).

---

## What it actually does

- **Compiles a JavaScript `RegExp`** with the flags you type or toggle (`g`, `i`, `m`, `s`). The
  `g` flag is always applied so the result is a list of every match rather than only the first.
- **Lists every match** with its start offset, length and 1-based capture groups, and shades each
  match on a "proof sheet" copy of the text. The highlighted segments always reconstruct the input
  exactly, including the space between matches.
- **Rejects catastrophic patterns before evaluating them.** A static guard walks the pattern and
  refuses shapes that backtrack exponentially; the evaluation loop also enforces a per-step and a
  total time budget, and reports a timeout instead of freezing the tab.
- **Caps the list at 2000 matches** and says so in the UI ("Showing the first 2000 matches") instead
  of implying the list is complete.
- **Ships three presets** — email addresses, ISO dates, inline HTML tags — that are covered by unit
  tests against `String.matchAll` ground truth.

### What the guard covers, and what it does not

Rejected statically:

| Shape | Example |
| --- | --- |
| Unbounded quantifier over a group that already quantifies | `(a+)+$`, `(a*)*b`, `(\w+\s?)+$` |
| Quantified group containing an unbounded inner quantifier | `(a+){2,4}$` |
| Unbounded quantifier over overlapping alternation branches | `(a\|a)+$`, `(\d\|\w)+$` |
| Group repeated ≥ 8 times whose body can match empty | `(a?){20}`, `(a*){10}b` |

Everything else is evaluated, bounded by a 250 ms per-step and 250 ms total budget. The guard is
deliberately conservative in one direction and honest in the other: a few safe patterns built out of
the rejected shapes will be refused, and any pattern that is slow but not recognised is reported as a
timeout rather than silently hanging. Evaluation runs on the main thread — there is no Web Worker —
so the budgets are the only protection beyond the static check.

---

## Palette: "Risograph Proof"

The interface imitates a two-ink risograph proof: warm paper, a flat red ink and an ochre highlight,
with offset "letterpress" shadows instead of blurs. Every colour below is a `@theme` token in
`src/styles.css`; no component uses a raw Tailwind palette class, so the app has exactly one palette.
Ratios are measured in WCAG 2.1 terms against the three grounds used by the layout.

| Token | Hex | Role | on paper | on sheet | on well |
| --- | --- | --- | --- | --- | --- |
| `ink` | `#171410` | body text, keylines | 16.56 | 18.06 | 14.77 |
| `ink-muted` | `#5b5345` | secondary text | 6.84 | 7.46 | 6.10 |
| `ink-subtle` | `#6e6553` | labels, captions | 5.19 | 5.66 | 4.63 |
| `rule` | `#8d8069` | decorative rules (≥ 3:1) | 3.49 | 3.81 | 3.11 |
| `rule-soft` | `#d8cbb0` | hairlines (decorative only) | 1.45 | 1.58 | 1.29 |
| `accent` | `#8f2c1a` | primary action, focus ring | 7.45 | 8.12 | 6.64 |
| `accent-strong` | `#74220f` | hover | 9.57 | 10.44 | 8.54 |
| `accent-deep` | `#4d1508` | text on `accent-soft` | 13.28 | 14.48 | 11.84 |
| `calm` | `#12594a` | compiled state | 7.42 | 8.09 | 6.62 |
| `calm-deep` | `#0a352c` | text on `calm-soft` | 12.15 | 13.25 | 10.84 |
| `alert` | `#a1162c` | blocked state | 7.10 | 7.75 | 6.34 |
| `alert-deep` | `#5d0d1a` | text on `alert-soft` | 12.32 | 13.43 | 10.99 |
| `signal` | `#f6c65b` | match highlight (1.57:1 vs sheet — always paired with an ink keyline) | — | — | — |
| `signal-deep` | `#3d2a05` | text on `signal` | 12.36 | 13.49 | 11.03 |

Pairs that sit on a soft fill and are therefore listed separately: `ink` on `signal` 11.49 : 1,
`signal-deep` on `signal` 8.58 : 1, `accent-deep` on `accent-soft` 11.27 : 1, `calm-deep` on
`calm-soft` 10.61 : 1, `alert-deep` on `alert-soft` 10.57 : 1.

Grounds: `paper #f7f3e8`, `sheet #fffdf8`, `well #eee6d3`. Shadows are `--shadow-stamp-sm|md|lg`
(`2px 2px 0 0 ink`, `3px…`, `5px…`). A single `:focus-visible` rule in `@layer base` draws a 2 px
accent outline with a 2 px offset everywhere.

No colour carries meaning alone: state is always spelled out in words ("Compiled" / "Blocked" /
"No matches"), the flags show pressed state as a filled block **and** `aria-pressed`, and the
highlight colour is redundant with the offset list.

---

## Accessibility and layout

- One `<h1>`, one `<main>` (with a skip link as the first tab stop), a top-level `<header>` and
  `<footer>`; the compiler status is a `role="status"` / `aria-live="polite"` region.
- Flag toggles are real buttons with `aria-pressed` and names built from their visible text, so the
  visible label is contained in the accessible name.
- Interactive targets are at least 36 px tall (24 px minimum required by WCAG 2.5.8).
- The layout is a 7-column grid on `lg` (4 / 3 split) and a single column below that; it was measured
  at 320, 360, 390, 768, 1024, 1280 and 1920 px with no horizontal overflow.

---

## Verification

```bash
npm run lint                    # eslint 10, flat config
npm run test -- --watch=false   # 65 Vitest unit tests (engine, state, presets, flags)
npm run verify:axe              # builds, then axe-core 4.14.0 across 7 UI states x 2 viewports
npm run verify:flows            # builds, then 18 functional checks in headless Chromium
npm run verify                  # all of the above, in order
```

Results from the last full run (`npm run verify`, exit 0):

| Check | Result |
| --- | --- |
| Unit tests (Vitest) | 65 / 65 |
| ESLint | clean |
| `npm audit` | 0 vulnerabilities |
| axe-core: 7 states × phone 390×844 + desktop 1440×900, tags `wcag2a, wcag2aa, wcag21a, wcag21aa, best-practice` | 0 violations (14 probes) |
| Ground-truth parity: rendered highlights, offsets, group counts and cards vs `String.matchAll` | 10 / 10 cases identical |
| Highlight fidelity: segments rebuild the input byte-for-byte | 10 / 10 inputs |
| Presets | 3, 3 and 6 matches as documented |
| ReDoS guard: 4 catastrophic shapes blocked in < 1.5 s, 4 safe look-alikes accepted | pass |
| Honest states: empty pattern, syntax error, zero matches, capped list | pass (cap announced) |
| Layout: 7 viewports, no overflow, one `<h1>`, one `<main>`, ≥ 24 px targets, no console errors | pass |
| Keyboard: skip link first, focus reaches pattern and text, 2 px visible outline | pass |
| Contrast measured from rendered styles, 14 text/background pairs | lowest 5.19 : 1 (required 4.5) |
| Bundle | `main` 144.2 kB raw / 47.3 kB gzip, `styles` 20.7 kB / 4.7 kB gzip, 165 kB transferred |

Measured in headless Chromium against the production build: TTFB 1 ms, DOMContentLoaded 14 ms,
load 15 ms, LCP 28 ms, no long tasks, keystroke → rendered matches 1 ms. First Contentful Paint is
**not** emitted by this headless build and is reported as `n/a` rather than guessed. These are
loopback numbers with no network, so they say nothing about real-world transfer times.

The probes live in `scripts/` (`axe-perf-probe.mjs`, `verify-flows.mjs`, and the shared
`serve-dist.mjs`). Both drive the real UI through the DOM and write JSON reports to `/tmp`.

---

## Structure

```text
src/
└── app/
    ├── core/
    │   ├── models/regex.model.ts              # match, group and segment contracts
    │   └── services/regex-engine.service.ts   # compile + static ReDoS guard + bounded matching
    ├── shared/components/ui/{badge,button,card}/  # stamped, palette-only primitives
    └── features/tester/
        ├── services/tester-state.service.ts   # one memoised evaluation behind signals
        ├── components/regex-input/            # pattern + flags + compile status (live region)
        ├── components/test-string/            # the text under test
        ├── components/match-highlighter/      # proof sheet with offsets and zero-width markers
        ├── components/explanation-panel/      # per-match offsets/groups + token cheat sheet
        └── tester.component.ts                # page shell, presets, layout
```

`RegexEngineService` is the only place that touches `RegExp`; `TesterStateService` exposes one
`computed` evaluation so the highlight, the status banner and the breakdown can never disagree.
The tests in `regex-engine.service.spec.ts` compare the engine against `String.matchAll` for a
fixture battery, assert that segments concatenate to the input, and pin the guard's catastrophic and
safe corpora — including the boundary of the "emptyable body repeated ≥ 8 times" rule.

---

## Local development

```bash
npm install
npm run start      # ng serve — http://localhost:4200/
npm run build      # dist/regex-visual-tester/browser
```

`npm run start` uses the default Angular port (4200); pass `-- --port 4300 --strictPort` to pin it.

## Deployment

`vercel.json` sets `outputDirectory` to `dist/regex-visual-tester/browser` and rewrites every path to
`/index.html`. The app has no environment variables, no API routes and no server component, so any
static host works.

## License

MIT — see `LICENSE`.
