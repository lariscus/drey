import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, untracked } from '@angular/core';
import { Icon } from '../icons/icon';
import { I18nPipe, I18nService } from '../i18n';
import { ModalFocusDirective } from '../services/modal-focus.directive';
import { OverlayGuardDirective } from '../services/overlay-guard.directive';
import { NewPluginService } from './new-plugin.service';
import { WorkspaceService } from './workspace.service';

/** A pause in typing, before main looks at the disk for the name. */
const LOOK_AFTER_MS = 150;
const megabytes = (bytes: number): number => Math.round(bytes / 1_000_000);

/** *New plugin…*: one name; Drey makes the project, its workspace and what it is built with. */
@Component({
  selector: 'app-new-plugin-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModalFocusDirective, Icon, I18nPipe, OverlayGuardDirective],
  templateUrl: './new-plugin-dialog.html',
  // The same dialog as New workspace….
  styleUrl: './new-workspace-dialog.css',
})
export class NewPluginDialog {
  protected readonly plugin = inject(NewPluginService);
  private readonly ws = inject(WorkspaceService);
  private readonly i18n = inject(I18nService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** The one line below the fields: a problem, what is fetched, or how far it is. */
  protected readonly line = computed<{ readonly text: string; readonly bad: boolean } | null>(() => {
    const progress = this.plugin.progress();
    if (progress !== null) {
      return { text: this.progressText(progress.loaded, progress.total), bad: false };
    }
    const look = this.plugin.look();
    const problem = this.plugin.error() ?? look?.problem ?? null;
    if (problem !== null) {
      return { text: problem, bad: true };
    }
    return look === null || look.download === 0 ? null : { text: this.i18n.t('new_plugin.download', { size: `${megabytes(look.download)} MB` }), bad: false };
  });

  constructor() {
    effect((onCleanup) => {
      if (!this.plugin.open()) {
        return;
      }
      this.plugin.name();
      this.plugin.parent();
      const timer = setTimeout(() => void this.plugin.refresh(), LOOK_AFTER_MS);
      onCleanup(() => clearTimeout(timer));
    });
    effect(() => {
      if (this.plugin.open()) {
        untracked(() => setTimeout(() => this.host.nativeElement.querySelector<HTMLInputElement>('#np-name')?.focus()));
      }
    });
  }

  /** The parent folder; the plugin's own keeps following the name. */
  protected async changeFolder(): Promise<void> {
    const folder = await this.ws.pickFolder(this.i18n.t('workspace.location.choose_title'));
    if (folder !== null) {
      this.plugin.setParent(folder);
    }
  }

  protected onEnter(event: Event): void {
    event.preventDefault();
    void this.plugin.create();
  }

  protected onEscape(event: Event): void {
    event.stopPropagation();
    void this.plugin.cancel();
  }

  /** A click beside the dialog: it does not end what runs. */
  protected onBeside(): void {
    if (!this.plugin.making()) {
      void this.plugin.cancel();
    }
  }

  private progressText(loaded: number, total: number): string {
    if (this.plugin.stopping()) {
      return this.i18n.t('new_plugin.stopping');
    }
    return loaded >= total ? this.i18n.t('new_plugin.making') : this.i18n.t('new_plugin.downloading', { loaded: megabytes(loaded), size: `${megabytes(total)} MB` });
  }
}
