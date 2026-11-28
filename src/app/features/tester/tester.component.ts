import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TesterStateService } from './services/tester-state.service';
import { CardComponent } from '../../shared/components/ui/card/card.component';
import { ButtonComponent } from '../../shared/components/ui/button/button.component';
import { RegexInputComponent } from './components/regex-input/regex-input.component';
import { TestStringComponent } from './components/test-string/test-string.component';
import { MatchHighlighterComponent } from './components/match-highlighter/match-highlighter.component';
import { ExplanationPanelComponent } from './components/explanation-panel/explanation-panel.component';

interface Preset {
  name: string;
  pattern: string;
  flags: string;
  text: string;
}

@Component({
  selector: 'app-tester',
  standalone: true,
  imports: [
    CommonModule,
    CardComponent,
    ButtonComponent,
    RegexInputComponent,
    TestStringComponent,
    MatchHighlighterComponent,
    ExplanationPanelComponent
  ],
  template: `
    <div class="min-h-screen bg-paper text-ink">
      <a
        href="#main"
        class="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-10 focus:border-2 focus:border-ink focus:bg-signal focus:px-3 focus:py-2 focus:font-mono focus:text-xs focus:font-bold focus:uppercase focus:tracking-widest focus:text-signal-deep"
        >Skip to the tester</a
      >
      <div class="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-10 lg:px-8">
        <!-- Header -->
        <header class="border-b-4 border-ink pb-6">
          <div class="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div class="min-w-0">
              <div class="mb-2 flex flex-wrap items-center gap-2">
                <span class="bg-ink px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-widest text-sheet">Utility</span>
                <span class="font-mono text-[10px] font-bold uppercase tracking-widest text-ink-subtle">v1.0.0</span>
              </div>
              <h1 class="font-mono text-2xl font-extrabold uppercase leading-tight tracking-tight text-ink sm:text-3xl">
                RegEx Visual Tester
              </h1>
              <p class="mt-2 max-w-2xl font-mono text-xs leading-relaxed text-ink-muted">
                Compile a pattern, run it against your own text and read every match back with its exact
                offsets and capture groups. Everything runs in this tab — nothing is uploaded.
              </p>
            </div>

            <dl class="grid shrink-0 grid-cols-1 gap-x-6 gap-y-1 font-mono text-[10px] uppercase tracking-widest sm:grid-cols-2 lg:text-right">
              <dt class="text-ink-subtle">Engine</dt>
              <dd class="mb-1 font-bold text-ink sm:mb-0">Native RegExp</dd>
              <dt class="text-ink-subtle">Guard</dt>
              <dd class="mb-1 font-bold text-ink sm:mb-0">Static ReDoS check</dd>
              <dt class="text-ink-subtle">Thread</dt>
              <dd class="mb-1 font-bold text-ink sm:mb-0">This tab only</dd>
              <dt class="text-ink-subtle">Data</dt>
              <dd class="font-bold text-ink">Never uploaded</dd>
            </dl>
          </div>
        </header>

        <main id="main" tabindex="-1">
        <!-- Preset bar -->
        <section class="mt-6" aria-label="Preset patterns">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="mr-1 w-full font-mono text-[10px] font-extrabold uppercase tracking-widest text-ink-subtle sm:w-auto">
              Presets
            </h2>
            @for (preset of presets; track preset.name) {
              <app-ui-button variant="secondary" size="sm" (click)="applyPreset(preset)">
                {{ preset.name }}
              </app-ui-button>
            }
          </div>
        </section>

        <!-- Workspace -->
        <div class="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-7">
          <div class="space-y-6 lg:col-span-4">
            <app-ui-card title="Compiler Configuration">
              <app-regex-input></app-regex-input>
            </app-ui-card>

            <app-ui-card title="Workspace">
              <div class="space-y-5">
                <app-test-string></app-test-string>
                <div class="border-t-2 border-rule-soft pt-5">
                  <app-match-highlighter></app-match-highlighter>
                </div>
              </div>
            </app-ui-card>
          </div>

          <div class="lg:col-span-3">
            <app-ui-card title="Breakdown &amp; Guide">
              <app-explanation-panel></app-explanation-panel>
            </app-ui-card>
          </div>
        </div>
        </main>

        <footer class="mt-8 border-t-2 border-rule-soft pt-4 font-mono text-[10px] uppercase leading-relaxed tracking-widest text-ink-subtle">
          Patterns run in this tab behind a static backtracking guard and a per-evaluation time budget.
        </footer>
      </div>
    </div>
  `
})
export class TesterComponent {
  state = inject(TesterStateService);

  presets: Preset[] = [
    {
      name: 'Email Address Parser',
      pattern: '\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}\\b',
      flags: 'g',
      text: 'Send details to sales@company.com or engineering@domain.co.jp. Send invoices directly to payment-team@finance.org.'
    },
    {
      name: 'ISO Date Format (YYYY-MM-DD)',
      pattern: '\\b\\d{4}-\\d{2}-\\d{2}\\b',
      flags: 'g',
      text: 'Operations scheduled for launch on 2026-07-25. The deadline is fixed on 2026-11-12 with updates due by 2027-01-10.'
    },
    {
      name: 'Inline HTML Tags',
      pattern: '<\\/?[a-z][a-z0-9]*\\b[^>]*>',
      flags: 'gi',
      text: 'Check this out: <div>Welcome to <b>Angular Standalone</b> design paradigms. Have <i>fun</i>!</div>'
    }
  ];

  applyPreset(preset: Preset) {
    this.state.pattern.set(preset.pattern);
    this.state.flags.set(preset.flags);
    this.state.testString.set(preset.text);
  }
}
