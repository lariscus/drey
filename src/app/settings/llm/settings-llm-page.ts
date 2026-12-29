// i18n: catalog
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { I18nPipe } from '../../i18n';
import { SettingsPane } from '../settings-pane/settings-pane';
import { SettingsLlm } from './settings-llm';

/** Settings, AI model: a page of its own, for text recognition and what a plugin asks a model use it without Pia too (ADR-0219). */
@Component({
  selector: 'app-settings-llm-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, SettingsLlm, SettingsPane],
  template: `<app-settings-pane [title]="'settings.llm.title' | t"><app-settings-llm /></app-settings-pane>`,
})
export class SettingsLlmPage {}
