import { describe, expect, it } from 'vitest';
import type { VaultFileEntry, VaultStatus } from '../ipc-api';
import { NO_LINKS } from '../no-links.fixture';
import { blindModel, lookedAt, lookedUrl, LookRoom, type LookSession, type PictureFault, type PictureMade, type Sight } from '../pictures';
import { vaultAccessOf } from './access';
import type { McpToolResult, ToolVault, VaultCallOptions, VaultToolDeps } from './types';
import { VaultTools } from './vault-tools';

const VAULT = { id: 'v', name: 'V', path: '/v', exists: true, active: true } as VaultStatus;
const PICTURE = { attachment: { kind: 'image', mediaType: 'image/jpeg', base64: 'QUJD' }, width: 40, height: 20, hash: 'a'.repeat(32) } as const;
const files = ['a.png', 'old/photo.JPG', 'private/b.png', 'x.zip', 'note.md', 'scan.pdf'].map((relativePath): VaultFileEntry => ({ name: relativePath.split('/').at(-1)!, relativePath, type: 'file' }));

interface World {
  readonly sight?: Sight;
  readonly made?: PictureMade;
  /** Why a PDF ends after its first page. */
  readonly stopped?: PictureFault;
  readonly links?: Readonly<Record<string, string | null>>;
}

function world({ sight = { kind: 'sees' }, made = { kind: 'made', picture: PICTURE }, stopped, links = {} }: World = {}) {
  const opened: string[] = [];
  const asked: string[] = [];
  const vault: ToolVault = {
    ...NO_LINKS,
    listVaults: () => [VAULT],
    getActiveVaultId: () => 'v',
    listFiles: async () => files,
    listMarkdownFiles: async () => ['note.md'],
    readFile: async () => ({ content: 'text', modifiedMs: 1 }),
    writeFile: async () => 1,
    deleteEntry: async () => ({ trashed: true }),
    realPath: async (path) => (path in links ? links[path]! : path),
    readBytes: async (path) => {
      if (path === 'gone.png') {
        throw Object.assign(new Error('gone'), { code: 'ENOENT' });
      }
      opened.push(path);
      return new Uint8Array([1]);
    },
  };
  const tools = new VaultTools({
    vault,
    pictures: { picture: async (source: () => Promise<Uint8Array | null>) => ((await source()) === null ? { kind: 'failed', fault: 'too-large' } : made),
      pages: async (source: () => Promise<Uint8Array | null>, { from, count }: { from: number; count: number }) => {
        await source();
        return { kind: 'made', count: 9, ...(stopped === undefined ? {} : { stopped }), pictures: Array.from({ length: stopped !== undefined ? 1 : Math.max(0, Math.min(count, 10 - from)) }, (_, at) => ({ ...PICTURE, hash: String(from + at).repeat(32) })) };
      },
    },
    getSearchProvider: () => null,
    getTaskProvider: () => null,
    getConfig: () => ({ mcp: { yolo: false } }),
  } as unknown as VaultToolDeps);
  const look: LookSession = { model: 'a-model', sight: async () => (asked.push('sight'), sight), room: new LookRoom() };
  const run = (name: string, args: object, options: VaultCallOptions = {}): Promise<McpToolResult> => tools.call(name, args as Record<string, unknown>, { denyList: true, look, ...options });
  return { tools, look, opened, asked, run, see: (path: string, options?: VaultCallOptions) => run('vault_look', { path }, options) };
}

const said = (result: McpToolResult): string => result.content[0]!.text;

describe('vault_look', () => {
  it('shows a picture beside words that name it, and the window finds it by them', async () => {
    const { see, opened } = world();
    const result = await see('old/photo.JPG');
    expect([result.pictures, opened]).toEqual([[PICTURE.attachment], ['old/photo.JPG']]);
    expect(said(result)).toMatch(/^old\/photo\.JPG is shown to you .* at 40 x 20 pixels/);
    expect(lookedAt(said(result))).toEqual({ vaultId: 'v', path: 'old/photo.JPG', hashes: [PICTURE.hash] });
  });

  it('sends nothing to a model that sees none, or of which that could not be found out; the file is not even opened', async () => {
    const blind = world({ sight: { kind: 'blind' } });
    const refused = await blind.see('a.png');
    expect([blindModel(said(refused)), refused.pictures, refused.isError]).toEqual(['a-model', undefined, true]);
    const unknown = world({ sight: { kind: 'unknown', reason: 'HTTP 429' } });
    const failed = await unknown.see('a.png');
    expect([said(failed), failed.pictures]).toEqual([expect.stringContaining('could not be found out whether a-model can see pictures (HTTP 429)'), undefined]);
    expect([blind.opened, unknown.opened]).toEqual([[], []]);
  });

  it('keeps Private, Deny, Never read, secrets and links before the question whether the model sees', async () => {
    const access = vaultAccessOf([{ active: true, deny: ['never/'], pia: { default: 'open', folders: { 'main/private': 'local', 'main/deny': 'none' } }, sources: [{ name: 'V', kind: 'main', vaultId: 'v', path: '/v' }] }], false);
    const { see, opened, asked } = world({ links: { 'out.png': null, 'to-private.png': 'private/b.png', 'to-key.png': '.ssh/id_rsa', 'to-zip.png': 'x.zip' } });
    for (const path of ['private/b.png', 'deny/c.png', 'never/d.png', '.ssh/e.png', 'out.png', 'to-private.png', 'to-key.png', 'to-zip.png', 'x.zip']) {
      const result = await see(path, { access });
      expect([said(result), result.pictures], path).toEqual([expect.stringMatching(/^Error:/), undefined]);
    }
    expect([opened, asked]).toEqual([[], []]);
    expect((await see('a.png', { access })).pictures).toHaveLength(1);
  });

  it('says whose folder a picture came from: private ones bind the chat, those of others mark it', async () => {
    const access = vaultAccessOf([{ active: true, deny: [], foreign: ['main/old'], pia: { default: 'open', folders: { 'main/private': 'local' } }, sources: [{ name: 'V', kind: 'main', vaultId: 'v', path: '/v' }] }], true);
    const { see } = world();
    const from = async (path: string): Promise<unknown> => (({ private: bound, foreign }) => [bound, foreign])(await see(path, { access }));
    expect(await from('private/b.png')).toEqual([true, undefined]);
    expect(await from('old/photo.JPG')).toEqual([undefined, ['V/old']]);
    expect(await from('a.png')).toEqual([undefined, undefined]);
  });

  it('shows pages of a PDF, four at most, and names those it did not', async () => {
    const { run, look } = world();
    const see = (args: object): Promise<McpToolResult> => run('vault_look', { path: 'scan.pdf', ...args });
    const four = await see({ page_count: 9 });
    look.room.nextRound();
    expect(four.pictures).toHaveLength(4);
    expect(said(four)).toMatch(/^scan\.pdf, pages 1 to 4 of 9: .* does not show pages 5 to 9: name/);
    const looked = lookedAt(said(four))!;
    expect(looked).toMatchObject({ path: 'scan.pdf', pages: { from: 1, to: 4, count: 9 } });
    expect(lookedUrl(looked, 2)).toBe(`drey-asset://v/looked/${'3'.repeat(32)}/scan.pdf?page=3`);
    expect(said(await see({ start_page: 5 }))).toMatch(/^scan\.pdf, page 5 of 9: .* does not show pages 1 to 4 and pages 6 to 9/);
    expect(said(await see({ start_page: 10 }))).toBe('Error: scan.pdf has only 9 pages, so start_page 10 is past its end.');
  });

  it('says which page of a PDF could not be drawn', async () => {
    const answer = await world({ stopped: 'incomplete' }).run('vault_look', { path: 'scan.pdf', page_count: 4 });
    expect(said(answer)).toContain('Page 2 could not be shown: a font, a table of characters or a picture on it could not be drawn.');
    expect([answer.pictures?.length, said(answer).includes('does not show pages 2 to 9')]).toEqual([1, true]);
  });

  it('shows four pictures in a round and sixteen in an answer; what was not shown does not count', async () => {
    const { run, look } = world({ made: { kind: 'failed', fault: 'too-hard' } });
    const pages = async (count: number): Promise<number | string> => {
      const answer = await run('vault_look', { path: 'scan.pdf', page_count: count });
      return answer.pictures?.length ?? said(answer);
    };
    await run('vault_look', { path: 'a.png' });
    expect([await pages(3), await pages(4), await pages(1)]).toEqual([3, 1, expect.stringMatching(/^Error: .* this round already shows you 4 pictures/)]);
    for (const shown of [4, 4, 4]) {
      look.room.nextRound();
      expect(await pages(4)).toBe(shown);
    }
    look.room.nextRound();
    expect(await pages(1)).toMatch(/^Error: .* 16 pictures, the most one answer may/);
  });

  it('says what is no picture, what is gone and what gives none', async () => {
    const { see } = world();
    expect(said(await see('note.md'))).toBe('Error: note.md is no picture (png, jpg, webp, gif) and no PDF. Read it with vault_read.');
    expect(said(await see('gone.png'))).toContain('there is no file "gone.png"');
    expect(said(await world({ made: { kind: 'failed', fault: 'no-picture' } }).see('a.png'))).toBe('Error: a.png could not be shown: it is damaged, protected with a password, or no picture.');
  });

  it('is there, with the pictures in the lists, only in a call that takes pictures', async () => {
    const { tools, look, run } = world();
    const names = (options: VaultCallOptions): string[] => tools.list(options).map(({ name }) => name);
    expect(names({ look })).toContain('vault_look');
    expect(names({})).not.toContain('vault_look');
    expect(said(await run('vault_list', {}))).toMatch(/a\.png[^]*photo\.JPG/);
    expect(said(await run('vault_list', {}, { look: undefined }))).not.toContain('a.png');
    expect(said(await run('vault_look', { path: 'a.png' }, { look: undefined }))).toMatch(/^Error:/);
    expect(said(await run('vault_read', { path: 'a.png' }))).toContain('Look at it with vault_look.');
  });
});
