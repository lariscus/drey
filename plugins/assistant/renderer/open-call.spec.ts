import { describe, expect, it } from 'vitest';
import type { OpenVerdict } from '../shared/open';
import { afterAnswer } from './after-answer';
import { answerOpenCall, fileNamed, type OpenDeps } from './open-call';

const files = ['docs/plan.md', 'old/plan.md', 'notes/Garden.md', 'offer.docx', 'plan.png'].map((path) => ({ vaultId: 'v1', path }));

function window(more: { readonly chats?: { path: string; title: string }[] | null } = {}) {
  const opened: unknown[][] = [];
  const answers: OpenVerdict[] = [];
  const places = [
    { kind: 'panel', id: 'outline', title: 'Outline' },
    { kind: 'settings', id: 'llm', title: 'AI model' },
    { kind: 'settings', id: 'assistant', title: 'Pia' },
    { kind: 'settings', id: 'assistant#memory', title: 'Memory', on: 'Pia' },
  ] as const;
  const deps = {
    api: {
      backend: { invoke: async (_method: string, { verdict }: { verdict: OpenVerdict }) => void answers.push(verdict) },
      vault: {
        listVaults: async () => [{ id: 'v1', active: true }],
        listFiles: async () => files.map(({ path }) => ({ name: path, relativePath: path, type: 'file' })),
        readFile: async () => ({ content: '# Garden\n\n## Roses\n', modifiedMs: 0 }),
      },
      documents: { get: () => null, open: async (...args: unknown[]) => void opened.push(args) },
      ui: { places: { list: () => places, open: (place: { id: string }) => (opened.push([place.id]), true) } },
      i18n: { t: (key: string, params: Record<string, string>) => `${key} ${Object.values(params).join()}` },
    },
    chats: { list: () => (more.chats === undefined ? [] : more.chats), openAfterAnswer: (path: string) => void opened.push([path]) },
  } as unknown as OpenDeps;
  const open = async (kind: string, name: string, heading?: string): Promise<OpenVerdict> => {
    await answerOpenCall(deps, { id: 'open-1', kind, name, heading });
    return answers.at(-1)!;
  };
  return { open, opened };
}

describe('what the window opens', () => {
  it.each([
    ['docs/plan.md', 'docs/plan.md'],
    ['/Docs/Plan', 'docs/plan.md'],
    ['old\\plan.md', 'old/plan.md'],
    ['garden', 'notes/Garden.md'],
    ['plan.png', 'plan.png'],
  ])('is the file "%s" means', (name, path) => expect(fileNamed(files, name)).toEqual({ vaultId: 'v1', path }));

  it('is no file where two are meant or none, and the answer names no path', () => {
    for (const said of [fileNamed(files, 'plan'), fileNamed(files, 'lan.md'), fileNamed([], 'plan')]) {
      expect(said).toEqual(expect.any(String));
      expect(said).not.toMatch(/docs|old/);
    }
  });

  it('shows a note at a heading, and at its top where there is none', async () => {
    const { open, opened } = window();
    expect(await open('file', 'garden', 'roses')).toEqual({ ok: true, title: 'Garden.md' });
    expect(await open('file', 'garden', 'Tulips')).toEqual({ ok: true, title: 'Garden.md', noHeading: true });
    expect(opened).toEqual([['notes/Garden.md', 3, { vaultId: 'v1' }], ['notes/Garden.md', undefined, { vaultId: 'v1' }]]);
  });

  it('starts no other program', async () => {
    const { open, opened } = window();
    expect(await open('file', 'offer.docx')).toMatchObject({ ok: false });
    expect(opened).toEqual([]);
  });

  it('finds a place by its title, and says which there are', async () => {
    const { open, opened } = window();
    expect(await open('settings', 'model')).toMatchObject({ ok: true, title: expect.stringContaining('AI model') });
    await open('settings', 'memory');
    await open('panel', 'outline');
    expect(opened).toEqual([['llm'], ['assistant#memory'], ['outline']]);
    expect(await open('settings', 'colours')).toEqual({ ok: false, why: 'there is no page of the settings "colours". There are: AI model, Pia.' });
  });

  it('never tells the title of a chat', async () => {
    const { open, opened } = window({ chats: [{ path: 'chats/2.md', title: 'My salary in June' }, { path: 'chats/1.md', title: 'My salary' }] });
    expect(JSON.stringify(await open('chat', 'salary'))).not.toContain('June');
    expect(await open('chat', 'holiday')).toMatchObject({ ok: false });
    expect(opened).toEqual([['chats/2.md']]);
  });
});

describe('a chat she opens', () => {
  function chat(path: string | null) {
    const now = { path, asking: true, went: 0 };
    const listeners = new Set<() => void>();
    afterAnswer({ asking: () => now.asking, activeChatPath: () => now.path, subscribe: (on) => (listeners.add(on), () => void listeners.delete(on)) }, () => void now.went++);
    return { now, tell: () => [...listeners].forEach((on) => on()) };
  }

  it('waits for the end of the answer, and comes once', () => {
    const { now, tell } = chat(null);
    now.path = 'chats/new.md';
    tell();
    expect(now.went).toBe(0);
    now.asking = false;
    tell();
    tell();
    expect(now.went).toBe(1);
  });

  it('stays closed where he went to another chat meanwhile', () => {
    const { now, tell } = chat('chats/1.md');
    Object.assign(now, { path: 'chats/2.md', asking: false });
    tell();
    expect(now.went).toBe(0);
  });
});
