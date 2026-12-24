import { Injectable, Injector, afterNextRender, inject, signal } from '@angular/core';
import { WorkspaceService } from '../../workspace';

/**
 * The sections of Settings → Workspace that live on a workspace's own page
 * (req-602); every other section is on the list page. A plugin card's
 * section is a workspace's too: anything not listed in `LIST_SECTIONS` is.
 */
const LIST_SECTIONS: ReadonlySet<string> = new Set(['general', 'external', 'links', 'history', 'workspaces']);

/**
 * Which page Settings → Workspace shows (req-602, board
 * `workspace-settings-2.html`): the list (`null`) or one workspace's page.
 * Root-provided, so the Settings screen can open the right page before it
 * scrolls to a section or a search hit.
 */
@Injectable({ providedIn: 'root' })
export class WorkspaceSettingsNav {
  private readonly ws = inject(WorkspaceService);

  /** The workspace whose page is open; null = the list. */
  readonly openId = signal<string | null>(null);

  private readonly injector = inject(Injector);

  /** A click on a workspace in the list: its page, from the top. */
  open(id: string, from?: EventTarget | null): void {
    this.openId.set(id);
    this.toTop(from);
  }

  /** The page's back arrow (or leaving the category): the list, from the top. */
  back(from?: EventTarget | null): void {
    this.openId.set(null);
    this.toTop(from);
  }

  /** The Settings page that holds `from` starts at its top once the other page is drawn. */
  private toTop(from: EventTarget | null | undefined): void {
    const detail = from instanceof Element ? from.closest('.detail') : null;
    if (detail !== null) {
      afterNextRender(() => detail.scrollTo({ top: 0 }), { injector: this.injector });
    }
  }

  /**
   * The page a section is on: a workspace's section opens the active
   * workspace's page, a list section (or none, the category itself) the list.
   * Without workspaces every section is on the one page.
   */
  reveal(section: string | null): void {
    const active = this.ws.active();
    if (section === null || LIST_SECTIONS.has(section) || !this.ws.enabled() || active === null) {
      this.openId.set(null);
      return;
    }
    this.openId.set(active.id);
  }
}
