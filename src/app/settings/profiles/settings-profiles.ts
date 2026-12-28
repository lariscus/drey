// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { I18nPipe, I18nService } from '../../i18n';
import { Icon } from '../../icons/icon';
import { SettingsCard } from '../settings-card/settings-card';
import { PROFILES_SECTION, PiaProfiles } from './profile-settings.service';

/** Settings, Assistant, *Profiles*: the list. */
@Component({
  selector: 'app-settings-profiles',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, Icon, SettingsCard],
  templateUrl: './settings-profiles.html',
  styleUrl: './settings-profiles.css',
})
export class SettingsProfiles {
  protected readonly profiles = inject(PiaProfiles);
  private readonly i18n = inject(I18nService);
  protected readonly section = PROFILES_SECTION;

  protected readonly rows = computed(() =>
    this.profiles.rows().map(({ id, profile, isDefault }) => {
      const model = this.profiles.modelName(profile.model);
      const effort = this.i18n.t(`settings.profiles.effort.${profile.effort}`);
      return { id, name: profile.name, isDefault, line: model === '' ? effort : `${model} · ${effort}`, missing: this.profiles.missing(profile.model) };
    }),
  );

  constructor() {
    void this.profiles.load();
  }
}
