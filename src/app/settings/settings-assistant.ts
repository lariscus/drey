// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, effect, inject, untracked } from '@angular/core';
import { I18nPipe } from '../i18n';
import { SettingsDefaultPrompts } from './default-prompts/settings-default-prompts';
import { MemoryPage } from './memory/memory-page';
import { MemorySettings } from './memory/memory-settings.service';
import { SettingsMemory } from './memory/settings-memory';
import { SettingsPiaCard } from './pia/settings-pia-card';
import { SettingsPiaOff } from './pia/settings-pia-off';
import { piaOn } from '../../../shared/pia-switch';
import { SkillListService } from '../skill-list';
import { SettingsService } from '../services/settings.service';
import { PluginFolderPage } from './plugin-folders/plugin-folder-page';
import { PluginFolders } from './plugin-folders/plugin-folders.service';
import { SettingsPluginFolders } from './plugin-folders/settings-plugin-folders';
import { ProfilePage } from './profiles/profile-page';
import { PiaProfiles } from './profiles/profile-settings.service';
import { SettingsProfiles } from './profiles/settings-profiles';
import { SettingsPane } from './settings-pane/settings-pane';
import { SettingsSkills } from './skills/settings-skills';
import { SettingsTools } from './tools/settings-tools';

/**
 * Settings → Pia (req-491): one page -- her switch and name, the profiles, then the tools, the web and the MCP
 * servers, the plugin folders (ADR-0204), the memory (ADR-0208), the owner's skills (ADR-0181), then the default prompts (req-847). Each part keeps its own component; this one only frames them.
 * A page of a plugin folder, of a profile or of the memory takes its place while he reads it.
 */
@Component({
  selector: 'app-settings-assistant',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, MemoryPage, PluginFolderPage, ProfilePage, SettingsDefaultPrompts, SettingsMemory, SettingsPiaCard, SettingsPiaOff, SettingsPane, SettingsPluginFolders, SettingsProfiles, SettingsSkills, SettingsTools],
  templateUrl: './settings-assistant.html',
})
export class SettingsAssistant {
  protected readonly folders = inject(PluginFolders);
  protected readonly profiles = inject(PiaProfiles);
  protected readonly memory = inject(MemorySettings);
  private readonly settings = inject(SettingsService);
  /** The switch as he set it, a moment before it is saved. */
  protected readonly on = computed(() => piaOn(this.settings.draft()));
  /** Without Pia the skills are on the page while agents may have them (ADR-0235). */
  protected readonly skills = inject(SkillListService);

  constructor() {
    effect(() => {
      if (!this.on()) {
        untracked(() => void this.skills.load());
      }
    });
  }
}
