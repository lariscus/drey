/** The name the owner gave the assistant, in force in main: what chat notes, comments and prompts say. */
import { assistantNameBeside, type AppConfig } from '../shared/app-config';
import { i18n } from '../shared/i18n';
import { rememberCompanionNames } from '../shared/review';

interface NameSource {
  get(): AppConfig;
  onChange(listener: (config: AppConfig) => void): unknown;
}

/** `owner`: the name on the owner's own comments, which is never the assistant's. */
export function followAssistantName(appConfig: NameSource, owner: string): void {
  const take = ({ assistant }: AppConfig): void => {
    rememberCompanionNames([assistant.name, ...assistant.formerNames], owner);
    i18n.setDefaultNames({ pia: assistantNameBeside(owner, assistant) });
  };
  take(appConfig.get());
  appConfig.onChange(take);
}
