import { Injectable, computed, inject } from '@angular/core';
import type { MessageKey } from '../../../../shared/i18n';
import type { OfferedPlugin, PluginInService, PluginListing } from '../../../../shared/ipc-api';
import { pluginEnabled, type PluginDescriptorForRenderer } from '../../../../shared/plugin-api/renderer';
import { I18nService } from '../../i18n';
import { OfferedPluginsService } from '../../services/offered-plugins.service';
import { PluginCatalogService } from '../../services/plugin-catalog.service';
import { SettingsService } from '../../services/settings.service';
import type { SettingsSearchEntry } from '../settings-model';
import { offerLine, type OfferPress } from './offer-line';

/** The states the switch cannot show, and the catalog key of their mark. */
const PROBLEM_LABELS: Partial<Record<PluginDescriptorForRenderer['status'], MessageKey>> = {
  failed: 'settings.widgets.status.failed',
  incompatible: 'settings.widgets.status.incompatible',
};

/** The catalog key of the mark on a plugin of the development folder. */
const DEVELOPMENT_LABELS: Readonly<Record<'adds' | 'replaces', MessageKey>> = {
  adds: 'settings.widgets.development',
  replaces: 'settings.widgets.development_replaces',
};

/** Why the part of a switched-off plugin goes on in Drey Service. */
const GOES_ON: Readonly<Record<Exclude<PluginInService['state'], 'runs'>, MessageKey>> = {
  used: 'settings.widgets.runs.used',
  kept: 'settings.widgets.runs.kept',
  left: 'settings.widgets.runs.left',
};

export interface PluginRow {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly stillRuns: string;
  readonly keepsLine: boolean;
  readonly removable: boolean;
  readonly version: string;
  readonly developmentFolder?: string;
  readonly developmentLabel: MessageKey;
  readonly status: string;
  readonly error: string;
  readonly problem?: MessageKey;
  readonly offByDefault: boolean;
  readonly enabled: boolean;
  /** req-606: the switch says what the next start does; until then the row says so. */
  readonly pending: boolean;
  /** Only an installed plugin has a switch. */
  readonly installed: boolean;
  /** A plugin of the publisher's list: its button, and how far its package is. */
  readonly offer?: { readonly press: OfferPress | null; readonly bar: number | null; readonly failed: boolean };
}

const entryOf = ({ id, name, description }: Pick<PluginRow, 'id' | 'name' | 'description'>): SettingsSearchEntry => ({ key: id, label: name, description, keyUnsearched: true });

/** The rows of Settings → All plugins: those of the publisher's list, and all others. */
@Injectable({ providedIn: 'root' })
export class PluginRowsService {
  private readonly settings = inject(SettingsService);
  private readonly catalog = inject(PluginCatalogService);
  private readonly offers = inject(OfferedPluginsService);
  private readonly i18n = inject(I18nService);

  private readonly discovered = computed(() => {
    const inService = new Map(this.catalog.inService().map((one) => [one.pluginId, one]));
    return new Map(this.catalog.plugins().map((plugin) => [plugin.id, this.rowOf(plugin, inService.get(plugin.id))]));
  });

  readonly offered = computed(() => this.offers.view().plugins.map((plugin) => this.offeredRow(plugin, this.discovered().get(plugin.id))));

  readonly others = computed(() => {
    const listed = new Set(this.offered().map(({ id }) => id));
    return [...this.discovered().values()].filter(({ id }) => !listed.has(id));
  });

  /** The rows as the search of Settings finds them. */
  readonly searchEntries = computed<readonly SettingsSearchEntry[]>(() => [
    ...this.offers.view().plugins.map(({ id, name, description, installed }) => entryOf({ id, name, description: installed === null ? this.i18n.t('settings.offered.not_installed', { description }) : description })),
    ...this.others().map(entryOf),
  ]);

  private rowOf(plugin: PluginListing, part: PluginInService | undefined): PluginRow {
    const enabled = this.isOn(plugin.manifest);
    return {
      id: plugin.id,
      name: plugin.name,
      description: plugin.description ?? '',
      stillRuns: enabled ? '' : this.stillRuns(plugin, part),
      // The line of a plugin that is off is there before Drey knows what to say in it.
      keepsLine: !enabled && plugin.manifest.main !== undefined,
      // What is not installed cannot be removed: a shipped plugin, and one of the development folder.
      removable: !plugin.builtin && plugin.development === undefined,
      version: plugin.builtin ? '' : this.versionOf(plugin.version, plugin.manifest.build?.commit),
      ...(plugin.development === undefined ? {} : { developmentFolder: plugin.development.folder }),
      developmentLabel: DEVELOPMENT_LABELS[plugin.development?.replacesBuiltin === true ? 'replaces' : 'adds'],
      status: plugin.status,
      error: plugin.error ?? '',
      ...(PROBLEM_LABELS[plugin.status] === undefined ? {} : { problem: PROBLEM_LABELS[plugin.status]! }),
      offByDefault: plugin.manifest.defaultEnabled === false,
      enabled,
      pending: this.catalog.needsRestart(plugin.id, enabled),
      installed: true,
    };
  }

  /** `known`: what Drey found of it at its start. After a change of the package the old state says nothing any more. */
  private offeredRow(plugin: OfferedPlugin, known: PluginRow | undefined): PluginRow {
    const view = this.offers.view();
    const { text, error, bar, version, press } = offerLine(plugin, view, (key, params) => this.i18n.t(key, params));
    const { id, installed, waits } = plugin;
    const says = error || view.run?.id === id;
    const offByDefault = installed?.offByDefault ?? false;
    const running = installed === null || waits ? undefined : known;
    return {
      id,
      name: plugin.name,
      description: text,
      stillRuns: says ? '' : (running?.stillRuns ?? ''),
      keepsLine: true,
      removable: installed !== null,
      version,
      developmentLabel: DEVELOPMENT_LABELS.adds,
      status: running?.status ?? '',
      error: says ? '' : (running?.error ?? ''),
      ...(running?.problem === undefined ? {} : { problem: running.problem }),
      offByDefault,
      enabled: this.isOn({ id, defaultEnabled: !offByDefault }),
      pending: waits || running?.pending === true,
      installed: installed !== null,
      offer: { press, bar, failed: error },
    };
  }

  private isOn(manifest: Parameters<typeof pluginEnabled>[0]): boolean {
    return pluginEnabled(manifest, { disabled: [...this.settings.pluginsDisabledDraft()], enabled: [...this.settings.pluginsEnabledDraft()] });
  }

  /** The version of a plugin that did not come with Drey, with the commit its package was built from when it says one. */
  private versionOf(version: string, commit: string | undefined): string {
    return commit === undefined ? version : this.i18n.t('settings.widgets.version_build', { version, commit });
  }

  /** What of a switched-off plugin still runs; empty when nothing does. */
  private stillRuns(plugin: PluginDescriptorForRenderer, part: PluginInService | undefined): string {
    if (part !== undefined && part.state !== 'runs') {
      return this.i18n.t(GOES_ON[part.state]);
    }
    if (plugin.status !== 'active' || plugin.manifest.main === undefined) {
      return '';
    }
    if (part === undefined) {
      return this.i18n.t('settings.widgets.runs.drey');
    }
    const work = part.words ?? (part.work > 0 ? this.i18n.t('service_quit.message', { count: part.work }) : '');
    return work === '' ? this.i18n.t('settings.widgets.runs.service') : this.i18n.t('settings.widgets.runs.service_work', { work });
  }
}
