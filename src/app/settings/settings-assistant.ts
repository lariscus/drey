// i18n: catalog
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { I18nPipe } from '../i18n';
import { SettingsDefaultPrompts } from './default-prompts/settings-default-prompts';
import { SettingsAssistantName } from './assistant-name/settings-assistant-name';
import { SettingsLlm } from './llm/settings-llm';
import { PluginFolderPage } from './plugin-folders/plugin-folder-page';
import { PluginFolders } from './plugin-folders/plugin-folders.service';
import { SettingsPluginFolders } from './plugin-folders/settings-plugin-folders';
import { SettingsPane } from './settings-pane/settings-pane';
import { SettingsSkills } from './skills/settings-skills';
import { SettingsTools } from './tools/settings-tools';

/**
 * Settings → Assistant (req-491): the former LLM and Assistant tools pages on
 * one page -- its name, the model connection, then the tools, the web and the MCP
 * servers, the plugin folders (ADR-0204), the owner's skills (ADR-0181), then the default prompts (req-847). Each part keeps its own component; this one only frames them.
 * A page of a plugin folder takes its place while he reads it.
 */
@Component({
  selector: 'app-settings-assistant',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, PluginFolderPage, SettingsAssistantName, SettingsDefaultPrompts, SettingsLlm, SettingsPane, SettingsPluginFolders, SettingsSkills, SettingsTools],
  template: `
    @if (folders.page(); as page) {
      <app-plugin-folder-page [page]="page" />
    } @else {
      <app-settings-pane
        [title]="'settings.assistant.title' | t"
      >
        <app-settings-assistant-name />
        <app-settings-llm />
        <app-settings-tools />
        <app-settings-plugin-folders />
        <app-settings-skills />
        <app-settings-default-prompts />
      </app-settings-pane>
    }
  `,
})
export class SettingsAssistant {
  protected readonly folders = inject(PluginFolders);
}
