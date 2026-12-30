import type { Place, PlacesApi } from '../../../shared/plugin-api/renderer';
import type { DockService, WidgetRegistryService } from '../dock';
import type { KeybindingService } from '../keybindings';
import type { SettingsCategoryRegistry } from '../settings/settings-registry.service';
import type { ViewService } from '../views';

export interface PlaceSources {
  readonly dock: Pick<DockService, 'openAndExpand'>;
  readonly panels: Pick<WidgetRegistryService, 'allWidgetIds' | 'titleOf'>;
  readonly views: Pick<ViewService, 'views' | 'switchTo'>;
  readonly settings: Pick<SettingsCategoryRegistry, 'categories' | 'partId'>;
  readonly commands: Pick<KeybindingService, 'run'>;
}

/** `api.ui.places` (ADR-0224): what of the window can be brought up by its name. Opening one is what a click on it does. */
export function placesOf({ dock, panels, views, settings, commands }: PlaceSources): PlacesApi {
  const list = (): readonly Place[] => [
    ...panels.allWidgetIds().map((id): Place => ({ kind: 'panel', id, title: panels.titleOf(id) })),
    ...views.views().map(({ id, label }): Place => ({ kind: 'view', id, title: label })),
    ...settings.categories().flatMap(({ id, label, sections }): Place[] => [
      { kind: 'settings', id, title: label },
      ...(sections ?? []).map((section): Place => ({ kind: 'settings', id: settings.partId(id, section.id), title: section.label, on: label })),
    ]),
  ];
  const show: Readonly<Record<Place['kind'], (id: string) => void>> = {
    panel: (id) => dock.openAndExpand(id),
    view: (id) => views.switchTo(id),
    settings: (id) => commands.run('settings.open', { category: id }),
  };
  return {
    list,
    open: ({ kind, id }) => {
      const isThere = list().some((place) => place.kind === kind && place.id === id);
      if (isThere) {
        show[kind](id);
      }
      return isThere;
    },
  };
}
