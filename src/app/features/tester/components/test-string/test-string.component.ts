import { Component, inject } from '@angular/core';
import { TesterStateService } from '../../services/tester-state.service';

@Component({
  selector: 'app-test-string',
  standalone: true,
  template: `
    <div class="space-y-1.5">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <label for="test-string-input" class="font-mono text-[10px] font-extrabold uppercase tracking-widest text-ink-subtle">
          Test string
        </label>
        <span class="font-mono text-[10px] text-ink-subtle">
          {{ state.testString().length }} characters · newlines are preserved
        </span>
      </div>
      <div class="border-2 border-ink bg-sheet shadow-stamp-sm focus-within:border-accent">
        <textarea
          id="test-string-input"
          [value]="state.testString()"
          (input)="onTextInput($event)"
          rows="6"
          spellcheck="false"
          placeholder="Paste or type the text you want to test against…"
          class="block min-h-[140px] w-full resize-y bg-transparent p-4 font-mono text-xs leading-relaxed text-ink outline-none placeholder:text-ink-subtle"
        ></textarea>
      </div>
    </div>
  `
})
export class TestStringComponent {
  state = inject(TesterStateService);

  onTextInput(event: Event) {
    this.state.testString.set((event.target as HTMLTextAreaElement).value);
  }
}
