/** `drey_plugin`: what *New plugin…* makes, from a chat and on the owner's click. */
import { i18n } from '../../shared/i18n';
import type { AbilityArgs, AbilityTool } from '../../shared/plugin-api';
import type { PluginProjects } from '../plugin-projects';
import { notFromPrivate } from './kept-words';
import { workspaceThing, type WorkspaceToolPorts } from './workspace-tool';

export interface PluginToolPorts {
  readonly workspaces: Pick<WorkspaceToolPorts['workspaces'], 'state'>;
  readonly plugins: Pick<PluginProjects, 'look' | 'create' | 'stop' | 'isMaking'>;
  readonly changed: () => Promise<void>;
}

const megabytes = (bytes: number): string => `${Math.round(bytes / 1_000_000)} MB`;
const wordsOf = (args: AbilityArgs): { readonly name: string; readonly purpose: string } => ({ name: String(args['name'] ?? '').trim(), purpose: String(args['purpose'] ?? '').trim() });

export function pluginTool({ workspaces, plugins, changed }: PluginToolPorts): AbilityTool {
  return {
    name: 'drey_plugin',
    title: i18n.t('drey_ability.plugin.title'),
    description: 'Makes the project of a new plugin for Drey in a workspace of its own. It loads and does nothing yet; it is built there.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'One to three words, as it will stand in Drey.' },
        purpose: { type: 'string', description: 'What it does, where in Drey it shows and how he notices that it works: all that was agreed, in his language. It becomes the About of the workspace.' },
      },
      required: ['name'],
    },
    does: 'changes',
    card: async (args, call) => {
      const { name, purpose } = wordsOf(args);
      if (name === '') {
        return i18n.t('new_plugin.no_name');
      }
      if (!workspaces.state().enabled) {
        return 'this Drey has single folders and no workspaces yet. He makes his first one himself, with File, New workspace….';
      }
      if (call.private === true && purpose !== '') {
        return notFromPrivate('purpose');
      }
      const { folder, problem, download } = await plugins.look(name, null);
      if (problem !== null) {
        return problem;
      }
      const lines = [i18n.t('drey_ability.workspace.made', { folder }), ...(download === 0 ? [] : [i18n.t('new_plugin.download', { size: megabytes(download) })])];
      return { title: i18n.t('drey_ability.plugin.card', { name }), text: lines.join('\n'), button: i18n.t('new_plugin.create') };
    },
    run: async (args, call) => {
      // A second call would answer with the end of the first one.
      if (plugins.isMaking) {
        throw new Error(i18n.t('drey_ability.plugin.busy'));
      }
      const { name, purpose } = wordsOf(args);
      call.signal.addEventListener('abort', () => void plugins.stop(), { once: true });
      const result = await plugins.create(name, null, () => undefined, purpose);
      if (result.status === 'failed') {
        throw new Error(result.message);
      }
      call.signal.throwIfAborted();
      if (result.status === 'stopped') {
        throw new Error(i18n.t('drey_ability.plugin.stopped'));
      }
      await changed();
      return { text: `The project of the plugin "${name}" is there, in a workspace of its own. It is built there.`, files: [], brief: i18n.t('drey_ability.plugin.done'), shows: [workspaceThing(result.workspaceId)] };
    },
  };
}
