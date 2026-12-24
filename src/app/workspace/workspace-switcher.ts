import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { Icon } from '../icons/icon';
import { I18nPipe, I18nService } from '../i18n';
import { WorkspaceMenu, type WorkspaceMenuPlace } from './workspace-menu';
import { WorkspaceTile } from './workspace-tile';
import { WorkspaceService } from './workspace.service';

/**
 * The open project by its sign and name, the head of its part of *Files* (ADR-0149), without a notes folder in
 * the head of the panel (`in-head`: the name alone), and behind the title of a panel that asks for it
 * (`beside-title`, SDK 1.226); a click lists every workspace below it. Without an open workspace, or without its
 * folder, it stays in its place, greyed, and says why.
 */
@Component({
  selector: 'app-workspace-switcher',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, I18nPipe, WorkspaceMenu, WorkspaceTile],
  templateUrl: './workspace-switcher.html',
  styleUrl: './workspace-switcher.css',
})
export class WorkspaceSwitcher {
  protected readonly ws = inject(WorkspaceService);
  private readonly i18n = inject(I18nService);
  protected readonly menu = signal<WorkspaceMenuPlace | null>(null);
  private readonly button = viewChild<ElementRef<HTMLButtonElement>>('button');

  /** Why it is greyed: no workspace is open, or the folder of the open one is not there; null while all is well. */
  protected readonly missing = computed(() => {
    const active = this.ws.active();
    if (active === null) {
      return this.i18n.t(this.ws.state().listUnread === true ? 'workspace.switcher.unread' : 'workspace.switcher.none_open');
    }
    return active.exists ? null : this.i18n.t('workspace.switcher.missing', { name: active.name, path: active.mainFolder });
  });
  protected readonly label = computed(() => this.missing() ?? this.i18n.t('workspace.switcher', { name: this.ws.active()?.name ?? '' }));
  /** The whole name, which a narrow head shortens, and where it lies. */
  protected readonly hint = computed(() => {
    const active = this.ws.active();
    return this.missing() ?? this.i18n.t('workspace.switcher.hint', { name: active?.name ?? '', path: active?.mainFolder ?? '' });
  });

  protected toggle(): void {
    const rect = this.button()?.nativeElement.getBoundingClientRect();
    this.menu.set(this.menu() !== null || rect === undefined ? null : { x: rect.left, y: rect.bottom + 4 });
  }

  protected closed(byKey: boolean): void {
    this.menu.set(null);
    if (byKey) {
      this.button()?.nativeElement.focus();
    }
  }
}
