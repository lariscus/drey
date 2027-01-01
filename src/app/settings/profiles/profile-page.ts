// i18n: catalog
import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { EFFORT_LEVELS, type EffortLevel } from '../../../../shared/llm';
import { PROVIDER_PRESETS, folderUse, isPluginPick, mayUse, pluginUse, type VaultWriteMode } from '../../../../shared/app-config';
import { pluginModelId, pluginModelOf } from '../../../../shared/config/plugin-model';
import { visibleLine } from '../../../../shared/visible-text';
import { I18nPipe, I18nService } from '../../i18n';
import { Icon } from '../../icons/icon';
import { SettingsService } from '../../services/settings.service';
import { PluginFolders } from '../plugin-folders/plugin-folders.service';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';
import { SettingsPane } from '../settings-pane/settings-pane';
import { PiaProfiles, type ProfileRow } from './profile-settings.service';

/** One profile of Pia: its name, its model, its effort, its instructions and its rights. */
@Component({
  selector: 'app-profile-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, Icon, SettingsCard, SettingsPane, SettingsRow],
  templateUrl: './profile-page.html',
  styleUrl: './profile-page.css',
})
export class ProfilePage {
  readonly row = input.required<ProfileRow>();
  protected readonly profiles = inject(PiaProfiles);
  protected readonly settings = inject(SettingsService);
  protected readonly folders = inject(PluginFolders);
  private readonly i18n = inject(I18nService);
  protected readonly efforts = EFFORT_LEVELS;
  /** Why the stored model takes no effort; null: it takes one. */
  protected readonly noEffort = signal<string | null>(null);

  protected readonly model = computed(() => {
    const { model } = this.row().profile;
    const llm = this.settings.draft()?.llm;
    const missing = this.profiles.missing(model);
    const own = model === null ? '' : isPluginPick(model) ? pluginModelId(model) : model.model;
    const listed = this.settings.models().map((id) => ({ id, name: id }));
    const plugins = this.profiles.parts().models.map(({ id, name, unavailable }) => ({ id, name, off: unavailable !== undefined }));
    const known = [...listed, ...plugins].some(({ id }) => id === own) && missing === '';
    return {
      own,
      missing,
      // One that is not there stands apart from the same name at the provider that is connected now.
      absent: own === '' || known ? null : this.profiles.modelName(model),
      general: this.profiles.modelName(null),
      listed,
      plugins,
      /** A provider without a list: the name is typed. */
      typed: llm !== undefined && !PROVIDER_PRESETS[llm.provider].capabilities.modelListing && plugins.length === 0,
    };
  });

  protected readonly uses = computed(() => {
    const { rights } = this.row().profile;
    const plugins = this.profiles.parts().plugins.map(({ id, name, description }) => ({ key: pluginUse(id), name, line: description }));
    const folders = this.folders.connected().map((view) => ({ key: folderUse(view.agreed.name), name: visibleLine(view.agreed.title), line: this.folders.countOf(view) }));
    return [...plugins, ...folders].map((use) => ({ ...use, allowed: mayUse(rights, use.key) }));
  });

  constructor() {
    void this.profiles.load();
    void this.folders.load();
    void this.settings.refreshModels();
    const askEffort = (id: string): void => void window.dreyApi?.profileNoEffort?.(id).then((why) => id === this.row().id && this.noEffort.set(why), () => undefined);
    effect(() => askEffort(this.row().id));
    const off = window.dreyApi?.onLlmCapabilitiesChanged?.(() => askEffort(this.row().id));
    inject(DestroyRef).onDestroy(() => off?.());
  }

  /** A name he emptied stays the one it was. */
  protected rename(field: HTMLInputElement): void {
    const name = field.value.trim();
    if (name === '') {
      field.value = this.row().profile.name;
      return;
    }
    this.profiles.change(this.row().id, (profile) => void (profile.name = name));
  }

  protected pickModel(id: string): void {
    const llm = this.settings.draft()?.llm;
    const plugin = pluginModelOf(id);
    const row = this.profiles.parts().models.find((one) => one.id === id);
    if (llm === undefined) {
      return;
    }
    this.profiles.change(this.row().id, (profile) => {
      if (plugin !== null) {
        profile.model = { ...plugin, name: row?.name ?? plugin.model };
      } else {
        profile.model = id.trim() === '' ? null : { provider: llm.provider, baseUrl: llm.baseUrl, model: id.trim() };
      }
    });
  }

  protected setEffort(effort: EffortLevel): void {
    this.profiles.change(this.row().id, (profile) => void (profile.effort = effort));
  }

  protected instruct(instructions: string): void {
    this.profiles.change(this.row().id, (profile) => void (profile.instructions = instructions));
  }

  protected setNotes(notes: VaultWriteMode): void {
    this.profiles.change(this.row().id, ({ rights }) => void (rights.notes = notes));
  }

  protected setWeb(web: boolean): void {
    this.profiles.change(this.row().id, ({ rights }) => void (rights.web = web));
  }

  protected allow(key: string, yes: boolean): void {
    this.profiles.change(this.row().id, ({ rights }) => void (rights.uses[key] = yes));
  }

  protected effortLabel(level: EffortLevel): string {
    return this.i18n.t(`settings.profiles.effort.${level}`);
  }
}
