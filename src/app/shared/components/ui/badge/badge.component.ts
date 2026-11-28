import { Component, computed, input } from '@angular/core';

type BadgeTone = 'ink' | 'accent' | 'calm' | 'alert';

@Component({
  selector: 'app-ui-badge',
  standalone: true,
  template: `
    <span [class]="classes()">
      <ng-content></ng-content>
    </span>
  `
})
export class BadgeComponent {
  tone = input<BadgeTone>('ink');

  /** Soft fills are always paired with their `-deep` ink (>= 10:1). */
  private readonly toneClasses: Record<BadgeTone, string> = {
    ink: 'bg-well text-ink border-ink',
    accent: 'bg-accent-soft text-accent-deep border-accent',
    calm: 'bg-calm-soft text-calm-deep border-calm',
    alert: 'bg-alert-soft text-alert-deep border-alert'
  };

  classes = computed(
    () =>
      'inline-flex items-center gap-1 border px-2 py-0.5 font-mono text-[11px] font-bold uppercase tracking-wide ' +
      this.toneClasses[this.tone()]
  );
}
