// i18n: catalog
import { Injectable, Injector, afterNextRender, computed, inject, signal } from '@angular/core';
import { PROVIDER_PRESETS, atProvider, isPluginPick, newProfile, type PiaProfile, type ProfileModel } from '../../../../shared/app-config';
import type { ProfileParts } from '../../../../shared/ipc-api';
import { I18nService } from '../../i18n';
import { SettingsService } from '../../services/settings.service';
import { ToastService } from '../../states';

export const PROFILES_SECTION = 'profiles';

export interface ProfileRow {
  readonly id: string;
  readonly profile: PiaProfile;
  readonly isDefault: boolean;
}

/** The profiles of Pia (ADR-0204), and which one's page stands in place of the Assistant's. */
@Injectable({ providedIn: 'root' })
export class PiaProfiles {
  private readonly settings = inject(SettingsService);
  private readonly i18n = inject(I18nService);
  private readonly toasts = inject(ToastService);
  private readonly injector = inject(Injector);

  private readonly opened = signal<string | null>(null);
  readonly parts = signal<ProfileParts>({ plugins: [], models: [] });

  readonly rows = computed<readonly ProfileRow[]>(() => {
    const profiles = this.settings.draft()?.profiles;
    return profiles === undefined ? [] : Object.entries(profiles.all).map(([id, profile]) => ({ id, profile, isDefault: id === profiles.default }));
  });

  /** The open page; null where there is none, also once its profile was deleted in another window. */
  readonly page = computed<ProfileRow | null>(() => this.rows().find(({ id }) => id === this.opened()) ?? null);

  constructor() {
    window.dreyApi?.onLlmCapabilitiesChanged?.(() => void this.load());
  }

  async load(): Promise<void> {
    const parts = await window.dreyApi?.profileParts?.().catch(() => null);
    if (parts != null) {
      this.parts.set(parts);
    }
  }

  /** The model as he reads it; for none of its own, the one of *AI model*. */
  modelName(model: ProfileModel): string {
    const llm = this.settings.draft()?.llm;
    if (model !== null) {
      return isPluginPick(model) ? model.name : model.model;
    }
    return llm?.pluginModel?.name ?? llm?.model ?? '';
  }

  /** Why nothing can be answered with the model now; empty: it can. */
  missing(model: ProfileModel): string {
    const llm = this.settings.draft()?.llm;
    if (model === null || llm === undefined) {
      return '';
    }
    if (isPluginPick(model)) {
      const row = this.parts().models.find(({ id }) => id === `plugin:${model.source}/${model.model}`);
      return row === undefined ? this.i18n.t('conversation.model.plugin_gone', { name: model.name }) : (row.unavailable ?? '');
    }
    const label = PROVIDER_PRESETS[model.provider as keyof typeof PROVIDER_PRESETS]?.label ?? model.provider;
    return atProvider(model, llm) ? '' : this.i18n.t('settings.profiles.other_provider', { provider: label });
  }

  open(id: string, from: EventTarget | null): void {
    this.opened.set(id);
    this.scroll(from, null);
  }

  back(from: EventTarget | null): void {
    this.opened.set(null);
    this.scroll(from, `[data-settings-section="${PROFILES_SECTION}"]`);
  }

  /** Shows the list again. */
  close(): void {
    this.opened.set(null);
  }

  add(from: EventTarget | null): void {
    const id = crypto.randomUUID();
    this.settings.patchProfiles((profiles) => void (profiles.all[id] = newProfile(this.i18n.t('settings.profiles.new_name'))));
    this.open(id, from);
  }

  change(id: string, change: (profile: PiaProfile) => void): void {
    this.settings.patchProfiles(({ all }) => {
      const profile = all[id];
      if (profile !== undefined) {
        change(profile);
      }
    });
  }

  makeDefault(id: string): void {
    this.settings.patchProfiles((profiles) => void (profiles.default = id));
  }

  remove({ id, profile }: ProfileRow, from: EventTarget | null): void {
    this.settings.patchProfiles(({ all }) => void delete all[id]);
    this.back(from);
    const kept = structuredClone(profile);
    this.toasts.show({
      text: this.i18n.t('settings.profiles.deleted', { name: profile.name }),
      action: { label: this.i18n.t('settings.profiles.undo'), run: () => this.settings.patchProfiles(({ all }) => void (all[id] = kept)) },
    });
  }

  private scroll(from: EventTarget | null, to: string | null): void {
    const detail = from instanceof Element ? from.closest('.detail') : null;
    if (detail !== null) {
      afterNextRender(
        () => {
          const section = to === null ? null : detail.querySelector(to);
          detail.scrollTo({ top: section === null ? 0 : section.getBoundingClientRect().top - detail.getBoundingClientRect().top + detail.scrollTop });
        },
        { injector: this.injector },
      );
    }
  }
}
