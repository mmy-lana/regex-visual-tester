import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TesterStateService } from '../../services/tester-state.service';

interface FlagOption {
  char: 'i' | 'm' | 's';
  name: string;
  desc: string;
}

@Component({
  selector: 'app-regex-input',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="space-y-4">
      <!-- Expression bar -->
      <div class="space-y-1.5">
        <div class="flex items-baseline justify-between gap-3">
          <label for="regex-pattern" class="font-mono text-[10px] font-extrabold uppercase tracking-widest text-ink-subtle">
            Pattern
          </label>
          <span class="font-mono text-[10px] text-ink-subtle">JavaScript flavour</span>
        </div>

        <div class="flex items-stretch border-2 border-ink bg-sheet shadow-stamp-sm focus-within:border-accent">
          <span aria-hidden="true" class="flex select-none items-center border-r-2 border-ink bg-well px-3 font-mono text-base font-bold text-ink-muted">/</span>
          <input
            id="regex-pattern"
            type="text"
            spellcheck="false"
            autocapitalize="off"
            autocomplete="off"
            [value]="state.pattern()"
            (input)="onPatternInput($event)"
            placeholder="[A-Za-z0-9]+"
            aria-describedby="regex-pattern-hint"
            class="w-full min-w-0 bg-transparent px-3 py-3 font-mono text-sm text-ink outline-none placeholder:text-ink-subtle md:text-base"
          />
          <span aria-hidden="true" class="flex select-none items-center border-x-2 border-ink bg-well px-3 font-mono text-base font-bold text-ink-muted">/</span>
          <input
            type="text"
            inputmode="text"
            spellcheck="false"
            autocapitalize="off"
            autocomplete="off"
            [value]="state.flags()"
            (input)="onFlagsInput($event)"
            placeholder="g"
            aria-label="Regular expression flags"
            class="w-16 shrink-0 bg-well px-2 py-3 text-center font-mono text-sm font-bold text-ink outline-none placeholder:text-ink-subtle md:text-base"
          />
        </div>

        <p id="regex-pattern-hint" class="font-mono text-[10px] text-ink-subtle">
          The <span class="font-bold text-ink-muted">g</span> flag is always applied so every match is listed; the other flags behave like the browser's own.
        </p>
      </div>

      <!-- Compiler status -->
      @if (state.regexResult().error; as error) {
        <div
          role="status"
          aria-live="polite"
          data-testid="compiler-status"
          data-state="error"
          class="border-2 border-alert bg-alert-soft p-3 shadow-stamp-sm"
        >
          <p class="mb-1 flex flex-wrap items-center gap-2 font-mono text-[10px] font-extrabold uppercase tracking-widest text-alert-deep">
            <span class="bg-alert px-1.5 py-0.5 text-sheet">Blocked</span>
            Pattern not evaluated
          </p>
          <p class="break-words font-mono text-xs font-semibold text-alert-deep">{{ error }}</p>
          @if (isGuardError(error)) {
            <p class="mt-1.5 font-mono text-[11px] leading-relaxed text-alert-deep">
              Patterns that repeat a group which already repeats — like <code class="bg-sheet px-1">(a+)+</code> — hit
              exponential backtracking. Rewrite them to repeat a single unit instead.
            </p>
          }
        </div>
      } @else {
        <div
          role="status"
          aria-live="polite"
          data-testid="compiler-status"
          data-state="ok"
          class="border-2 border-calm bg-calm-soft p-3 shadow-stamp-sm"
        >
          <p class="mb-1 flex flex-wrap items-center gap-2 font-mono text-[10px] font-extrabold uppercase tracking-widest text-calm-deep">
            <span class="bg-calm px-1.5 py-0.5 text-sheet">Compiled</span>
            Pattern accepted
          </p>
          <p class="font-mono text-xs font-semibold text-calm-deep">
            @if (state.regexResult().truncated) {
              Showing the first {{ state.matches().length }} matches — the text contains more.
            } @else {
              {{ state.matches().length }} {{ state.matches().length === 1 ? 'match' : 'matches' }} found in the current text.
            }
          </p>
        </div>
      }

      <!-- Flag toggles -->
      <div>
        <h3 class="mb-2 font-mono text-[10px] font-extrabold uppercase tracking-widest text-ink-subtle">Flags</h3>
        <div class="flex flex-wrap gap-1.5">
          <!-- g is pinned: the list semantics need it, so it is stated, not offered as a no-op toggle -->
          <span
            class="inline-flex min-h-9 items-center gap-1.5 border-2 border-ink bg-well px-2.5 py-1 text-ink"
            title="Global search is always on so every match is listed"
          >
            <span class="font-mono text-xs font-extrabold">g</span>
            <span class="font-mono text-[10px] font-bold uppercase tracking-wide">Always on</span>
          </span>
          @for (flagOpt of flagOptions; track flagOpt.char) {
            <button
              type="button"
              (click)="toggleFlag(flagOpt.char)"
              [attr.aria-pressed]="hasFlag(flagOpt.char)"
              [attr.title]="flagOpt.desc"
              [class]="flagClasses(flagOpt.char)"
            >
              <span class="font-mono text-xs font-extrabold">{{ flagOpt.char }}</span>
              <span class="font-mono text-[10px] font-bold uppercase tracking-wide">{{ flagOpt.name }}</span>
            </button>
          }
        </div>
      </div>
    </div>
  `
})
export class RegexInputComponent {
  state = inject(TesterStateService);

  flagOptions: FlagOption[] = [
    { char: 'i', name: 'Insensitive', desc: 'Ignore letter case' },
    { char: 'm', name: 'Multiline', desc: '^ and $ match at line breaks' },
    { char: 's', name: 'Dotall', desc: '. also matches newlines' }
  ];

  onPatternInput(event: Event) {
    this.state.pattern.set((event.target as HTMLInputElement).value);
  }

  onFlagsInput(event: Event) {
    const value = (event.target as HTMLInputElement).value.toLowerCase();
    this.state.flags.set(value.replace(/[^gims]/g, ''));
  }

  hasFlag(char: string): boolean {
    return this.state.flags().includes(char);
  }

  toggleFlag(char: string) {
    const current = this.state.flags();
    if (current.includes(char)) {
      this.state.flags.set(current.replace(char, ''));
    } else {
      this.state.flags.set(current + char);
    }
  }

  isGuardError(error: string | null): boolean {
    return error !== null && /ReDoS/i.test(error);
  }

  /** On state pairs a fill with an ink keyline, so the toggle is not colour-only. */
  flagClasses(char: string): string {
    const base =
      'inline-flex min-h-9 cursor-pointer items-center gap-1.5 border-2 border-ink px-2.5 py-1 select-none ';
    return (
      base +
      (this.hasFlag(char)
        ? 'bg-ink text-sheet shadow-stamp-sm'
        : 'bg-sheet text-ink-muted hover:bg-well hover:text-ink')
    );
  }
}
