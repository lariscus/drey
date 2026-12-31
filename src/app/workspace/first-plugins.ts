import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { I18nPipe, I18nService } from '../i18n';
import { OfferedPluginsService } from '../services/offered-plugins.service';
import { PluginCatalogService } from '../services/plugin-catalog.service';
import { offerLine } from '../settings/all-plugins/offer-line';
import { SettingsCard, SettingsRow } from '../settings/settings-card/settings-card';

/** The publisher's own plugins in the empty window of the first start (ADR-0233): what can be installed, and what waits for a restart. */
@Component({
  selector: 'app-first-plugins',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, SettingsCard, SettingsRow],
  host: { class: 'settings-ui' },
  templateUrl: './first-plugins.html',
  styleUrl: './first-plugins.css',
})
export class FirstPlugins {
  protected readonly offers = inject(OfferedPluginsService);
  protected readonly catalog = inject(PluginCatalogService);
  private readonly i18n = inject(I18nService);

  protected readonly rows = computed(() => {
    const view = this.offers.view();
    return view.plugins
      .filter((plugin) => plugin.act !== null || plugin.waits)
      .map((plugin) => ({ id: plugin.id, name: plugin.name, waits: plugin.waits, line: offerLine(plugin, view, (key, params) => this.i18n.t(key, params)) }));
  });
}
