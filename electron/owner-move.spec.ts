import { describe, expect, it } from 'vitest';
import type { VaultStatus } from '../shared/ipc-api';
import type { McpToolResult, VaultCallOptions } from '../shared/vault-tools';
import { moveForOwner, type OwnerMoveDeps } from './owner-move';

/** req-812: the owner's Confirm on Pia's *Rename note* card — the base's vault_move unasked, then the chats rebound. */
function harness(result: McpToolResult): { deps: OwnerMoveDeps; calls: { name: string; args: Record<string, unknown>; options?: VaultCallOptions }[]; files: Record<string, string> } {
  const calls: { name: string; args: Record<string, unknown>; options?: VaultCallOptions }[] = [];
  const files: Record<string, string> = {
    'v1|AI Chats/2026/12/a.md': '---\nkind: chat\nnote: "v1::concepts/chestnut.md"\n---\n',
    'v1|AI Chats/2026/12/b.md': '---\nkind: chat\nnote: "v1::concepts/other.md"\n---\n',
    'v2|chats/c.md': '---\nkind: chat\nnote: "v1::concepts/chestnut.md"\n---\n',
  };
  const deps: OwnerMoveDeps = {
    tools: {
      call: async (name, args, options) => {
        calls.push({ name, args, ...(options === undefined ? {} : { options }) });
        return result;
      },
    },
    attachments: () => ({ denyList: true }),
    vaults: () => [{ id: 'v1', chatsDir: 'AI Chats' } as VaultStatus, { id: 'v2' } as VaultStatus],
    listMarkdown: async (vaultId, under) => Object.keys(files).filter((key) => key.startsWith(`${vaultId}|${under}/`)).map((key) => key.split('|')[1]!),
    read: async (path, vaultId) => files[`${vaultId}|${path}`]!,
    writeAnnounced: async (path, content, vaultId) => {
      files[`${vaultId}|${path}`] = content;
    },
  };
  return { deps, calls, files };
}

describe('moveForOwner (req-812)', () => {
  it('runs vault_move in the one vault, written at once, the app folders kept out', async () => {
    const { deps, calls } = harness({ content: [{ type: 'text', text: 'Moved concepts/chestnut.md → concepts/moon-garden.md. Links updated in 2 notes.' }], movedTo: 'concepts/moon-garden.md' });
    const moved = await moveForOwner(deps, { vaultId: 'v1', from: 'concepts/chestnut.md', to: 'concepts/moon-garden.md' });
    expect(calls).toEqual([
      { name: 'vault_move', args: { from: 'concepts/chestnut.md', to: 'concepts/moon-garden.md', vault: 'v1' }, options: { scope: ['v1'], write: 'auto', protectAppFolders: true, origin: 'assistant', attachments: { denyList: true } } },
    ]);
    expect(moved).toEqual({ ok: true, path: 'concepts/moon-garden.md', text: expect.stringContaining('Links updated'), chats: 2 });
  });

  it('binds every chat on the old path to the new one, in each vault\'s chats folder', async () => {
    const { deps, files } = harness({ content: [{ type: 'text', text: 'Moved concepts/chestnut.md → concepts/moon-garden.md.' }], movedTo: 'concepts/moon-garden.md' });
    await moveForOwner(deps, { vaultId: 'v1', from: 'concepts/chestnut.md', to: 'concepts/moon-garden.md' });
    expect(files['v1|AI Chats/2026/12/a.md']).toContain('note: "v1::concepts/moon-garden.md"');
    expect(files['v2|chats/c.md']).toContain('note: "v1::concepts/moon-garden.md"');
    expect(files['v1|AI Chats/2026/12/b.md']).toContain('note: "v1::concepts/other.md"');
  });

  it('takes the new path as the move gives it, dots and spaces in the name included', async () => {
    const { deps, files } = harness({ content: [{ type: 'text', text: 'Moved concepts/chestnut.md → notes/1. Intro.md. Links updated in 2 notes.' }], movedTo: 'notes/1. Intro.md' });
    expect(await moveForOwner(deps, { vaultId: 'v1', from: 'concepts/chestnut.md', to: 'notes/1. intro.md' })).toMatchObject({ ok: true, path: 'notes/1. Intro.md', chats: 2 });
    expect(files['v2|chats/c.md']).toContain('note: "v1::notes/1. Intro.md"');
  });

  it('answers a refusal of the tool and touches no chat', async () => {
    const { deps, files } = harness({ content: [{ type: 'text', text: 'Error: chats/x.md belongs to the app (chat notes and drafts) and cannot be changed with this tool.' }], isError: true });
    const moved = await moveForOwner(deps, { vaultId: 'v1', from: 'concepts/chestnut.md', to: 'chats/x.md' });
    expect(moved).toEqual({ ok: false, error: expect.stringMatching(/^chats\/x\.md belongs to the app/) });
    expect(files['v1|AI Chats/2026/12/a.md']).toContain('chestnut.md');
  });
});
