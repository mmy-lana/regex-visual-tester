import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TesterStateService } from '../../services/tester-state.service';
import { BadgeComponent } from '../../../../shared/components/ui/badge/badge.component';

interface CheatSheetRow {
  token: string;
  desc: string;
}

@Component({
  selector: 'app-explanation-panel',
  standalone: true,
  imports: [CommonModule, BadgeComponent],
  template: `
    <div class="space-y-6">
      <!-- Parsed matches -->
      <div class="space-y-2">
        <h3 class="flex items-baseline justify-between gap-2 border-b-2 border-rule-soft pb-1">
          <span class="font-mono text-[10px] font-extrabold uppercase tracking-widest text-ink">Parsed matches</span>
          <span class="font-mono text-[10px] font-bold text-ink-muted" data-testid="match-total">{{ state.matches().length }}</span>
        </h3>

        @if (state.matches().length === 0) {
          <div class="border-2 border-dashed border-rule bg-well p-4 text-center">
            @if (state.regexResult().error) {
              <p class="font-mono text-[11px] leading-relaxed text-ink-muted">
                Nothing to parse — the pattern did not compile. The compiler status above has the reason.
              </p>
            } @else {
              <p class="font-mono text-[11px] leading-relaxed text-ink-muted">
                The pattern compiles but finds nothing in this text. Offsets appear here as soon as it matches.
              </p>
            }
          </div>
        } @else {
          <div
            class="max-h-[320px] space-y-2.5 overflow-y-auto pr-1"
            tabindex="0"
            role="group"
            aria-label="Parsed match details — scrollable list"
          >
            @for (match of state.matches(); track match.id) {
              <article
                data-testid="match-card"
                [attr.data-match-id]="match.id"
                [attr.data-index]="match.index"
                [attr.data-length]="match.text.length"
                [attr.data-groups]="match.groups.length"
                class="border-2 border-ink bg-sheet p-3 shadow-stamp-sm"
              >
                <div class="mb-2 flex flex-wrap items-center justify-between gap-1.5">
                  <span class="font-mono text-[11px] font-extrabold uppercase tracking-widest text-ink">Match #{{ match.id }}</span>
                  <span class="flex flex-wrap items-center gap-1">
                    <app-ui-badge tone="ink">index {{ match.index }}</app-ui-badge>
                    <app-ui-badge tone="ink">{{ match.text.length }} chars</app-ui-badge>
                  </span>
                </div>

                @if (match.text === '') {
                  <p class="border border-rule-soft bg-well px-2 py-1.5 font-mono text-[11px] italic text-ink-muted">
                    Zero-width match — the pattern asserted something without consuming characters.
                  </p>
                } @else {
                  <p class="overflow-x-auto border border-rule-soft bg-well px-2 py-1.5 font-mono text-[11px] font-bold break-words text-ink">{{ match.text }}</p>
                }

                @if (match.groups.length > 0) {
                  <div class="mt-2 space-y-1 border-l-2 border-accent pl-2.5">
                    @for (group of match.groups; track group.index) {
                      <p class="flex flex-wrap items-baseline gap-1.5 font-mono text-[10px] text-ink-muted">
                        <span class="font-extrabold uppercase tracking-wide text-ink">Group {{ group.index }}</span>
                        @if (group.value) {
                          <span class="border border-rule-soft bg-sheet px-1 font-bold text-ink">{{ group.value }}</span>
                        } @else {
                          <span class="italic">did not participate</span>
                        }
                      </p>
                    }
                  </div>
                }
              </article>
            }
          </div>
        }
      </div>

      <!-- Cheat sheet -->
      <div class="space-y-2">
        <h3 class="border-b-2 border-rule-soft pb-1 font-mono text-[10px] font-extrabold uppercase tracking-widest text-ink">
          Token cheat sheet
        </h3>
        <dl class="grid grid-cols-1 gap-1">
          @for (row of cheatsheet; track row.token) {
            <div class="grid grid-cols-[auto_1fr] items-baseline gap-2 border border-rule-soft bg-well px-2 py-1.5">
              <dt class="w-[4.5rem] border border-rule bg-sheet px-1.5 py-0.5 text-center font-mono text-[11px] font-extrabold text-ink">{{ row.token }}</dt>
              <dd class="font-mono text-[11px] leading-snug text-ink-muted">{{ row.desc }}</dd>
            </div>
          }
        </dl>
        <p class="font-mono text-[10px] leading-relaxed text-ink-subtle">
          Tokens are written exactly as they appear inside a pattern.
        </p>
      </div>
    </div>
  `
})
export class ExplanationPanelComponent {
  state = inject(TesterStateService);

  cheatsheet: CheatSheetRow[] = [
    { token: '\\w', desc: 'Any ASCII word character' },
    { token: '\\d', desc: 'Any digit, same as [0-9]' },
    { token: '[^a]', desc: 'Any character except "a"' },
    { token: 'a{3}', desc: 'Exactly three "a"' },
    { token: '(?:a)', desc: 'Non-capturing group' },
    { token: '(?<n>a)', desc: 'Named capture group' }
  ];
}
