/** The name the owner gave the assistant, in force in main: what chat notes, comments and prompts say. */
import type { AppConfig } from '../shared/app-config';
import { i18n } from '../shared/i18n';
import { rememberCompanionNames } from '../shared/review';

interface NameSource {
  get(): AppConfig;
  onChange(listener: (config: AppConfig) => void): unknown;
}

export function followAssistantName(appConfig: NameSource): void {
  const take = ({ assistant }: AppConfig): void => {
    rememberCompanionNames([assistant.name, ...assistant.formerNames].filter((name) => name !== ''));
    i18n.setDefaultNames({ pia: assistant.name });
  };
  take(appConfig.get());
  appConfig.onChange(take);
}
