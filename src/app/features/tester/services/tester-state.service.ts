import { Injectable, computed, inject, signal } from '@angular/core';
import { RegexEngineService } from '../../../core/services/regex-engine.service';

@Injectable({
  providedIn: 'root'
})
export class TesterStateService {
  private engine = inject(RegexEngineService);

  // Pattern initialization matching emails by default
  pattern = signal<string>('\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}\\b');
  flags = signal<string>('g');
  testString = signal<string>('Get in touch with support@example.com or reach our tech team at engineering-list@domain.co.uk! Feedback to feedback@agency.org is welcome.');

  // Single evaluation pass through the guarded engine (compile + ReDoS check + bounded matching)
  private evaluation = computed(() =>
    this.engine.evaluate(this.pattern(), this.flags(), this.testString())
  );

  // Compiles regular expression cleanly, outputting errors gracefully.
  // The full evaluation is exposed so views can tell a capped match list from a
  // complete one (`truncated`), rather than implying they hold every match.
  regexResult = computed(() => this.evaluation());

  // Gathers active matches
  matches = computed(() => this.evaluation().matches);

  // Generates flat content segments for visually highlighted layout
  segments = computed(() => this.evaluation().segments);
}
