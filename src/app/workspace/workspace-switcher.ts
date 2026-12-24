import { ChangeDetectionStrategy, Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { Icon } from '../icons/icon';
import { I18nPipe } from '../i18n';
import { WorkspaceMenu, type WorkspaceMenuPlace } from './workspace-menu';
import { WorkspaceTile } from './workspace-tile';
import { WorkspaceService } from './workspace.service';

/**
 * The open project by its sign and name, the head of its part of *Files* (ADR-0149), without a notes folder in
 * the head of the panel (`in-head`: the name alone); a click lists every workspace
 * below it. Nothing while no workspace is open.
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
  protected readonly menu = signal<WorkspaceMenuPlace | null>(null);
  private readonly button = viewChild<ElementRef<HTMLButtonElement>>('button');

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
