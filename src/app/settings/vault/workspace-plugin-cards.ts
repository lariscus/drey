import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, input } from '@angular/core';
import type { WorkspaceSettingsContext } from '../../../../shared/plugin-api/renderer';
import type { WorkspaceView } from '../../../../shared/ipc-api';
import { LogService } from '../../services/log.service';
import { VaultService } from '../../vault';
import { WorkspaceService } from '../../workspace';
import { SettingsCategoryRegistry } from '../settings-registry.service';

/**
 * The plugins' cards on Settings → Workspace (SDK 1.100, req-600): each
 * registered `WorkspaceSettingsCardContrib` mounted for the workspace whose
 * page is open, active or not (req-602).
 * A card mounts again when the main folder or `docs:` changes; a card that
 * throws is logged and left out, the page stays.
 */
@Component({
  selector: 'app-workspace-plugin-cards',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display: contents' },
  template: '',
})
export class WorkspacePluginCards {
  readonly workspace = input.required<WorkspaceView>();

  private readonly registry = inject(SettingsCategoryRegistry);
  private readonly ws = inject(WorkspaceService);
  private readonly vaults = inject(VaultService);
  private readonly log = inject(LogService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private cleanups: (() => void)[] = [];

  /** What a card depends on: a change here mounts the cards again. */
  private readonly context = computed<WorkspaceSettingsContext | null>(() => {
    const view = this.workspace();
    const main = view.sources.find((source) => source.kind === 'main');
    if (main === undefined) {
      return null;
    }
    const docsFolder = view.docs?.source === 'main' ? view.docs.folder : '';
    return {
      id: view.id,
      mainFolder: main.path,
      mainVaultId: main.vaultId,
      docsFolder,
      setDocsFolder: (folder: string) => this.ws.update(view.id, { docsFolder: folder }),
      reveal: (relativePath: string) => this.vaults.revealPath(relativePath, main.vaultId),
    };
  }, { equal: (a, b) => a?.id === b?.id && a?.mainFolder === b?.mainFolder && a?.mainVaultId === b?.mainVaultId && a?.docsFolder === b?.docsFolder });

  constructor() {
    effect(() => {
      const context = this.context();
      const cards = this.registry.workspaceCards();
      this.unmount();
      if (context === null) {
        return;
      }
      for (const card of cards) {
        const el = document.createElement('div');
        el.style.display = 'contents';
        this.host.nativeElement.appendChild(el);
        try {
          this.cleanups.push(card.mount(el, context));
        } catch (error) {
          this.log.record('error', `settings: the workspace card "${card.id}" failed to mount`, { error: String(error) });
          el.remove();
        }
      }
    });
    inject(DestroyRef).onDestroy(() => this.unmount());
  }

  private unmount(): void {
    for (const cleanup of this.cleanups) {
      try {
        cleanup();
      } catch {
        // A card's cleanup must not keep the others from going.
      }
    }
    this.cleanups = [];
    this.host.nativeElement.replaceChildren();
  }
}
