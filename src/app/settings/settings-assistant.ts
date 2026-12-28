// i18n: catalog
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { I18nPipe } from '../i18n';
import { SettingsDefaultPrompts } from './default-prompts/settings-default-prompts';
import { SettingsAssistantName } from './assistant-name/settings-assistant-name';
import { SettingsLlm } from './llm/settings-llm';
import { MemoryPage } from './memory/memory-page';
import { MemorySettings } from './memory/memory-settings.service';
import { SettingsMemory } from './memory/settings-memory';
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
 * Settings → Assistant (req-491): the former LLM and Assistant tools pages on
 * one page -- its name, the model connection, the profiles, then the tools, the web and the MCP
 * servers, the plugin folders (ADR-0204), the memory (ADR-0208), the owner's skills (ADR-0181), then the default prompts (req-847). Each part keeps its own component; this one only frames them.
 * A page of a plugin folder, of a profile or of the memory takes its place while he reads it.
 */
@Component({
  selector: 'app-settings-assistant',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, MemoryPage, PluginFolderPage, ProfilePage, SettingsAssistantName, SettingsDefaultPrompts, SettingsLlm, SettingsMemory, SettingsPane, SettingsPluginFolders, SettingsProfiles, SettingsSkills, SettingsTools],
  templateUrl: './settings-assistant.html',
})
export class SettingsAssistant {
  protected readonly folders = inject(PluginFolders);
  protected readonly profiles = inject(PiaProfiles);
  protected readonly memory = inject(MemorySettings);
}
