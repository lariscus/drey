/**
 * What Pia can start in Drey itself: a workspace, a plugin, a version of the owner's own, and the installation of a
 * plugin of Drey's maker. It is an ability like a plugin's (ADR-0204), so each call waits on a card for his click whatever
 * the chat read, and its tools come with the guide.
 */
import { i18n } from '../../shared/i18n';
import type { WorkspaceView } from '../../shared/ipc/workspace';
import type { PluginAbility } from '../../shared/plugin-api';
import { DREY_ABILITY } from '../../shared/config/profiles';
import type { WorkspaceManager } from '../workspace';
import { installTool, offeredLines, type InstallToolPorts } from './install-tool';
import { pluginTool, type PluginToolPorts } from './plugin-tool';
import { startGuide } from './start-guide';
import { versionLine, versionTool, type VersionPorts } from './version-tool';
import { workspaceThing, workspaceTool, type WorkspaceToolPorts } from './workspace-tool';

export interface DreyAbilityPorts extends WorkspaceToolPorts, InstallToolPorts, Pick<PluginToolPorts, 'plugins'> {
  readonly workspaces: WorkspaceToolPorts['workspaces'] & Pick<WorkspaceManager, 'onChange'>;
  readonly updates: VersionPorts;
  /** Has that window open the workspace, its unsaved tabs settled first. */
  readonly openWorkspace: (id: string, windowId: number) => void;
}

export function dreyAbility(ports: DreyAbilityPorts): PluginAbility {
  const { workspaces, updates, openWorkspace } = ports;
  const views = (): readonly WorkspaceView[] => workspaces.state().workspaces;
  return {
    id: DREY_ABILITY,
    name: 'Drey',
    guide: startGuide,
    tools: [workspaceTool(ports), pluginTool(ports), versionTool(updates), installTool(ports)],
    state: async () => (await Promise.all([versionLine(updates), offeredLines(ports)])).filter((line) => line !== null).join('\n') || null,
    things: {
      read: async (id) => {
        const view = views().find((one) => workspaceThing(one.id) === id);
        return view === undefined ? null : { title: view.name, state: standOf(view) };
      },
      open: (id, windowId) => {
        const view = views().find((one) => workspaceThing(one.id) === id);
        if (view !== undefined && !view.active) {
          openWorkspace(view.id, windowId);
        }
      },
    },
    onChange: (tell) => {
      // A clone reports every percent, and whoever listens reads all its rows again.
      let last = '';
      workspaces.onChange(() => {
        const now = views().map((view) => `${view.id} ${standOf(view)}`).join('\n');
        if (now !== last) {
          last = now;
          tell();
        }
      });
      return () => undefined;
    },
  };
}

function standOf({ active, sources }: WorkspaceView): string {
  const clones = sources.flatMap(({ clone }) => (clone === undefined ? [] : [clone]));
  const failed = clones.find(({ state }) => state === 'failed');
  if (failed !== undefined) {
    return i18n.t('drey_ability.workspace.not_cloned', { reason: failed.error ?? '' });
  }
  return i18n.t(clones.length > 0 ? 'drey_ability.workspace.cloning' : active ? 'drey_ability.workspace.is_open' : 'drey_ability.workspace.open');
}
