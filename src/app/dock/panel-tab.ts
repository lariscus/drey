import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Type,
  computed,
  effect,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { NgComponentOutlet } from '@angular/common';
import { I18nPipe } from '../i18n';
import { Icon, type IconName } from '../icons/icon';
import { PluginWidgetHost } from '../plugin-host';
import { WorkspaceSwitcher } from '../workspace';
import { DockService } from './dock.service';
import { mountHeaderPart } from './header-mount';
import type { WidgetId } from './widget-registry';
import { WidgetRegistryService } from './widget-registry.service';

/** The glyph of *Back to the dock*, by the dock the panel goes home to. */
const HOME_GLYPH: Readonly<Record<'left' | 'right' | 'bottom', IconName>> = {
  left: 'panel-left',
  right: 'panel-right',
  bottom: 'panel-bottom',
};

/**
 * A panel standing on the band as a tab (req-853; board D2, D3): a header -- the panel's glyph, its title (or
 * the title it draws, SDK 1.54), its status, its own controls, then *Back to the dock* and *Close* -- over the
 * panel's body. A plugin panel's body is the one `PanelBodyKeeper` keeps, so it moved here from the dock and
 * goes back the same way; a core panel's component is created here anew (no core panel declares the tab view
 * today). The tab carries no writing frame: that stays on the document (`PagerService.frameKey`).
 */
@Component({
  selector: 'app-panel-tab',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, Icon, NgComponentOutlet, WorkspaceSwitcher],
  templateUrl: './panel-tab.html',
  styleUrl: './panel-tab.css',
})
export class PanelTab {
  private readonly registry = inject(WidgetRegistryService);
  private readonly dock = inject(DockService);

  readonly panelId = input.required<WidgetId>();
  /** *Back to the dock* and *Close*, handed in by `PanelTabService` (which creates this component). */
  readonly actions = input.required<{ readonly back: () => void; readonly close: () => void }>();

  protected readonly descriptor = computed(() => this.registry.descriptor(this.panelId()));
  protected readonly title = computed(() => this.registry.titleOf(this.panelId()));
  protected readonly glyph = computed<IconName | null>(() => this.descriptor()?.icon ?? null);
  protected readonly flush = computed(() => this.descriptor()?.flush ?? false);
  protected readonly headerTitleMount = computed(() => this.descriptor()?.headerTitleMount);
  protected readonly switcher = computed(() => this.descriptor()?.workspaceSwitcher === true);
  protected readonly headerActionsMount = computed(() => this.descriptor()?.headerActionsMount);
  protected readonly homeGlyph = computed<IconName>(() => HOME_GLYPH[this.dock.sideOf(this.panelId()) ?? 'right']);
  protected readonly status = computed(() => {
    this.registry.statusVersion();
    return this.descriptor()?.status?.({ collapsed: false }) ?? null;
  });
  protected readonly body = computed<{ readonly component: Type<unknown>; readonly inputs?: Record<string, unknown> } | null>(() => {
    const id = this.panelId();
    if (this.registry.isPlugin(id)) {
      return { component: PluginWidgetHost, inputs: { widgetId: id } };
    }
    const component = this.descriptor()?.component;
    return component === undefined ? null : { component };
  });

  private readonly pluginTitle = viewChild<ElementRef<HTMLSpanElement>>('pluginTitle');
  private readonly pluginActions = viewChild<ElementRef<HTMLDivElement>>('pluginActions');

  constructor() {
    effect((onCleanup) => {
      const mount = this.headerTitleMount();
      const host = this.pluginTitle()?.nativeElement ?? null;
      if (mount !== undefined && host !== null) {
        onCleanup(mountHeaderPart(mount, host, (error) => console.error(`panel tab "${this.panelId()}" title mount failed:`, error)));
      }
    });
    effect((onCleanup) => {
      const mount = this.headerActionsMount();
      const host = this.pluginActions()?.nativeElement ?? null;
      if (mount !== undefined && host !== null) {
        onCleanup(mountHeaderPart(mount, host, (error) => console.error(`panel tab "${this.panelId()}" actions mount failed:`, error)));
      }
    });
  }

  protected backToDock(): void {
    this.actions().back();
  }

  protected close(): void {
    this.actions().close();
  }
}
