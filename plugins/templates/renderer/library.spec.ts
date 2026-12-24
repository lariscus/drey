// @vitest-environment jsdom
import { TemplateLibrary, pruneReserved, type TemplateCategory } from './library';

/**
 * The templates plugin's library logic (ADR-0044): category tree
 * building, recents tracking and the insert gate — the pure parts ported
 * from the old Angular service, driven through a fake plugin API.
 */

function fakeApi(files: Record<string, string>, tree: unknown[], promptsDir = 'templates/prompts'): {
  api: TemplateLibrary['api'];
  inserted: string[];
} {
  const inserted: string[] = [];
  const api = {
    i18n: { t: (key: string) => key },
    appConfig: {
      get: async () => ({ templates: { dir: 'templates', promptsDir } }),
      patch: async () => undefined,
    },
    vault: {
      listFiles: async () => tree,
      readFile: async (path: string) => {
        if (!(path in files)) {
          throw new Error(`not found: ${path}`);
        }
        return { content: files[path], modifiedMs: 1 };
      },
    },
    documents: {
      active: () => ({ path: 'notes/today.md', kind: 'text' }),
      insertAtCursor: (text: string) => {
        inserted.push(text);
        return true;
      },
    },
  } as unknown as TemplateLibrary['api'];
  return { api, inserted };
}

const TREE = [
  {
    name: 'templates',
    relativePath: 'templates',
    type: 'directory',
    children: [
      { name: 'todo.md', relativePath: 'templates/todo.md', type: 'file' },
      {
        name: 'meetings',
        relativePath: 'templates/meetings',
        type: 'directory',
        children: [
          { name: '1-1.md', relativePath: 'templates/meetings/1-1.md', type: 'file' },
        ],
      },
    ],
  },
];

describe('templates plugin library', () => {
  it('prunes the prompts folder at any depth and the entry block (req-527)', () => {
    const cat = (path: string, files: string[], children: TemplateCategory[] = []): TemplateCategory => ({
      name: path.split('/').pop() ?? path,
      path,
      templates: files.map((name) => ({ name, relativePath: `${path}/${name}.md` })),
      children,
    });
    const tree = [
      cat('templates', ['entry']),
      cat('templates/work', ['brief'], [cat('templates/work/ai', ['review'])]),
    ];
    // entry.md was General's only file: General goes; a nested prompts folder goes.
    expect(pruneReserved(tree, 'templates', 'templates/work/ai')).toEqual([cat('templates/work', ['brief'])]);
    // A prompts folder outside the library prunes nothing but the entry block.
    expect(pruneReserved(tree, 'templates', 'prompts').map((c) => c.path)).toEqual(['templates/work']);
  });

  it('lists a top-level prompts folder elsewhere as nothing of the library', async () => {
    const { api } = fakeApi({}, TREE, 'prompts');
    const library = new TemplateLibrary(api);
    await library.reload();
    expect(library.noteTemplates.map((t) => t.relativePath)).toEqual([
      'templates/todo.md',
      'templates/meetings/1-1.md',
    ]);
  });

  it('leaves the reserved prompts/ folder out of the note templates', async () => {
    const tree = [
      {
        ...TREE[0],
        children: [
          ...(TREE[0].children ?? []),
          {
            name: 'prompts',
            relativePath: 'templates/prompts',
            type: 'directory',
            children: [{ name: 'review.md', relativePath: 'templates/prompts/review.md', type: 'file' }],
          },
          {
            name: 'meetings-prompts',
            relativePath: 'templates/meetings-prompts',
            type: 'directory',
            children: [{ name: 'x.md', relativePath: 'templates/meetings-prompts/x.md', type: 'file' }],
          },
        ],
      },
    ];
    const library = new TemplateLibrary(fakeApi({}, tree).api);
    await library.reload();
    // The raw tree still holds the whole folder ...
    expect(library.all.map((t) => t.relativePath)).toContain('templates/prompts/review.md');
    // ... the picker and the `/` menu get everything but the prompts folder (req-527).
    expect(library.noteCategories.map((c) => c.name)).toEqual([
      'General',
      'meetings',
      'meetings-prompts',
    ]);
    expect(library.noteTemplates.map((t) => t.relativePath)).toEqual([
      'templates/todo.md',
      'templates/meetings/1-1.md',
      'templates/meetings-prompts/x.md',
    ]);
  });

  it('builds the category tree with a synthetic General group', async () => {
    const { api } = fakeApi({}, TREE);
    const library = new TemplateLibrary(api);
    await library.reload();
    expect(library.categories.map((c) => c.name)).toEqual(['General', 'meetings']);
    expect(library.categories[0].templates.map((t) => t.name)).toEqual(['todo']);
    expect(library.all.map((t) => t.relativePath)).toEqual([
      'templates/todo.md',
      'templates/meetings/1-1.md',
    ]);
  });

  it('inserts with frontmatter stripped and placeholders substituted', async () => {
    const { api, inserted } = fakeApi(
      {
        'templates/todo.md': '---\ntitle: internal\n---\n# {{title}}\n\n{{date}} {{time}}',
      },
      TREE,
    );
    const library = new TemplateLibrary(api);
    await library.reload();
    const result = await library.insert('templates/todo.md');
    expect(result.ok).toBe(true);
    expect(inserted[0]).not.toContain('title: internal');
    // The tab name without the .md extension is the title.
    expect(inserted[0]).toContain('# today');
    expect(inserted[0]).toMatch(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/);
  });

  it('refuses to insert with no active text document', async () => {
    const { api, inserted } = fakeApi({ 'templates/todo.md': 'x' }, TREE);
    const library = new TemplateLibrary(api);
    await library.reload();
    (library.api.documents as { active: () => null }).active = () => null;
    const result = await library.insert('templates/todo.md');
    expect(result.ok).toBe(false);
    expect(inserted).toEqual([]);
  });

  it('says that a template cannot be read, not that no note is open', async () => {
    const { api, inserted } = fakeApi({}, TREE);
    const result = await new TemplateLibrary(api).insert('templates/todo.md');
    expect(result).toEqual({ ok: false, message: 'templates.unreadable' });
    expect(inserted).toEqual([]);
  });

  it('inserts nothing into a note the owner switched to while the file was read', async () => {
    const { api, inserted } = fakeApi({ 'templates/todo.md': 'x' }, TREE);
    let path = 'notes/today.md';
    (api.documents as { active: () => unknown }).active = () => ({ path, vaultId: 'v', kind: 'text' });
    const reading = new TemplateLibrary(api).insert('templates/todo.md');
    path = 'notes/other.md';
    expect(await reading).toEqual({ ok: false, message: 'templates.note_changed' });
    expect(inserted).toEqual([]);
  });

  it('inserts nothing into another note than the picker was opened for', async () => {
    const { api, inserted } = fakeApi({ 'templates/todo.md': 'x' }, TREE);
    const result = await new TemplateLibrary(api).insert('templates/todo.md', { path: 'notes/opened.md', vaultId: 'v' });
    expect(result).toEqual({ ok: false, message: 'templates.note_changed' });
    expect(inserted).toEqual([]);
  });

  it('tracks recents, most-recent first, capped, surviving reloads', async () => {
    localStorage.removeItem('drey.templates.recent');
    const { api } = fakeApi(
      {
        'templates/todo.md': '# todo',
        'templates/meetings/1-1.md': '# 1-1',
      },
      TREE,
    );
    const library = new TemplateLibrary(api);
    await library.reload();
    await library.insert('templates/todo.md');
    await library.insert('templates/meetings/1-1.md');
    expect(library.recent.map((t) => t.name)).toEqual(['1-1', 'todo']);
    const fresh = new TemplateLibrary(api);
    await fresh.reload();
    expect(fresh.recent.map((t) => t.name)).toEqual(['1-1', 'todo']);
    localStorage.removeItem('drey.templates.recent');
  });
});

describe('the recent list and a rename', () => {
  it('follows a renamed file and a renamed folder above it', () => {
    localStorage.setItem('drey.templates.recent', JSON.stringify(['templates/todo.md', 'templates/meetings/1-1.md']));
    const library = new TemplateLibrary(fakeApi({}, TREE).api);
    library.followRename({ from: 'templates/todo.md', to: 'templates/list.md' });
    library.followRename({ from: 'templates/meetings', to: 'templates/talks' });
    expect(library.recentPaths).toEqual(['templates/list.md', 'templates/talks/1-1.md']);
    expect(JSON.parse(localStorage.getItem('drey.templates.recent')!)).toEqual(library.recentPaths);
  });
});
