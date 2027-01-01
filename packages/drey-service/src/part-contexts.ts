import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import type { ServicePart, ServicePartContext, ServicePartNotes, ServicePartSettings } from '../../../shared/plugin-api/service-part';
import { folderAccessOf, vaultAccessOf } from '../../../shared/vault-tools';
import { ruledWorkspacesOrFail, WORKSPACES_KEY } from '../../../packages/workspace/src/registered';
import { currentLists } from '../../../packages/workspace/src/registered-lists';
import { HomePartSettings } from './home-part-settings';
import { PartSettings, type SharedSettings } from './part-settings';
import type { RuntimeUsers } from './runtime/runtime-users';
import { SkillsForAgents } from './skills-for-agents';

/** The folder below the service home that holds one folder per part. */
export const PARTS_FOLDER = 'parts';

export interface PartContextsDeps extends Pick<ServicePartContext, 'token' | 'vault' | 'build' | 'log' | 'mayWork' | 'changed' | 'restart'> {
  readonly home: string;
  readonly settings: SharedSettings;
  /** Writes the owner's preferences for the service and applies them. */
  readonly setPreferences: (patch: Readonly<Record<string, unknown>>) => Promise<void>;
  readonly runtimeUsers: Pick<RuntimeUsers, 'keep'>;
}

/** Notes by Drey's one read point, over the workspaces Drey sent, each checked against its file at every call (but for `device`). */
export function partNotes(settings: Pick<ServicePartSettings, 'get'>, readFile: (file: string) => Promise<string> = (file) => fsp.readFile(file, 'utf8')): ServicePartNotes {
  const sent = (): Promise<unknown> => settings.get<unknown>(WORKSPACES_KEY);
  return {
    access: async (mayReadPrivate) => vaultAccessOf(await currentLists(await sent(), readFile), mayReadPrivate),
    folders: async (reader) => folderAccessOf(await currentLists(await sent(), readFile), reader),
    device: async () => vaultAccessOf(ruledWorkspacesOrFail(await sent()), true),
  };
}

/** What each part is given: the shared things as they are, and its own folder and its own section of the settings. */
export class PartContexts {
  constructor(private readonly deps: PartContextsDeps) {}

  async of(part: ServicePart): Promise<ServicePartContext> {
    const { home, settings, setPreferences, log, runtimeUsers, ...shared } = this.deps;
    const dataFolder = part.ownsHome === true ? home : path.join(home, PARTS_FOLDER, part.id);
    await fsp.mkdir(dataFolder, { recursive: true });
    return {
      ...shared,
      // The name is a file's name in the log folder, and the shell's own lines are the shell's.
      log: (component, message, level) => log(part.componentNames.includes(component) ? component : part.id, message, level),
      dataFolder,
      settings: part.ownsHome === true ? new HomePartSettings(settings, part, setPreferences) : new PartSettings(settings, part),
      shippedFiles: part.shipped?.folder ?? null,
      notes: partNotes(settings),
      skills: new SkillsForAgents(() => settings.get<unknown>(WORKSPACES_KEY)),
      keepFiles: async (pid, files) => {
        try {
          return await runtimeUsers.keep(pid, files);
        } catch (error) {
          log('service', `the files of process ${pid} of the part "${part.id}" could not be noted as in use: ${String(error)}`, 'warn');
          return false;
        }
      },
    };
  }
}
