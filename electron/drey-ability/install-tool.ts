/** `drey_install`: one of the publisher's own plugins (ADR-0233), installed on the owner's click as on *All plugins*. */
import { i18n } from '../../shared/i18n';
import type { OfferedPlugin } from '../../shared/ipc/offered-plugins';
import { packageMegabytes } from '../../shared/package-size';
import type { AbilityArgs, AbilityTool } from '../../shared/plugin-api';
import type { OfferedPlugins } from '../offered-plugins';
import { START_GUIDE } from './start-guide';

export interface InstallToolPorts {
  readonly offered: Pick<OfferedPlugins, 'view' | 'install' | 'cancel'>;
}

/** What a press would install now. A newer version of an installed one is not among them. */
const toInstall = (plugins: readonly OfferedPlugin[]): readonly OfferedPlugin[] => plugins.filter(({ act, blocked }) => act === 'install' && blocked === null);

const folded = (name: unknown): string => String(name ?? '').trim().toLowerCase();

const named = (plugins: readonly OfferedPlugin[], { plugin }: AbilityArgs): OfferedPlugin | undefined => toInstall(plugins).find(({ name }) => folded(name) === folded(plugin));

function notOffered(plugins: readonly OfferedPlugin[], { plugin }: AbilityArgs): string {
  const names = toInstall(plugins).map(({ name }) => name);
  return `"${String(plugin)}" is not among the plugins that can be installed now. ${names.length === 0 ? 'There is none.' : `Those are: ${names.join(', ')}.`}`;
}

export function installTool({ offered }: InstallToolPorts): AbilityTool {
  return {
    name: 'drey_install',
    title: i18n.t('drey_ability.install.title'),
    description: "Installs a plugin of Drey's maker that is not installed yet. It runs after Drey restarts.",
    parameters: { type: 'object', properties: { plugin: { type: 'string', description: 'Its name.' } }, required: ['plugin'] },
    does: 'changes',
    card: async (args, { from }) => {
      const { plugins, run } = await offered.view();
      if (from === 'click' && run !== null) {
        return i18n.t('drey_ability.install.busy'); // the card stays, for another press
      }
      const plugin = named(plugins, args);
      if (plugin === undefined) {
        return notOffered(plugins, args);
      }
      const { name, description, version, size } = plugin;
      return { title: i18n.t('drey_ability.install.card', { name }), text: i18n.t('drey_ability.install.text', { description, version, size: packageMegabytes(size) }), button: i18n.t('settings.offered.install') };
    },
    run: async (args, { signal }) => {
      const { plugins } = await offered.view();
      const plugin = named(plugins, args);
      if (plugin === undefined) {
        throw new Error(notOffered(plugins, args));
      }
      signal.throwIfAborted();
      signal.addEventListener('abort', () => offered.cancel(), { once: true });
      await offered.install(plugin.id);
      // It ends without an error whatever came of it.
      const { plugins: now, failed } = await offered.view();
      if (now.find(({ id }) => id === plugin.id)?.installed == null) {
        throw new Error(failed?.id === plugin.id ? failed.message : i18n.t('drey_ability.install.not_done'));
      }
      return { text: `The plugin "${plugin.name}" is installed. It runs after Drey restarts.`, files: [], brief: i18n.t('settings.offered.restart') };
    },
  };
}

/** A line for each plugin he does not have; null where there is none, so it costs nothing there. It says what Drey knows and asks nobody. */
export async function offeredLines({ offered }: InstallToolPorts): Promise<string | null> {
  const plugins = toInstall((await offered.view()).plugins);
  return plugins.length === 0 ? null : `these plugins are not installed. When he asks for what one of them does and you cannot do it, offer it (guide \`${START_GUIDE}\`):\n${plugins.map(({ name, description }) => `- ${name}: ${description}`).join('\n')}`;
}
