import {
  ApplicationRef,
  EnvironmentInjector,
  Injectable,
  createComponent,
  effect,
  inject,
  untracked,
} from '@angular/core';
import { DocKindRegistry } from '../plugin-host';
import { LogService } from '../services/log.service';
import { EditorService } from '../services/editor.service';
import { DockService } from './dock.service';
import { PanelTab } from './panel-tab';
import { PANEL_DOC_KIND, panelIdOfKey, panelTabKey } from '../../../shared/panel-tab-key';
import type { WidgetId } from './widget-registry';
import { WidgetRegistryService } from './widget-registry.service';

/**
 * A panel opened as a tab (req-853): a base doc kind
 * on the `DocKindRegistry` seam the Settings tab uses. The tab `panel://<id>` stands on the band as a column;
 * its body is `PanelTab` -- the panel's header and its body, which moves out of the dock rather than mounting
 * twice (`PanelBodyKeeper`). The panel is open in one place at a time: `DockService` draws a panel that stands
 * as a tab closed in its dock. The session restores the tab, and so the panel's place, as any registered kind.
 * Only a panel whose registration says so (`tabView`) can go.
 */
@Injectable({ providedIn: 'root' })
export class PanelTabService {
  private readonly editor = inject(EditorService);
  private readonly dock = inject(DockService);
  private readonly registry = inject(WidgetRegistryService);
  private readonly log = inject(LogService);
  private readonly appRef = inject(ApplicationRef);
  private readonly environment = inject(EnvironmentInjector);

  constructor() {
    inject(DocKindRegistry).register(Object.assign(
      {
        kind: PANEL_DOC_KIND,
        serialize: () => null,
        restore: (path: string) => this.restoreTab(path),
        mount: (el: HTMLElement, path: string) => this.mount(el, path),
        statusText: (path: string) => this.statusOf(path),
      },
      // Base-only: the tab carries its panel's own glyph (`DocKindRegistry.glyphFor`).
      { glyph: (path: string) => this.glyphOf(path) },
    ));
    // The tab's name follows the panel (SDK 1.151 `tabTitle`, re-read on the status tick).
    effect(() => {
      this.registry.statusVersion();
      for (const doc of this.editor.openDocs()) {
        const id = doc.kind === PANEL_DOC_KIND ? panelIdOfKey(doc.key) : null;
        if (id === null) {
          continue;
        }
        const name = this.nameOf(id);
        if (doc.name !== name) {
          untracked(() => this.editor.renameDoc(doc.key, name));
        }
      }
    });
  }

  /** Whether panel `id` declares the tab view (SDK 1.151 `tabView`). */
  canOpenAsTab(id: WidgetId): boolean {
    return this.registry.descriptor(id)?.tabView === true;
  }

  /**
   * *Open as a tab*: the panel closes in its dock -- the dock folds away when that was its last open panel,
   * the rule of every close -- and stands on the band as a column, beside the document he came from.
   */
  openAsTab(id: WidgetId): void {
    if (!this.canOpenAsTab(id)) {
      return;
    }
    if (this.dock.onBand(id)) {
      this.dock.toggle(id);
      return;
    }
    if (this.dock.shown(id)) {
      this.dock.toggle(id);
    }
    // Beside the document he works in, which stays in view with its frame (board D2).
    this.editor.addPluginDoc(PANEL_DOC_KIND, panelTabKey(id), this.nameOf(id), { split: 'right' });
  }

  /** *Back to the dock*: the tab closes and the panel opens in its dock again. */
  async backToDock(id: WidgetId): Promise<void> {
    await this.editor.closeTab(panelTabKey(id), { silent: true });
    this.dock.openAndExpand(id);
  }

  /** The tab header's *Close*: the tab closes; the panel waits behind its strip icon. */
  async close(id: WidgetId): Promise<void> {
    await this.editor.closeTab(panelTabKey(id), { silent: true });
  }

  private nameOf(id: WidgetId): string {
    let name: string | null = null;
    try {
      name = this.registry.descriptor(id)?.tabTitle?.() ?? null;
    } catch (error) {
      this.log.record('error', `panel "${id}" tabTitle failed: ${String(error)}`);
    }
    return name !== null && name.trim() !== '' ? name : this.registry.titleOf(id);
  }

  private restoreTab(path: string): void {
    const id = panelIdOfKey(path);
    if (id !== null) {
      this.editor.addPluginDoc(PANEL_DOC_KIND, panelTabKey(id), this.nameOf(id));
    }
  }

  /** The status bar beside a panel's tab: its status value, else the tab's name (board D2, D3). */
  private statusOf(path: string): string | null {
    const id = panelIdOfKey(path);
    if (id === null) {
      return null;
    }
    const status = this.registry.descriptor(id)?.status?.({ collapsed: false }) ?? null;
    return status ?? this.nameOf(id);
  }

  private glyphOf(path: string): string | null {
    const id = panelIdOfKey(path);
    return id === null ? null : (this.registry.descriptor(id)?.icon ?? null);
  }

  private mount(el: HTMLElement, path: string): () => void {
    const id = panelIdOfKey(path);
    if (id === null) {
      return () => undefined;
    }
    const host = document.createElement('app-panel-tab');
    el.append(host);
    const ref = createComponent(PanelTab, { environmentInjector: this.environment, hostElement: host });
    ref.setInput('panelId', id);
    ref.setInput('actions', { back: () => void this.backToDock(id), close: () => void this.close(id) });
    this.appRef.attachView(ref.hostView);
    ref.changeDetectorRef.detectChanges();
    return () => {
      this.appRef.detachView(ref.hostView);
      ref.destroy();
      host.remove();
    };
  }
}
