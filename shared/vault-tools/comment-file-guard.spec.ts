import { describe, expect, it } from 'vitest';
import { NoteChangedError } from '../note-changed';
import { MrsfSidecar } from '../review';
import { ASSISTANT, harness, NOTE, sidecarOf, textOf } from './comments.fixture';
import type { VaultCallOptions } from './types';

const MCP: VaultCallOptions = { write: 'auto', author: 'MCP client' };
const SIDECAR = 'game.md.review.yaml';

const change = (id: string, author: string, extra: readonly string[] = ['    x_drey_proposed: Quiet']): string =>
  [`  - id: ${id}`, `    author: ${author}`, "    timestamp: '2026-11-20T11:00:00Z'", '    text: Why.', '    type: suggestion', '    resolved: false', '    line: 5', '    selected_text: Soft', ...extra, ''].join('\n');

describe('only the comment tools change a comment file', () => {
  const forged = 'mrsf_version: "1.0"\ndocument: game.md\ncomments: []\n';

  it.each([
    ['vault_write', { path: SIDECAR, mode: 'overwrite', content: forged }],
    ['vault_write', { path: 'other.md.review.yaml', mode: 'create', content: forged }],
    ['vault_write', { path: 'game.md.review.json', mode: 'create', content: '{}' }],
    ['vault_write', { path: 'flow.drawio.review.yaml', mode: 'create', content: forged }],
    ['vault_edit', { path: SIDECAR, edits: [{ old_text: 'author: Robert', new_text: 'author: Pia', replace_all: true }] }],
    ['vault_edit', { path: SIDECAR.toUpperCase(), edits: [{ old_text: 'a', new_text: 'b' }] }],
    ['vault_move', { from: SIDECAR, to: 'stolen.md.review.yaml' }],
    ['vault_move', { from: 'game.md', to: 'other.md.review.yaml' }],
    ['vault_delete', { path: SIDECAR }],
    ['vault_write', { path: 'plan.txt.review.yaml', mode: 'create', content: forged }],
    ['vault_write', { path: 'anything.review.yaml', mode: 'create', content: forged }],
    ['vault_write', { path: 'game.md.review-orphan.yaml', mode: 'create', content: forged }],
    ['vault_write', { path: 'game.md.review-orphan-2.yaml', mode: 'create', content: forged }],
    ['vault_write', { path: 'game.md.review.yaml.', mode: 'create', content: forged }],
    ['vault_move', { from: 'game.md', to: 'plan.txt.review.json' }],
  ] as const)('%s %o is refused and says which tools do it', async (tool, args) => {
    const { tools, files } = harness();
    const before = { ...files };
    const result = await tools.call(tool, args, MCP);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('vault_comment_');
    expect(files).toEqual(before);
  });

  it('a note moved to a name that carries no comments, edited there and moved back brings no forged decision', async () => {
    const { tools, files } = harness();
    files['plan.txt'] = NOTE;
    files['plan.txt.review.yaml'] = files[SIDECAR]!;
    const before = files['plan.txt.review.yaml'];
    const edits = [{ old_text: 'resolved: false', new_text: 'resolved: true' }];
    expect((await tools.call('vault_edit', { path: 'plan.txt.review.yaml', edits }, MCP)).isError).toBe(true);
    expect((await tools.call('vault_move', { from: 'plan.txt.review.yaml', to: 'plan.txt.review.txt' }, MCP)).isError).toBe(true);
    expect(files['plan.txt.review.yaml']).toBe(before);
  });

  it('a link that leads to a comment file is refused too', async () => {
    const { tools, files, vault } = harness();
    files['link.md'] = 'x';
    vault.realPath = async (p) => (p === 'link.md' ? SIDECAR : p);
    const result = await tools.call('vault_write', { path: 'link.md', mode: 'overwrite', content: 'x2' }, MCP);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('vault_comment_');
  });
});

describe('the comments of a note on the Never read list are as closed as the note', () => {
  const FORMS = ['geheim.md.review.yaml', 'geheim.md.review.json', 'geheim.md.review-orphan.yaml', 'geheim.md.review-orphan-2.yaml'];
  const closed: VaultCallOptions = { ...MCP, access: { vaults: {}, neverRead: { notes: [{ deny: ['geheim.md'] }] } } };

  it.each(FORMS)('%s is not read, not listed and not moved', async (file) => {
    const { tools, files } = harness();
    files[file] = 'selected_text: The secret passage';
    const read = await tools.call('vault_read', { path: file }, closed);
    expect([read.isError, textOf(read)]).toEqual([true, expect.stringContaining('Never read')]);
    expect(textOf(await tools.call('vault_list', {}, closed))).not.toContain('geheim');
    expect((await tools.call('vault_move', { from: file, to: 'offen.txt' }, closed)).isError).toBe(true);
    expect(files[file]).toBeDefined();
  });
});

describe('an open change of another author is not the model\'s to settle (ADR-0124)', () => {
  const settle = async (block: string) => {
    const h = harness();
    h.files[SIDECAR] += block;
    const before = h.files[SIDECAR];
    const result = await h.tools.call('vault_comment_resolve', { path: 'game.md', thread: 's1' }, ASSISTANT);
    return { result, before, h };
  };

  it.each([
    ['the owner', change('s1', 'Robert')],
    ['a reviewer', change('s1', 'UX review')],
    ['another tool', change('s1', 'Pia', [])],
  ])('a change of %s stays open, and the model is told to ask', async (_who, block) => {
    const { result, before, h } = await settle(block);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('only the owner');
    expect(h.files[SIDECAR]).toBe(before);
  });

  it('its own open change it may take back; a plain comment it may still resolve', async () => {
    const { result, h } = await settle(change('s1', 'Pia'));
    expect(result.isError).toBeUndefined();
    expect(sidecarOf(h.files).find('s1')?.resolved).toBe(true);
    expect((await h.tools.call('vault_comment_resolve', { path: 'game.md', thread: 'c1' }, ASSISTANT)).isError).toBeUndefined();
  });
});

describe('a write that asks nobody compares before it writes', () => {
  it('a file saved between the read and the write is not replaced, and the model is told', async () => {
    const { tools, files, vault } = harness();
    let mtime = 1;
    const read = vault.readFile.bind(vault);
    vault.readFile = async (p, v) => {
      const got = { ...(await read(p, v)), modifiedMs: mtime };
      files[p] = `${got.content}Typed meanwhile.\n`;
      mtime += 10;
      return got;
    };
    vault.writeFile = async (p, content, _v, opts) => {
      if (opts?.baseModifiedMs !== undefined && opts.baseModifiedMs !== mtime) {
        throw new NoteChangedError();
      }
      files[p] = content;
      return mtime;
    };
    for (const args of [{ path: 'game.md', mode: 'append', content: 'More.\n' }, { path: 'game.md', mode: 'overwrite', content: 'New.\n' }]) {
      const result = await tools.call('vault_write', args, MCP);
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('Read it again with vault_read');
      expect(files['game.md']).toContain('Typed meanwhile.');
    }
  });

  it('a new file is written as new: one that appeared meanwhile is not replaced', async () => {
    const { tools, vault } = harness();
    const asked: unknown[] = [];
    vault.writeFile = async (_p, _c, _v, opts) => (asked.push(opts), 2);
    await tools.call('vault_write', { path: 'new.md', mode: 'create', content: 'x' }, MCP);
    expect(asked).toEqual([expect.objectContaining({ mustBeNew: true })]);
  });
});

describe('what the owner approved must still fit when it is written', () => {
  it('a comment another writer added while he was asked stays, and the approved one is added beside it', async () => {
    const h = harness({ approve: async () => ((h.files[SIDECAR] += change('s9', 'UX review')), true) });
    const result = await h.tools.call('vault_comment_add', { path: 'game.md', quote: 'Soft forest', text: 'Which?' }, { ...ASSISTANT, bound: () => true });
    expect(result.isError).toBeUndefined();
    expect(sidecarOf(h.files).comments().map((c) => c.text)).toContain('Which?');
    expect(sidecarOf(h.files).find('s9')).toBeDefined();
  });

  it('a passage that went away while he was asked takes no comment', async () => {
    const h = harness({ approve: async () => ((h.files['game.md'] = NOTE.replace('Soft forest ambience.', 'Silence.')), true) });
    const before = h.files[SIDECAR];
    const result = await h.tools.call('vault_comment_add', { path: 'game.md', quote: 'Soft forest', text: 'Which?' }, { ...ASSISTANT, bound: () => true });
    expect(result.isError).toBe(true);
    expect(h.files[SIDECAR]).toBe(before);
  });

  it('a thread deleted while he was asked takes no reply', async () => {
    const h = harness({
      approve: async () => {
        const read = MrsfSidecar.parse(h.files[SIDECAR]!);
        if (read.ok) {
          read.sidecar.remove('c1');
          h.files[SIDECAR] = read.sidecar.toString();
        }
        return true;
      },
    });
    const result = await h.tools.call('vault_comment_reply', { path: 'game.md', thread: 'c1', text: 'Up.' }, { ...ASSISTANT, bound: () => true });
    expect(textOf(result)).toContain('no comment thread "c1"');
    expect(sidecarOf(h.files).find('c1')).toBeUndefined();
  });
});
