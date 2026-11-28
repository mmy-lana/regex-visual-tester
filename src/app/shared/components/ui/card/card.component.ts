import { Component, input } from '@angular/core';

@Component({
  selector: 'app-ui-card',
  standalone: true,
  template: `
    <section class="overflow-hidden border-2 border-ink bg-sheet shadow-stamp">
      @if (title()) {
        <div class="flex flex-wrap items-center justify-between gap-2 border-b-2 border-ink bg-well px-4 py-3">
          <h2 class="font-mono text-[11px] font-extrabold uppercase tracking-widest text-ink">{{ title() }}</h2>
          <ng-content select="[card-header-actions]"></ng-content>
        </div>
      }
      <div class="p-4 sm:p-5">
        <ng-content></ng-content>
      </div>
    </section>
  `
})
export class CardComponent {
  title = input<string>('');
}
