import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { WorkspaceView } from '../../../shared/ipc-api';
import { DEFAULT_WORKSPACE_COLOR, workspaceInitial } from './workspace-initials';
import { WorkspaceService } from './workspace.service';

/** A workspace's sign: its letter in its colour, or its emoji. `filled` is the open one: the tile takes the colour. */
@Component({
  selector: 'app-workspace-tile',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="sign" [class.ws-icon]="workspace().icon !== ''" [class.ws-initial]="workspace().icon === ''">{{ sign() }}</span>`,
  styleUrl: './workspace-tile.css',
  host: {
    'aria-hidden': 'true',
    '[class.sm]': 'small()',
    '[class.filled]': 'filled()',
    '[class.emoji]': "workspace().icon !== ''",
    '[style.--workspace-color]': 'color()',
  },
})
export class WorkspaceTile {
  private readonly ws = inject(WorkspaceService);
  readonly workspace = input.required<WorkspaceView>();
  readonly filled = input(false);
  readonly small = input(false);

  protected readonly color = computed(() => this.workspace().color || DEFAULT_WORKSPACE_COLOR);
  protected readonly sign = computed(() => {
    const view = this.workspace();
    return view.icon !== '' ? view.icon : (this.ws.letters().get(view.id) ?? workspaceInitial(view.name));
  });
}
