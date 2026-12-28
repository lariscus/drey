// i18n: catalog
import { ipcMain } from 'electron';
import { i18n } from '../../shared/i18n';
import { IPC_CHANNELS, type ProfileParts } from '../../shared/ipc-api';
import type { TurnProfiles } from '../conversation';
import type { LlmClient } from '../llm';
import type { ModelSources } from '../plugin-models';
import type { PluginHost } from '../plugin-host';

export interface ProfileHandlerDeps {
  readonly turnProfiles: Pick<TurnProfiles, 'within'>;
  readonly llm: Pick<LlmClient, 'capabilities'>;
  readonly modelSources: Pick<ModelSources, 'rows'>;
  readonly pluginHost: Pick<PluginHost, 'pluginsOfPia'>;
}

export function registerProfileHandlers({ turnProfiles, llm, modelSources, pluginHost }: ProfileHandlerDeps): void {
  ipcMain.handle(IPC_CHANNELS.profileParts, (): ProfileParts => ({ plugins: pluginHost.pluginsOfPia(), models: modelSources.rows(null) }));
  ipcMain.handle(IPC_CHANNELS.profileNoEffort, (_event, profile: string): Promise<string | null> =>
    turnProfiles
      .within({ profile }, async () => {
        const { effort, noEffort } = await llm.capabilities();
        return effort === undefined ? (noEffort ?? i18n.t('settings.profiles.no_effort')) : null;
      })
      .catch(() => null),
  );
}
