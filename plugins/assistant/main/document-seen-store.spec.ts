import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DocumentSeenStore, type SeenFiles } from './document-seen-store';

function memoryFiles(): SeenFiles & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return {
    files,
    readFile: (file) => (files.has(file) ? Promise.resolve(files.get(file) ?? '') : Promise.reject(new Error('ENOENT'))),
    writeFile: (file, text) => {
      files.set(file, text);
      return Promise.resolve();
    },
    mkdir: () => Promise.resolve(),
  };
}

describe('DocumentSeenStore', () => {
  it('keeps what a chat last saw per vault and chat note, outside the vault', async () => {
    const files = memoryFiles();
    const store = new DocumentSeenStore({ root: '/data/assistant/document-seen', files, log: () => undefined });
    expect(await store.read('v1', 'chats/2026/12/a.md')).toBeNull();
    await store.write('v1', 'chats/2026/12/a.md', { path: 'concepts/nuts.md', text: '# Nuts\n' });
    expect(await store.read('v1', 'chats/2026/12/a.md')).toEqual({ path: 'concepts/nuts.md', text: '# Nuts\n' });
    expect(await store.read('v2', 'chats/2026/12/a.md')).toBeNull();
    expect([...files.files.keys()]).toEqual([path.join('/data/assistant/document-seen', 'v1', 'chats', '2026', '12', 'a.json')]);
  });

  it('reads a broken file as nothing seen and logs a failed write', async () => {
    const files = memoryFiles();
    const logged: string[] = [];
    const store = new DocumentSeenStore({ root: '/r', files, log: (m) => logged.push(m) });
    files.files.set(store.fileOf('v', 'c.md'), '{not json');
    expect(await store.read('v', 'c.md')).toBeNull();
    const failing = new DocumentSeenStore({ root: '/r', files: { ...files, writeFile: () => Promise.reject(new Error('disk full')) }, log: (m) => logged.push(m) });
    await failing.write('v', 'c.md', { path: 'n.md', text: 'x' });
    expect(logged.join('\n')).toContain('disk full');
  });
});
