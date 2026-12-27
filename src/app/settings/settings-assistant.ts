// i18n: catalog
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { I18nPipe } from '../i18n';
import { SettingsDefaultPrompts } from './default-prompts/settings-default-prompts';
import { SettingsAssistantName } from './assistant-name/settings-assistant-name';
import { SettingsLlm } from './llm/settings-llm';
import { SettingsPane } from './settings-pane/settings-pane';
import { SettingsSkills } from './skills/settings-skills';
import { SettingsTools } from './tools/settings-tools';

/**
 * Settings → Assistant (req-491): the former LLM and Assistant tools pages on
 * one page -- its name, the model connection, then the tools, the web and the MCP
 * servers, the owner's skills (ADR-0181), then the default prompts (req-847). Each part keeps its own component; this one only frames them.
 */
@Component({
  selector: 'app-settings-assistant',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, SettingsAssistantName, SettingsDefaultPrompts, SettingsLlm, SettingsPane, SettingsSkills, SettingsTools],
  template: `
    <app-settings-pane
      [title]="'settings.assistant.title' | t"
      [description]="'settings.assistant.description' | t"
    >
      <app-settings-assistant-name />
      <app-settings-llm />
      <app-settings-tools />
      <app-settings-skills />
      <app-settings-default-prompts />
    </app-settings-pane>
  `,
})
export class SettingsAssistant {}
