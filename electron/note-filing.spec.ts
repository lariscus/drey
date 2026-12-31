import { afterEach, describe, expect, it } from 'vitest';
import type { VaultStatus } from '../shared/ipc-api';
import type { VaultAccess } from '../shared/vault-tools';
import { world } from './change-steps/direct-write.fixture';
import { asSection, noteFiling } from './note-filing';

const REPORT = '# Local models\n\nUp to 14B fits.\n\n## Sources\n\n- one';
const READER = { mayReadPrivate: false };
const PLAIN = { ...READER, private: false, foreign: [] };
const VAULTS = [{ id: 'v', name: 'Notes', path: '/v', exists: true, active: true } as VaultStatus];
/** `journal` is private, `closed` denied. */
const RIGHT = (readsPrivate: boolean): VaultAccess => ({
  readsPrivate,
  vaults: { v: { source: 'main', pia: { default: 'open', folders: { 'main/closed': 'none', 'main/journal': readsPrivate ? 'local' : 'none' } } } },
}) as VaultAccess;

const open: (() => void)[] = [];
afterEach(() => open.splice(0).forEach((close) => close()));

function filing(files: Record<string, string>, access: (mayReadPrivate: boolean) => VaultAccess | undefined = () => undefined) {
  const drey = world(files);
  open.push(() => drey.close());
  return { drey, api: noteFiling({ tools: drey.tools, access, vaults: () => VAULTS }) };
}

describe('filing a text as a note', () => {
  it('a new note holds the text, unasked: the click on the card was the question', async () => {
    const { drey, api } = filing({ 'a.md': 'A\n' });
    expect(await api.create({ vaultId: 'v', path: 'Research/Models.md' }, REPORT, READER)).toEqual({ ok: true, path: 'Research/Models.md' });
    expect(drey.text('Research/Models.md')).toBe(`${REPORT}\n`);
    expect(drey.asks).toEqual([]);
  });

  it('a picture of the web stands in it as a link', async () => {
    const { drey, api } = filing({});
    await api.create({ vaultId: 'v', path: 'b.md' }, '# A\n\n![a](https://x.example/a.png)', READER);
    expect(drey.text('b.md')).toBe('# A\n\n[a](https://x.example/a.png)\n');
  });

  it('never replaces a note that is there, also one that came after the card was drawn', async () => {
    const { drey, api } = filing({ 'a.md': 'His words.\n' });
    expect(await api.create({ vaultId: 'v', path: 'a.md' }, REPORT, READER)).toMatchObject({ ok: false, error: expect.stringContaining('already exists') as string });
    expect(drey.text('a.md')).toBe('His words.\n');
  });

  it('adds it to the end of a note as a section, a step he can take back', async () => {
    const { drey, api } = filing({ 'a.md': '# Notes\n\nHis words.\n' });
    const done = await api.append({ vaultId: 'v', path: 'a.md' }, REPORT, PLAIN);
    expect(drey.text('a.md')).toBe('# Notes\n\nHis words.\n\n## Local models\n\nUp to 14B fits.\n\n### Sources\n\n- one\n');
    expect(done).toMatchObject({ ok: true, path: 'a.md', step: { step: expect.any(String) as string, before: '# Notes\n\nHis words.\n' } });
    expect(drey.asks).toEqual([]);
  });

  it('asks with the comparison before it changes a note after a private one was read, and a no leaves the note; after text from others Undo is enough', async () => {
    const { drey, api } = filing({ 'a.md': 'His words.\n' });
    drey.state.confirm = false;
    expect(await api.append({ vaultId: 'v', path: 'a.md' }, REPORT, { ...PLAIN, private: true })).toMatchObject({ ok: false, declined: true });
    expect(drey.asks).toEqual(['a.md']);
    expect(drey.text('a.md')).toBe('His words.\n');
    expect(await api.append({ vaultId: 'v', path: 'a.md' }, REPORT, { ...PLAIN, foreign: ['Web search'] })).toMatchObject({ ok: true, step: { before: 'His words.\n' } });
    expect(drey.asks).toEqual(['a.md']);
  });

  it('files nothing in a closed folder, a private one for a reader without the flag, or a folder of the app', async () => {
    const { drey, api } = filing({ 'a.md': 'A\n' }, RIGHT);
    for (const path of ['closed/x.md', 'journal/x.md', 'chats/x.md', '.drafts/x.md']) {
      expect(await api.check({ vaultId: 'v', path }, READER), path).toBe('closed');
      expect(await api.create({ vaultId: 'v', path }, REPORT, READER), path).toMatchObject({ ok: false });
      expect(drey.onDisk(path), path).toBeUndefined();
    }
  });

  it.each(['.drey/prompts/owner-writing.md', '.DREY/memory/x.md', 'templates/prompts/x.md', 'Templates/x.md', '.claude/skills/x/SKILL.md', 'a/.git/x.md', 'AGENTS.md', 'docs/claude.md', 'x/Skill.md'])('files nothing where a file acts later: %s', async (path) => {
    const { drey, api } = filing({ 'a.md': 'A\n' });
    expect(await api.check({ vaultId: 'v', path }, READER)).toBe('closed');
    expect(await api.create({ vaultId: 'v', path }, REPORT, READER)).toMatchObject({ ok: false });
    expect(drey.onDisk(path)).toBeUndefined();
  });

  it('takes no path the look at the place calls invalid', async () => {
    const { drey, api } = filing({ 'a.md': 'A\n' });
    expect(await api.create({ vaultId: 'v', path: 'x./a.md' }, REPORT, READER)).toMatchObject({ ok: false });
    expect(drey.onDisk('x./a.md')).toBeUndefined();
  });

  it('adds nothing to a note whose tab holds typing that is not saved', async () => {
    const { drey, api } = filing({ 'a.md': 'His.\n' });
    drey.tab('a.md', 'His.\ntyping');
    for (const path of ['a.md', 'A.md']) {
      drey.putOnDisk(path, 'His.\n');
      expect(await api.append({ vaultId: 'v', path }, REPORT, PLAIN), path).toMatchObject({ ok: false, unsaved: true });
    }
    expect([drey.text('a.md'), drey.onDisk('a.md')]).toEqual(['His.\ntyping', 'His.\n']);
  });

  it('says what stands at a place', async () => {
    const { api } = filing({ 'a.md': 'A\n' });
    const at = (path: string) => api.check({ vaultId: 'v', path }, READER);
    expect(await Promise.all(['a.md', 'b.md', 'new/b.md', 'b.txt', 'a?.md', 'x /b.md', '../b.md', '.md'].map(at))).toEqual(['taken', 'free', 'free', 'invalid', 'invalid', 'invalid', 'invalid', 'invalid']);
  });
});

describe('asSection', () => {
  it('moves the headings down under a title of its own and leaves code alone', () => {
    expect(asSection('# T\n\n```sh\n# a comment\n```\n\n## S')).toBe('## T\n\n```sh\n# a comment\n```\n\n### S');
    expect(asSection('## S\n\ntext\n')).toBe('## S\n\ntext');
  });
});
