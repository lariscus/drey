// @vitest-environment jsdom
import type { DreyPluginApi, MenuContribution } from '../../../shared/plugin-api/renderer';
import plugin from './index';

interface Registered {
  readonly commands: { id: string; keybinding?: string }[];
  readonly menus: MenuContribution[];
}

function fakeApi(): { api: DreyPluginApi; registered: Registered } {
  const registered: Registered = { commands: [], menus: [] };
  const api = {
    appConfig: { get: () => Promise.resolve({ templates: { dir: 'templates', promptsDir: 'templates/prompts' } }) },
    vault: { listFiles: () => Promise.resolve([]), listVaults: () => Promise.resolve([]), onChanged: () => () => undefined },
    backend: { on: () => () => undefined },
    commands: { register: (command: { id: string; keybinding?: string }) => registered.commands.push(command) },
    editor: { registerExtension: () => () => undefined },
    ui: { registerMenuContributions: (items: readonly MenuContribution[]) => registered.menus.push(...items) },
    i18n: { t: (key: string) => (key === 'templates.menu.insert' ? 'Template…' : key) },
  };
  return { api: api as unknown as DreyPluginApi, registered };
}

describe('templates plugin activation', () => {
  it('puts Template… in the editor ⋯ menu, running the one insert command Mod+T runs (req-629)', () => {
    const { api, registered } = fakeApi();
    void plugin.activate(api);

    const insert = registered.commands.find((command) => command.id === 'template.insert');
    expect(insert?.keybinding).toBe('Mod+T');
    const rows = registered.menus.filter((row) => row.menu === 'editor-more');
    expect(rows).toEqual([{ menu: 'editor-more', label: 'Template…', commandId: 'template.insert' }]);
    // No closure of its own: the row reaches the picker only through the command.
    expect(rows[0]!.run).toBeUndefined();
  });
});
