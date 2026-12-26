import { Injectable, inject } from '@angular/core';
import type { PresetViewSpec, RailItemHandle, ViewHandle, ViewSpec } from '../../../shared/plugin-api/renderer';
import { isIconName, type IconName } from '../icons/icon';
import { DEFAULT_VIEW_ID } from '../panes';
import { RailService } from '../rail';
import { LogService } from '../services/log.service';
import { LayoutResolver, PluginViewRegistry, ViewService, type FileOpener, type PluginViewEntry, type TabOpener } from '../views';

/** The glyph of a plugin view whose icon the host's set does not have (req-741). */
const VIEW_GLYPH: IconName = 'kanban';

/** The handle of a refused registration: it does nothing. */
const REFUSED: ViewHandle = { setBadge: () => undefined, dispose: () => undefined };

/** What opens a view's own tabs: the kind's restore for a plugin document, the editor for a vault file. */
export interface ViewOpeners {
  readonly opener: TabOpener;
  readonly files: FileOpener;
}

/**
 * `ui.registerView` (SDK 1.124, req-745): a plugin's own view. One on the frame or in the whole space: the host
 * gives it three things, together:
 *
 * - **a tab in the title bar** -- it joins `ViewService`'s list after the
 *   presets, with the plugin's glyph; never renamable, never closable;
 * - **a switcher in the rail's lower group** -- a rail item that opens the
 *   view (`RailItemTarget` `view`), so the rail draws it pressed while the
 *   view is open, exactly when the title bar presses the tab; the owner may
 *   hide it as any rail item;
 * - **a strip of exactly its panels** -- the resolver confines the view's
 *   docks to the panels its description names, so the title bar's toggles
 *   follow the declaration: a region it leaves out has no panels, and its
 *   toggle is disabled.
 *
 * A view with a `preset` gets the tab alone; its panels are the owner's to move, and `ViewService` keeps it.
 *
 * A taken id -- Notes, any plugin's view or a user view -- is refused
 * with a log line, and the handle does nothing. Disposing removes the tab and
 * the switcher together; if the view was open the owner lands in Notes.
 */
@Injectable({ providedIn: 'root' })
export class PluginViewHost {
  private readonly views = inject(ViewService);
  private readonly registry = inject(PluginViewRegistry);
  private readonly rail = inject(RailService);
  private readonly layouts = inject(LayoutResolver);
  private readonly log = inject(LogService);

  register(pluginId: string, spec: ViewSpec, openers: ViewOpeners): ViewHandle {
    const id = typeof spec.id === 'string' ? spec.id.trim() : '';
    const label = typeof spec.label === 'string' ? spec.label.trim() : '';
    if (id === '' || label === '' || this.views.views().some((v) => v.id === id)) {
      this.log.record('warn', `view "${String(spec.id)}" of plugin "${pluginId}" refused: empty or taken id`);
      return REFUSED;
    }
    if ('preset' in spec) {
      return this.registerPreset(pluginId, { id, label, preset: spec.preset }, openers.opener);
    }
    if (spec.icon !== undefined && !isIconName(spec.icon)) {
      this.log.record('warn', `view "${id}" of plugin "${pluginId}": no icon "${spec.icon}" in the app's set, another one is shown`); // i18n-ignore: a log line
    }
    const icon = spec.icon !== undefined && isIconName(spec.icon) ? spec.icon : VIEW_GLYPH;
    const remove = this.registry.add({ id, pluginId, label, icon, ...(spec.order !== undefined ? { order: spec.order } : {}), place: placeOf(spec, openers) });
    // A plugin view the owner left open at his last start is active before its plugin registers it:
    // its docks were read from storage with every panel, so they are confined now.
    this.layouts.confine(id, this.views.sourceOf(id));
    const switcher = this.rail.register(pluginId, {
      id: `view:${id}`,
      icon,
      label,
      ...(spec.order !== undefined ? { order: spec.order } : {}),
      opens: { kind: 'view', viewId: id },
    });
    return this.handle(pluginId, id, remove, switcher);
  }

  private registerPreset(pluginId: string, spec: PresetViewSpec, opener: TabOpener): ViewHandle {
    const remove = this.views.registerPreset(pluginId, { id: spec.id, label: spec.label, layout: spec.preset }, opener);
    let disposed = false;
    return {
      setBadge: (on) => {
        if (!disposed) {
          this.views.setBadge(pluginId, spec.id, on);
        }
      },
      dispose: () => {
        if (!disposed) {
          disposed = true;
          remove();
        }
      },
    };
  }

  private handle(pluginId: string, id: string, remove: () => void, switcher: RailItemHandle): ViewHandle {
    let disposed = false;
    return {
      setBadge: (on) => {
        if (disposed) {
          return;
        }
        this.views.setBadge(pluginId, id, on);
        switcher.setBadge(on);
      },
      dispose: () => {
        if (disposed) {
          return;
        }
        disposed = true;
        if (this.views.activeId() === id) {
          this.views.switchTo(DEFAULT_VIEW_ID);
        }
        this.views.setBadge(pluginId, id, false);
        switcher.dispose();
        remove();
        this.layouts.release(id);
      },
    };
  }
}

function placeOf(spec: Exclude<ViewSpec, PresetViewSpec>, openers: ViewOpeners): PluginViewEntry['place'] {
  if ('mount' in spec && typeof spec.mount === 'function') {
    const mount = spec.mount.bind(spec);
    return { kind: 'space', mount };
  }
  return { kind: 'frame', layout: 'layout' in spec ? spec.layout : undefined, opener: openers.opener, files: openers.files };
}
