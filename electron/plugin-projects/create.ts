/** Puts *New plugin…* together from the app: its places, its network, its git. */
import { app, net, session } from 'electron';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { FileLoader } from '../../shared/node/file-loader';
import { machineFolder } from '../../shared/node/machine-folder';
import { userEnvironment } from '../../shared/node/program-search';
import { webOf } from '../../shared/node/web-request';
import { WorkspaceGit } from '../workspace';
import { FetchedNote } from './downloads';
import { KitArchive } from './kit-archive';
import { NodeStore } from './node-store';
import { NODE_HOSTS, NODE_RELEASES } from './plugin-tools';
import { PluginProjects, type PluginProjectsDeps } from './plugin-projects';

/** The dev kit of this Drey: beside the app when it is installed, else where `npm run build:dev-kit` puts it. */
function kitFile(): string {
  const folder = app.isPackaged ? path.join(process.resourcesPath, 'dev-kit') : path.join(app.getAppPath(), 'dist-dev-kit');
  return process.env['DREY_DEV_KIT'] ?? path.join(folder, `drey-dev-kit-${app.getVersion()}-${process.platform}-${process.arch}.tgz`);
}

/** npm and Electron's installer know no system proxy and no certificates of the system by themselves; what the user set for them stays. */
async function networkOf(address: string): Promise<NodeJS.ProcessEnv> {
  const set = Object.keys(process.env).some((name) => /^https?_proxy$/i.test(name));
  const [, server] = /^PROXY ([^;\s]+)/.exec(set ? '' : await session.defaultSession.resolveProxy(address)) ?? [];
  return { NODE_USE_SYSTEM_CA: '1', ELECTRON_GET_USE_PROXY: '1', ...(server === undefined ? {} : { HTTPS_PROXY: `http://${server}`, HTTP_PROXY: `http://${server}` }) };
}

export interface CreateDeps extends Pick<PluginProjectsDeps, 'workspaces' | 'pluginNamed' | 'log'> {
  readonly gitProgram: () => Promise<string>;
}

export function createPluginProjects({ gitProgram, ...deps }: CreateDeps): PluginProjects {
  const tools = path.join(machineFolder(process.env), 'plugin-tools');
  const nodes = new NodeStore(tools, NODE_RELEASES[`${process.platform}-${process.arch}`] ?? null, new FileLoader(webOf(net), NODE_HOSTS));
  const own = nodes.fetched();
  if (own !== null) {
    offerNode(own.folder);
  }
  return new PluginProjects({
    ...deps,
    offerNode,
    tools,
    nodes,
    kit: new KitArchive(kitFile()),
    fetched: new FetchedNote(tools),
    git: new WorkspaceGit(gitProgram),
    hasGit: async () => {
      const program = await gitProgram();
      return new Promise((resolve) => execFile(program, ['--version'], { windowsHide: true }, (error) => resolve(error === null)));
    },
    env: async () => ({ ...(await networkOf('https://registry.npmjs.org/')), ...userEnvironment() }),
    packaged: app.isPackaged,
  });
}

/** Last on PATH, so a terminal in Drey finds `npm` where the computer has none, and the user's own first. */
function offerNode(folder: string): void {
  const now = process.env['PATH'] ?? '';
  if (!now.split(path.delimiter).includes(folder)) {
    process.env['PATH'] = `${now}${path.delimiter}${folder}`;
  }
}
