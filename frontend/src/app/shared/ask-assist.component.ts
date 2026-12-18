import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { AssistService } from '../core/assist.service';
import { IconComponent } from './icon.component';

/** A small button that opens the assistant with a question filled in. Not rendered when the assistant is off. */
@Component({
  selector: 'tp-ask-assist',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (assist.available()) {
      <button type="button" class="btn btn--plain btn--sm ask" [attr.aria-label]="aria() || label()" (click)="assist.ask(question())">
        <tp-icon name="sparkle" [size]="14" />{{ label() }}
      </button>
    }
  `,
  styles: [`.ask { gap: 6px; white-space: nowrap; }`],
})
export class AskAssistComponent {
  readonly assist = inject(AssistService);
  readonly question = input.required<string>();
  readonly label = input('Ask about this candidate');
  readonly aria = input('');
}
