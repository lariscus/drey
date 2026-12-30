/* eslint-disable @typescript-eslint/no-restricted-imports, drey/module-barrel -- one table over the tools of the host and of the Assistant */
import { describe, expect, it, vi } from 'vitest';
import { OWN_TOOL_GATES, ownToolRefusal, ownTools } from '../../plugins/assistant/main/own-tools';
import { VAULT_TOOL_NAMES, VaultTools, type VaultCallOptions, type VaultToolDeps } from '../../shared/vault-tools';
import { TASKS_LIST_TOOL_NAME } from '../../shared/tasks-list-tool';
import { DREY_TOOL_NAMES } from './drey-tool-names';

vi.mock('electron', () => ({ app: { isPackaged: false, getPath: () => '' } }));

/**
 * What each tool of Pia rests on. `notes`: the right to notes, of the attached note asked first with *Read only*.
 * `comments`: beside the text, which stays as it is, so every profile may. `card`, `memory` and `plugin`: `ToolGate`. The
 * tools of other plugins, of tool servers and of plugin folders have no names here: `callTools` holds them to `web`, to
 * their plugin and to `notes` by what they are.
 */
const RIGHTS: Readonly<Record<string, 'reads' | 'notes' | 'comments' | 'web' | 'card' | 'memory' | 'plugin'>> = {
  vault_list: 'reads',
  vault_search: 'reads',
  vault_read: 'reads',
  vault_look: 'reads',
  vault_drawing: 'reads',
  vault_edit: 'notes',
  vault_write: 'notes',
  vault_move: 'notes',
  vault_delete: 'notes',
  vault_propose: 'notes',
  vault_insert_picture: 'notes',
  vault_drawing_change: 'notes',
  vault_drawing_create: 'notes',
  errand_write: 'notes',
  vault_comments: 'reads',
  vault_comment_add: 'comments',
  vault_comment_reply: 'comments',
  vault_comment_resolve: 'comments',
  repo_list: 'reads',
  repo_grep: 'reads',
  repo_read: 'reads',
  git_log: 'reads',
  guide_read: 'reads',
  web_search: 'web',
  web_fetch: 'web',
  web_picture: 'web',
  web_needs_you: 'web',
  web_page_open: 'web',
  web_page_use: 'web',
  web_tabs_list: 'web',
  web_tab_read: 'web',
  web_tab_use: 'web',
  tasks_list: 'reads',
  template_list: 'reads',
  template_read: 'reads',
  template_write: 'notes',
  template_delete: 'notes',
  skill_draft: 'notes',
  file_report: 'notes',
  owner_skill_read: 'reads',
  memory_search: 'reads',
  remember: 'memory',
  forget: 'memory',
  crew_request: 'plugin',
  build: 'plugin',
  propose_view: 'card',
  question: 'card',
  open: 'reads',
  needs_web: 'reads',
};
const resting = (on: string): string[] => Object.keys(RIGHTS).filter((name) => RIGHTS[name] === on);

describe('the right each tool of Pia rests on', () => {
  it('stands in the table for every tool there is', () => {
    expect(Object.keys(RIGHTS).sort()).toEqual([...new Set([...DREY_TOOL_NAMES, ...Object.keys(OWN_TOOL_GATES)])].sort());
    expect(Object.fromEntries(Object.keys(OWN_TOOL_GATES).map((name) => [name, RIGHTS[name]]))).toEqual(OWN_TOOL_GATES);
  });

  it('holds for the vault set: with Read only none that writes is there, and none that reads is missing', () => {
    const vault = { listVaults: () => [{ id: 'v1', name: 'Home', path: '/v', exists: true, active: true }], getActiveVaultId: () => 'v1', saveAsset: async () => '' };
    const tools = new VaultTools({ vault, getSearchProvider: () => null, getConfig: () => ({ mcp: { yolo: false } }), drawings: () => ({}), pictures: {} } as unknown as VaultToolDeps);
    const offered = (write: 'off' | 'auto') => tools.toolSpecs({ write, scope: ['v1'], steps: {}, suggest: {}, insert: {}, errandNames: [] } as unknown as VaultCallOptions);
    const [all, less] = [offered('auto'), offered('off').map(({ name }) => name)];
    expect(all.map(({ name }) => name).filter((name) => !less.includes(name)).sort()).toEqual(resting('notes').filter((name) => VAULT_TOOL_NAMES.has(name) && name !== 'errand_write').sort());
    for (const { name, again } of all) {
      expect([name, RIGHTS[name] === 'reads']).toEqual([name, again === true]);
    }
  });

  it('holds for the Assistant’s own: not offered without it, and not run once it is gone', () => {
    const specs = Object.keys(OWN_TOOL_GATES).map((name) => ({ name, description: '', parameters: { type: 'object' as const, properties: {} } }));
    const missing = (notes: 'off' | 'confirm', plugin: boolean) => specs.filter((spec) => !ownTools(specs, { notes, plugin }).includes(spec)).map(({ name }) => name);
    expect(missing('confirm', true)).toEqual([]);
    expect(missing('off', true).sort()).toEqual(['file_report', 'skill_draft', 'template_delete', 'template_write']);
    expect(missing('confirm', false).sort()).toEqual(['build', 'crew_request']);
    expect(ownToolRefusal('template_write', { notes: 'off', plugin: true })).toContain('may not do this');
    expect(ownToolRefusal('a_new_one', { notes: 'auto', plugin: true })).toContain('no tool');
    expect(ownToolRefusal(TASKS_LIST_TOOL_NAME, { notes: 'off', plugin: false })).toBeNull();
  });
});
