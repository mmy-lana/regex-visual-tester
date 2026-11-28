import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TesterStateService } from '../../services/tester-state.service';

@Component({
  selector: 'app-match-highlighter',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="space-y-2">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h3 class="font-mono text-[10px] font-extrabold uppercase tracking-widest text-ink-subtle">Proof sheet</h3>
        <p class="font-mono text-[10px] text-ink-muted" data-testid="highlighter-count">{{ summary() }}</p>
      </div>

      <div
        class="min-h-[140px] overflow-x-auto border-2 border-ink bg-sheet p-4 font-mono text-xs leading-relaxed text-ink-muted shadow-stamp-sm"
      >
        @if (state.segments().length === 0) {
          <span class="italic text-ink-subtle">Add a test string and a pattern to see the highlighted proof.</span>
        } @else {
          <span class="whitespace-pre-wrap break-words">
            @for (seg of state.segments(); track $index) {
              @if (seg.isMatch) {
                @if (seg.text === '') {
                  <!-- Zero-width match: a caret instead of an invisible empty box -->
                  <span
                    data-testid="match-span"
                    [attr.data-match-id]="seg.matchId"
                    [attr.data-index]="seg.index"
                    data-zero-width="true"
                    [attr.title]="'Zero-width match #' + seg.matchId + ' at index ' + seg.index"
                    [class]="zeroWidthClasses(seg.matchId || null)"
                    aria-hidden="true"
                  ></span>
                } @else {
                  <span
                    data-testid="match-span"
                    [attr.data-match-id]="seg.matchId"
                    [attr.data-index]="seg.index"
                    [attr.title]="tooltip(seg.matchId || null, seg.index)"
                    (mouseenter)="activeId.set(seg.matchId || null)"
                    (mouseleave)="activeId.set(null)"
                    [class]="matchClasses(seg.matchId || null)"
                  >{{ seg.text }}</span>
                }
              } @else {
                <span>{{ seg.text }}</span>
              }
            }
          </span>
        }
      </div>
    </div>
  `
})
export class MatchHighlighterComponent {
  state = inject(TesterStateService);
  activeId = signal<number | null>(null);

  summary = computed(() => {
    const count = this.state.matches().length;
    const chars = this.state.matches().reduce((total, m) => total + m.text.length, 0);
    if (this.state.regexResult().error !== null) return 'Blocked — nothing highlighted';
    if (count === 0) return 'No matches — the full text is shown as-is';
    const capped = this.state.regexResult().truncated ? ' (first ' + count + ', capped)' : '';
    return `${count} ${count === 1 ? 'match' : 'matches'} shaded in ochre${capped} · ${chars} characters`;
  });

  tooltip(matchId: number | null, index: number): string {
    return `Match #${matchId} · starts at index ${index}`;
  }

  /** The active match inverts to riso red so hover/focus state is a fill, not a hue shift. */
  matchClasses(matchId: number | null): string {
    const base =
      'cursor-help border-b-2 font-bold transition-colors duration-150 ';
    return (
      base +
      (this.activeId() === matchId
        ? 'border-accent-strong bg-accent text-sheet'
        : 'border-ink bg-signal text-signal-deep')
    );
  }

  zeroWidthClasses(matchId: number | null): string {
    return (
      'mx-px inline-block h-3.5 w-0.5 translate-y-0.5 align-middle transition-colors duration-150 ' +
      (this.activeId() === matchId ? 'bg-accent-strong' : 'bg-accent')
    );
  }
}
