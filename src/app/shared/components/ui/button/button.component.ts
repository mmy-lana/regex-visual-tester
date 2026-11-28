import { Component, computed, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';

type ButtonVariant = 'primary' | 'secondary';
type ButtonSize = 'sm' | 'md';

@Component({
  selector: 'app-ui-button',
  standalone: true,
  imports: [CommonModule],
  template: `
    <button
      [type]="type()"
      (click)="click.emit($event)"
      [class]="classes()"
    >
      <ng-content></ng-content>
    </button>
  `
})
export class ButtonComponent {
  type = input<string>('button');
  variant = input<ButtonVariant>('secondary');
  size = input<ButtonSize>('md');
  click = output<MouseEvent>();

  /**
   * Both variants keep a 2px ink keyline and an offset shadow so the control
   * reads as a stamped block; `primary` uses the riso red fill (sheet text at
   * 8.12:1) and `secondary` keeps ink on paper (16.56:1).
   */
  private readonly variantClasses: Record<ButtonVariant, string> = {
    primary: 'bg-accent text-sheet hover:bg-accent-strong active:bg-accent-deep shadow-stamp-sm hover:shadow-stamp-lg',
    secondary: 'bg-sheet text-ink hover:bg-well active:bg-accent-soft shadow-stamp-sm hover:shadow-stamp-lg'
  };

  /** 36px / 44px minimum heights: both clear the 24px target-size floor. */
  private readonly sizeClasses: Record<ButtonSize, string> = {
    sm: 'min-h-9 px-3 py-1.5 text-[11px]',
    md: 'min-h-11 px-4 py-2 text-xs'
  };

  classes = computed(
    () =>
      'inline-flex cursor-pointer items-center justify-center gap-2 border-2 border-ink font-mono font-bold uppercase tracking-wider transition-[background-color,box-shadow] duration-150 select-none active:translate-x-[1px] active:translate-y-[1px] ' +
      this.variantClasses[this.variant()] +
      ' ' +
      this.sizeClasses[this.size()]
  );
}
