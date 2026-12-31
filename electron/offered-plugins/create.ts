import * as path from 'node:path';
import { app } from 'electron';
import { hostVersions, type PluginHost, type PluginInstaller } from '../plugin-host';
import { KeptList } from './kept-list';
import { listSource } from './list-address';
import { ListRepository } from './list-repository';
import { OfferedPlugins, type OfferedPluginsDeps } from './offered-plugins';

export interface CreateDeps extends Pick<OfferedPluginsDeps, 'log'> {
  readonly host: Pick<PluginHost, 'listForRenderer'>;
  readonly installer: PluginInstaller;
  readonly gitProgram: () => Promise<string>;
}

export interface OfferedAtStart {
  readonly plugins: OfferedPlugins;
  /** Whether a look without a press is possible here; the user's switch comes on top. */
  readonly atStart: boolean;
}

export function createOfferedPlugins({ host, installer, gitProgram, log }: CreateDeps): OfferedAtStart {
  const { address, atStart } = listSource(app.isPackaged);
  const folder = path.join(app.getPath('userData'), 'plugin-list');
  const plugins = new OfferedPlugins({
    repository: address === null ? null : new ListRepository({ address, folder: path.join(folder, 'repository.git'), program: gitProgram }),
    kept: new KeptList(path.join(folder, 'list.json')),
    installer,
    userRoot: path.join(app.getPath('userData'), 'plugins'),
    versions: hostVersions(app.getVersion()),
    goesBefore: (id) => host.listForRenderer().some((plugin) => plugin.id === id && (plugin.builtin || plugin.development !== undefined)),
    log,
  });
  return { plugins, atStart };
}
