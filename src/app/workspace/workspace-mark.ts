import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { WorkspaceMarkKind } from './workspace-states.service';

/** The mark of a workspace: an orange dot = something waits for the owner, a ring = something runs. Its text stands beside it. */
@Component({
  selector: 'app-workspace-mark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '',
  styleUrl: './workspace-mark.css',
  host: { 'aria-hidden': 'true', '[attr.data-mark]': 'kind()' },
})
export class WorkspaceMark {
  readonly kind = input.required<WorkspaceMarkKind>();
}
