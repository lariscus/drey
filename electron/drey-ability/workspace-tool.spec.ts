import { describe, expect, it, vi } from 'vitest';
import type { NewWorkspaceRequest, WorkspaceFolderInfo } from '../../shared/ipc/workspace';
import type { AbilityCall } from '../../shared/plugin-api';
import { workspaceTool } from './workspace-tool';

// The folders below are those of Windows, wherever this runs.
vi.mock('node:path', async (load) => ({ default: (await load<typeof import('node:path')>()).win32 }));

const HOME = 'C:\\Drey';
const CALL = { signal: new AbortController().signal } as AbilityCall;
const PRIVATE = { ...CALL, private: true } as AbilityCall;
const URL = 'https://example.org/harbour.git';

/** The folders in `there` exist, and hold something; `held`: a workspace. */
function toolOver({ there = [] as string[], held = '', enabled = true } = {}) {
  const made: NewWorkspaceRequest[] = [];
  const lookedAt: string[] = [];
  const tool = workspaceTool({
    workspaces: {
      state: () => ({ enabled, workspaces: [], activeId: 'work', newWorkspacesIn: HOME }) as never,
      inspectFolder: (folder) => {
        lookedAt.push(folder);
        const exists = there.includes(folder);
        return { exists, empty: !exists, ...(folder === held ? { workspace: { name: 'Harbour' } } : {}) } as WorkspaceFolderInfo;
      },
      checkRemote: async (url) => (lookedAt.push(url), { ok: true }) as never,
      cancelCheck: () => undefined,
      create: async (request) => (made.push(request), { ok: true, id: 'training' }),
    },
    changed: async () => undefined,
  });
  return { tool, made, lookedAt };
}

describe('the card of a new workspace', () => {
  it('says the folder that is made, and his click makes what the dialog makes, the repository cloned into it', async () => {
    const { tool, made, lookedAt } = toolOver();
    const args = { name: 'Training', repository: URL, about: 'The spring training.' };
    expect(await tool.card!(args, CALL)).toEqual({ title: 'Create the workspace Training', text: 'New folder C:\\Drey\\Training', button: 'Create workspace' });
    expect([made, lookedAt.includes(URL)]).toEqual([[], false]);
    expect(await tool.run(args, CALL)).toMatchObject({ shows: ['workspace:training'] });
    expect(made).toEqual([{ name: 'Training', mainFolder: 'C:\\Drey\\Training', purpose: 'The spring training.', clones: [{ url: URL, folder: 'harbour' }], folders: [], readOnlyFolders: [] }]);
  });

  it('takes a folder he named as it is, and leaves another one of this computer where it lies', async () => {
    const { tool, made } = toolOver({ there: ['C:\\Notes', 'D:\\harbour'] });
    const args = { name: 'Training', folder: 'C:\\Notes', repository: 'D:\\harbour' };
    expect(await tool.card!(args, CALL)).toMatchObject({ text: 'Takes the folder C:\\Notes as it is' });
    await tool.run(args, CALL);
    expect(made).toEqual([{ name: 'Training', mainFolder: 'C:\\Notes', existingFolder: true, folders: ['D:\\harbour'], readOnlyFolders: [] }]);
  });

  it.each([
    ['a folder of another computer', { folder: '\\\\198.51.100.7\\share' }, CALL, /not the whole path/],
    ['one written with the other slashes', { folder: '//198.51.100.7/share' }, CALL, /not the whole path/],
    ['a repository on another computer', { repository: '\\\\198.51.100.7\\share' }, CALL, /neither the URL/],
    ['a folder without its drive or root', { folder: 'notes' }, CALL, /not the whole path/],
    ['an address from a chat that read something private', { repository: URL }, PRIVATE, /no address goes out/],
    ['words from a chat that read something private', { about: 'The diary says so.' }, PRIVATE, /read something private/],
  ])('refuses %s, and looks at nothing outside', async (_what, args, call, why) => {
    const { tool, lookedAt } = toolOver();
    expect(await tool.card!({ name: 'Training', ...args }, call)).toMatch(why);
    expect(lookedAt.filter((one) => !one.startsWith(HOME))).toEqual([]);
  });

  it('refuses a folder that holds a workspace, one in use he did not name, and the first workspace of all', async () => {
    const args = { name: 'Training' };
    expect(await toolOver({ there: ['C:\\Drey\\Training'] }).tool.card!(args, CALL)).toMatch(/is not empty/);
    expect(await toolOver({ there: ['C:\\Notes'], held: 'C:\\Notes' }).tool.card!({ ...args, folder: 'C:\\Notes' }, CALL)).toMatch(/holds the workspace "Harbour"/);
    expect(await toolOver({ enabled: false }).tool.card!(args, CALL)).toMatch(/File, New workspace/);
  });
});
