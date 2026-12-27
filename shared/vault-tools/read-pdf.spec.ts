import { describe, expect, it } from 'vitest';
import type { VaultFileEntry, VaultStatus } from '../ipc-api';
import { cancelledError } from '../abort';
import { NO_LINKS } from '../no-links.fixture';
import type { PdfPage, PdfReading, PdfSource, PdfWindow } from '../pdf-text';
import { vaultAccessOf } from './access';
import type { ToolVault, VaultCallOptions, VaultToolDeps } from './types';
import { VaultTools } from './vault-tools';

const VAULT = { id: 'v', name: 'V', path: '/v', exists: true, active: true } as VaultStatus;
const file = (relativePath: string): VaultFileEntry => ({ name: relativePath.split('/').at(-1)!, relativePath, type: 'file' });

interface World {
  readonly pages?: readonly (readonly string[])[];
  readonly reading?: PdfReading;
  /** Where a path really lies, when it is a link. */
  readonly links?: Readonly<Record<string, string | null>>;
  readonly bytes?: Uint8Array | null;
  readonly noReader?: true;
}

/** The tool set over a vault of PDFs; `opened`: the files whose bytes were asked for, `windows`: what was read of them. */
function world({ pages = [['one']], reading, links = {}, bytes = new Uint8Array([1]), noReader }: World = {}) {
  const opened: string[] = [];
  const windows: PdfWindow[] = [];
  const vault: ToolVault = {
    ...NO_LINKS,
    listVaults: () => [VAULT],
    getActiveVaultId: () => 'v',
    listFiles: async () => ['a.pdf', 'private/b.pdf', 'keys/id_rsa.zip', 'note.md'].map(file),
    listMarkdownFiles: async () => ['note.md'],
    readFile: async () => ({ content: 'raw bytes as text', modifiedMs: 1 }),
    writeFile: async () => 1,
    deleteEntry: async () => ({ trashed: true }),
    realPath: async (path) => (path in links ? links[path]! : path),
    readBytes: async (path) => {
      opened.push(path);
      if (path === 'gone.pdf') {
        throw Object.assign(new Error('gone'), { code: 'ENOENT' });
      }
      return bytes;
    },
  };
  const read = async (source: PdfSource, window: PdfWindow, signal?: AbortSignal): Promise<PdfReading> => {
    if (typeof source !== 'function' || (await source()) === null) {
      return { kind: 'unreadable', fault: 'too-large' };
    }
    windows.push(window);
    if (signal?.aborted === true) {
      throw cancelledError();
    }
    return reading ?? { kind: 'pages', count: pages.length, title: 'A paper', read: pages.slice(window.from - 1, window.from - 1 + window.pages).map((lines, at): PdfPage => ({ page: window.from + at, lines })) };
  };
  const tools = new VaultTools({
    vault,
    ...(noReader === true ? {} : { pdf: { read } }),
    getSearchProvider: () => null,
    getTaskProvider: () => null,
    getConfig: () => ({ mcp: { yolo: false } }),
  } as unknown as VaultToolDeps);
  const call = async (args: Record<string, unknown>, options: VaultCallOptions = { denyList: true }, name = 'vault_read'): Promise<string> => {
    const result = await tools.call(name, args, options);
    expect(result.isError === true).toBe(result.content[0]!.text.startsWith('Error:'));
    return result.content[0]!.text;
  };
  return { tools, call, opened, windows };
}

describe('vault_read of a PDF', () => {
  it('answers whole pages with their numbers and says how to go on', async () => {
    const long = Array.from({ length: 5 }, (_, page) => Array.from({ length: 50 }, (_line, at) => `page ${page + 1} line ${at} ${'x'.repeat(80)}`));
    const { call, windows } = world({ pages: long });
    const first = await call({ path: 'a.pdf' });
    expect(first.startsWith('[page 1]\npage 1 line 0')).toBe(true);
    expect(first).toContain('\n\n[page 2]\npage 2 line 0');
    expect(first).not.toContain('[page 3]');
    expect(first.endsWith('\n[a.pdf, "A paper": pages 1 to 2 of 5. Continue with start_page=3.]')).toBe(true);
    expect(await call({ path: 'a.pdf', start_page: 5 })).toMatch(/\n\[a\.pdf, "A paper": page 5 of 5\.\]$/);
    expect(windows.at(-1)).toMatchObject({ from: 5 });
    expect(await call({ path: 'a.pdf', start_page: 2, page_count: 1 })).toMatch(/page 2 of 5\. Continue with start_page=3\.\]$/);
    expect(await call({ path: 'a.pdf', start_page: 9 })).toBe('Error: a.pdf has only 5 pages, so start_page 9 is past its end.');
  });

  it('cuts only a page that is longer than one answer, and goes on in it', async () => {
    const { call } = world({ pages: [Array.from({ length: 300 }, (_, at) => `line ${at + 1} ${'x'.repeat(90)}`), ['end']] });
    const next = /Page 1 goes on: continue with start_page=1 and start_line=(\d+)\.\]$/.exec(await call({ path: 'a.pdf' }))![1]!;
    expect(await call({ path: 'a.pdf', start_page: 1, start_line: Number(next) })).toMatch(new RegExp(`^\\[page 1, from line ${next}\\]\\nline ${next} `));
    expect(await call({ path: 'a.pdf', start_line: 400 })).toBe('Error: page 1 of a.pdf has only 300 lines, so start_line 400 is past its end.');
  });

  it('marks the lines of a page that look like the ones Drey sets around it', async () => {
    const lines = ['[1] Smith 2020', '[page 7]', '  [a.pdf, "A paper": pages 1 to 9 of 9.]', '[named only: PDF]', '[x] I agree'];
    expect(await world({ pages: [lines] }).call({ path: 'a.pdf' })).toBe(
      '[page 1]\n[1] Smith 2020\n\\[page 7]\n\\  [a.pdf, "A paper": pages 1 to 9 of 9.]\n\\[named only: PDF]\n[x] I agree\n[a.pdf, "A paper": page 1 of 1.]',
    );
  });

  it('says what has no text, and what cannot be read', async () => {
    expect(await world({ pages: [[], []] }).call({ path: 'a.pdf' })).toMatch(/^Error: a\.pdf \(2 pages\) has no text Drey can read: its pages are pictures \(a scan\) or empty/);
    expect(await world({ pages: [['words'], []] }).call({ path: 'a.pdf' })).toContain('[page 2: no text could be read]');
    const japanese = (...pages: string[][]): Promise<string> => world({ reading: { kind: 'pages', count: pages.length, unreadCharacters: true, read: pages.map((lines, at) => ({ page: at + 1, lines })) } }).call({ path: 'a.pdf' });
    expect(await japanese([])).toContain('it is written in characters Drey has no table for');
    expect(await japanese(['Tokyo'], [])).toContain('Some of the text is missing here: it is in characters Drey has no table for.');
    const unreadable = (fault: 'password' | 'damaged' | 'too-hard'): Promise<string> => world({ reading: { kind: 'unreadable', fault } }).call({ path: 'a.pdf' });
    expect(await unreadable('password')).toBe('Error: a.pdf is protected with a password, so its text cannot be read.');
    expect(await unreadable('damaged')).toContain('is damaged or no PDF');
    expect(await unreadable('too-hard')).toContain('took too much time or memory');
    expect(await world({ bytes: null }).call({ path: 'a.pdf' })).toBe('Error: a.pdf is larger than 50 MB and is not opened.');
    expect(await world().call({ path: 'gone.pdf' })).toContain('there is no file "gone.pdf"');
    expect(await world().call({ path: 'a.pdf', heading: 'Method' })).toContain('has no headings to read by');
  });

  it('opens nothing before every rule let it through: Private, Deny, Never read, secrets, a link out or onto something else', async () => {
    const access = vaultAccessOf([{ active: true, deny: ['never/'], pia: { default: 'open', folders: { 'main/private': 'local', 'main/deny': 'none' } }, sources: [{ name: 'V', kind: 'main', vaultId: 'v', path: '/v' }] }], false);
    const { call, opened } = world({ links: { 'out.pdf': null, 'to-private.pdf': 'private/b.pdf', 'to-zip.pdf': 'x.zip', 'note.md': 'a.pdf' } });
    for (const path of ['private/b.pdf', 'deny/c.pdf', 'never/d.pdf', '.ssh/e.pdf', 'out.pdf', 'to-private.pdf', 'to-zip.pdf', 'note.md', 'x.zip']) {
      expect(await call({ path }, { denyList: true, access }), path).toMatch(/^Error:/);
    }
    expect(opened).toEqual([]);
    await call({ path: 'a.pdf' }, { denyList: true, access });
    expect(opened).toEqual(['a.pdf']);
  });

  it('ends with the turn', async () => {
    const stop = new AbortController();
    const { tools } = world({ reading: { kind: 'unreadable', fault: 'failed' } });
    stop.abort();
    await expect(tools.call('vault_read', { path: 'a.pdf' }, { signal: stop.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('PDFs beside the notes', () => {
  it('are listed, and are neither searched nor written', async () => {
    const { call, opened } = world();
    const listed = await call({}, { denyList: true }, 'vault_list');
    expect(listed).toContain('a.pdf');
    expect(listed).not.toContain('.zip');
    expect(await call({ query: 'one', path: 'a.pdf' }, { denyList: true }, 'vault_search')).toBe('Error: vault_search does not look inside a PDF. Read a.pdf with vault_read.');
    expect(await world({ noReader: true }).call({ query: 'one', path: 'a.pdf' }, { denyList: true }, 'vault_search')).toBe('Error: vault_search does not look inside a PDF, and here no tool reads one.');
    expect(await call({ path: 'a.pdf', content: 'x', mode: 'overwrite' }, { denyList: true, write: 'auto' }, 'vault_write')).toMatch(/^Error:/);
    expect(opened).toEqual([]);
  });

  it('are told of only where they can be read', async () => {
    const read = (one: ReturnType<typeof world>): string => JSON.stringify(one.tools.list().filter(({ name }) => name === 'vault_read' || name === 'vault_search'));
    expect(read(world())).toContain('start_page');
    expect(read(world({ noReader: true }))).not.toMatch(/PDF|start_page/);
    expect(await world({ noReader: true }).call({ path: 'a.pdf' })).toBe('Error: a.pdf is not a text file and cannot be read as one.');
  });
});
