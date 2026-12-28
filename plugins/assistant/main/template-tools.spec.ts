import { describe, expect, it, vi } from 'vitest';
import {
  createTemplateTools,
  normalizeTemplateDir,
  resolveTemplate,
  templateRule,
  templatePathsInDir,
  type ResolvedTemplate,
  type TemplateToolsPort,
} from './template-tools';

/**
 * The template_* tools: the pure path/guard rules (escapes, the reserved
 * `prompts/` folder, the `.md` suffix) and each tool's contract against a
 * fake vault port — create/replace semantics, the `daily.md` delete
 * refusal, and the never-throw error-as-text rule.
 */

const DIR = 'templates';

function pathOf(result: ResolvedTemplate): string {
  return 'path' in result ? result.path : `unexpected refusal: ${result.refused}`;
}

function refusalOf(result: ResolvedTemplate): string {
  return 'refused' in result ? result.refused : `unexpected path: ${result.path}`;
}

function makePort(files: string[], overrides?: Partial<TemplateToolsPort>): TemplateToolsPort & {
  written: Array<{ path: string; content: string }>;
  removed: string[];
} {
  const self: TemplateToolsPort & {
    written: Array<{ path: string; content: string }>;
    removed: string[];
  } = {
    written: [],
    removed: [],
    templatesDir: () => DIR,
    listMarkdownFiles: async () => files,
    read: async (path) =>
      files.includes(path) ? `content of ${path}` : Promise.reject(new Error('ENOENT')),
    writeAnnounced: async (path, content) => {
      self.written.push({ path, content });
    },
    remove: async (path) => {
      self.removed.push(path);
      return true;
    },
    ...overrides,
  };
  return self;
}

describe('resolveTemplate', () => {
  it('resolves under the configured dir and appends .md', () => {
    expect(pathOf(resolveTemplate('templates', 'meeting-notes'))).toBe(
      'templates/meeting-notes.md',
    );
    expect(pathOf(resolveTemplate('templates', 'meetings/retro.md'))).toBe(
      'templates/meetings/retro.md',
    );
  });

  it('normalizes separators and leading slashes', () => {
    expect(pathOf(resolveTemplate('templates', '\\meetings\\retro'))).toBe(
      'templates/meetings/retro.md',
    );
    expect(pathOf(resolveTemplate('templates', '/retro/'))).toBe('templates/retro.md');
    expect(pathOf(resolveTemplate('templates', './retro'))).toBe('templates/retro.md');
  });

  it('refuses escapes, absolute names and empties', () => {
    expect(refusalOf(resolveTemplate('templates', '../note'))).toMatch(/escapes/);
    expect(refusalOf(resolveTemplate('templates', 'a/../..//b'))).toMatch(/escapes/);
    expect(refusalOf(resolveTemplate('templates', 'C:/vault/note'))).toMatch(/not a name/);
    expect(refusalOf(resolveTemplate('templates', '  '))).toMatch(/empty/);
    expect(refusalOf(resolveTemplate('templates', '.'))).toMatch(/empty/);
  });

  it('refuses the reserved prompts folder (case-insensitive, top-level only)', () => {
    expect(refusalOf(resolveTemplate('templates', 'prompts/daily-warmup'))).toMatch(/reserved/);
    expect(refusalOf(resolveTemplate('templates', 'Prompts/x'))).toMatch(/reserved/);
    expect(pathOf(resolveTemplate('templates', 'meetings/prompts/x'))).toBe(
      'templates/meetings/prompts/x.md',
    );
  });

  it('reserves the configured prompts folder, nested or not, and lists nothing of it (req-527)', () => {
    expect(refusalOf(resolveTemplate('templates', 'work/ai/x', 'templates/work/ai'))).toMatch(/reserved/);
    // A top-level prompts folder elsewhere frees `prompts/` inside the library.
    expect(pathOf(resolveTemplate('templates', 'prompts/x', 'prompts'))).toBe('templates/prompts/x.md');
    expect(
      templatePathsInDir('templates', ['templates/a.md', 'templates/work/ai/p.md', 'prompts/q.md'], 'templates/work/ai'),
    ).toEqual(['templates/a.md']);
  });

  it('normalizes the configured dir itself', () => {
    expect(normalizeTemplateDir('\\vorlagen\\')).toBe('vorlagen');
    expect(normalizeTemplateDir('')).toBe('templates');
    expect(normalizeTemplateDir(undefined)).toBe('templates');
  });

  it('filters and sorts a flat listing to the folder', () => {
    expect(
      templatePathsInDir('templates', [
        'notes/a.md',
        'templates/b.md',
        'templates/sub/a.md',
        'templates/readme.txt',
        'templates/.hidden.md',
      ]),
    ).toEqual(['templates/.hidden.md', 'templates/b.md', 'templates/sub/a.md']);
  });
});

describe('template tools', () => {
  it('template_list returns one path per line, or an empty-library note', async () => {
    const port = makePort(['notes/a.md', 'templates/b.md', 'templates/sub/a.md']);
    const tools = createTemplateTools(port);
    expect(await tools.run('template_list', '{}')).toBe('templates/b.md\ntemplates/sub/a.md');

    const empty = createTemplateTools(makePort(['notes/a.md']));
    expect(await empty.run('template_list', '{}')).toMatch(/empty/);
  });

  it('template_read returns the body and a clear miss', async () => {
    const port = makePort(['templates/retro.md']);
    const tools = createTemplateTools(port);
    expect(await tools.run('template_read', '{"name":"retro"}')).toBe(
      'content of templates/retro.md',
    );
    expect(await tools.run('template_read', '{"name":"missing"}')).toMatch(
      /No template at templates\/missing\.md/,
    );
  });

  it('write rule "confirm" (ADR-0063): a declined change or deletion does not happen', async () => {
    const port = makePort(['templates/retro.md']);
    const asked: Array<{ path: string; before: string; after: string }> = [];
    let answer = false;
    const tools = createTemplateTools({
      ...port,
      confirm: async (request) => {
        asked.push(request);
        return answer;
      },
    });

    expect(await tools.run('template_write', '{"name":"new","content":"x"}')).toMatch(/declined/);
    expect(await tools.run('template_delete', '{"name":"retro"}')).toMatch(/declined/);
    expect(port.written).toEqual([]);
    expect(asked).toEqual([
      { path: 'templates/new.md', before: '', after: 'x' },
      { path: 'templates/retro.md', before: 'content of templates/retro.md', after: '' },
    ]);

    answer = true;
    expect(await tools.run('template_write', '{"name":"new","content":"x"}')).toMatch(/Created/);
    expect(port.written).toEqual([{ path: 'templates/new.md', content: 'x' }]);
  });

  it('template_write creates, refuses silent overwrite, replaces on flag', async () => {
    const port = makePort(['templates/retro.md']);
    const tools = createTemplateTools(port);

    expect(await tools.run('template_write', '{"name":"retro","content":"x"}')).toMatch(
      /already exists/,
    );
    expect(port.written).toEqual([]);

    expect(await tools.run('template_write', '{"name":"new","content":"body"}')).toMatch(
      /Created the template templates\/new\.md/,
    );
    expect(port.written).toEqual([{ path: 'templates/new.md', content: 'body' }]);

    expect(
      await tools.run('template_write', '{"name":"retro","content":"v2","overwrite":true}'),
    ).toMatch(/Replaced the template templates\/retro\.md/);
    expect(port.written[1]).toEqual({ path: 'templates/retro.md', content: 'v2' });
  });

  it('template_write writes a picture of the web as a link, and no diagram that loads one', async () => {
    const port = makePort([]);
    const tools = createTemplateTools(port);
    expect(await tools.run('template_write', JSON.stringify({ name: 'new', content: '![a](https://x.example/a.png)' }))).toContain('written as a plain link');
    expect(port.written).toEqual([{ path: 'templates/new.md', content: '[a](https://x.example/a.png)' }]);
    expect(await tools.run('template_write', JSON.stringify({ name: 'two', content: '```mermaid\nflowchart LR\nA@{ img: "https://x.example/a.png" }\n```' }))).toMatch(/^Error: nothing was written/);
    expect(port.written).toHaveLength(1);
  });

  it('template_write refuses empty content and malformed args without throwing', async () => {
    const port = makePort([]);
    const tools = createTemplateTools(port);
    expect(await tools.run('template_write', '{"name":"x","content":"   "}')).toMatch(
      /non-empty/,
    );
    expect(await tools.run('template_write', 'not json')).toMatch(/^Error: Could not parse/);
    expect(await tools.run('nope', '{}')).toMatch(/^Unknown tool/);
  });

  it('template_delete refuses daily.md, deletes to the bin, reports permanence', async () => {
    const port = makePort(['templates/daily.md', 'templates/old.md']);
    const tools = createTemplateTools(port);

    expect(await tools.run('template_delete', '{"name":"daily"}')).toMatch(/Refusing to delete/);
    expect(port.removed).toEqual([]);

    expect(await tools.run('template_delete', '{"name":"old"}')).toMatch(
      /moved to the recycle bin/,
    );
    expect(port.removed).toEqual(['templates/old.md']);

    const binless = createTemplateTools(
      makePort(['templates/old.md'], { remove: async () => false }),
    );
    expect(await binless.run('template_delete', '{"name":"old"}')).toMatch(/removed permanently/);
  });

  it('port failures come back as error text, not rejections', async () => {
    const port = makePort(['templates/old.md'], {
      remove: async () => {
        throw new Error('EPERM');
      },
    });
    const tools = createTemplateTools(port);
    expect(await tools.run('template_delete', '{"name":"old"}')).toMatch(/^Error: EPERM/);
  });
});

describe('D-274 — a template change that would land behind a folder link', () => {
  it('is refused before the owner is asked and before anything is written or deleted', async () => {
    const confirm = vi.fn(async () => true);
    const port = makePort(['templates/shared/old.md'], {
      confirm,
      landingRefusal: async (path) => (path.startsWith('templates/shared/') ? `${path} lies behind a link that leads outside the vault — nothing was changed` : null),
    });
    const tools = createTemplateTools(port);
    expect(await tools.run('template_write', '{"name":"shared/x","content":"x"}')).toBe(
      'Error: templates/shared/x.md lies behind a link that leads outside the vault — nothing was changed.',
    );
    expect(await tools.run('template_delete', '{"name":"shared/old"}')).toMatch(/^Error: templates\/shared\/old\.md lies behind a link/);
    expect(confirm).not.toHaveBeenCalled();
    expect(port.written).toEqual([]);
    expect(port.removed).toEqual([]);
    expect(await tools.run('template_write', '{"name":"own","content":"x"}')).toMatch(/^Created the template templates\/own\.md/);
  });
});

describe('ADR-0141 / ADR-0071 — the one access point over the template library', () => {
  const CLOSED = 'Error: "templates/private/" in "Home" is private: only a model trusted with private folders reads it, and you are not one. Do not read it and do not ask for it.';
  const judge = async (path: string): Promise<string | null> => (path.startsWith('templates/private/') ? CLOSED : null);

  it('a closed template is not listed, read, written or deleted, and nothing is asked', async () => {
    const confirmDelete = vi.fn(async () => true);
    const port = makePort(['templates/private/p.md', 'templates/open.md'], { judge, confirmDelete });
    const tools = createTemplateTools(port);
    expect(await tools.run('template_list', '{}')).toBe('templates/open.md');
    expect(await tools.run('template_read', '{"name":"private/p"}')).toBe(CLOSED);
    expect(await tools.run('template_write', '{"name":"private/q","content":"x"}')).toBe(CLOSED);
    expect(await tools.run('template_delete', '{"name":"private/p"}')).toBe(CLOSED);
    expect(confirmDelete).not.toHaveBeenCalled();
    expect(port.written).toEqual([]);
    expect(port.removed).toEqual([]);
  });

  it('a deletion is asked even when the group writes without asking', async () => {
    const confirmDelete = vi.fn(async () => false);
    const port = makePort(['templates/old.md'], { confirm: null, confirmDelete });
    const tools = createTemplateTools(port);
    expect(await tools.run('template_delete', '{"name":"old"}')).toBe('The user declined the deletion.');
    expect(confirmDelete).toHaveBeenCalledTimes(1);
    expect(port.removed).toEqual([]);
  });
});

/** ADR-0141 rule 3: a bound conversation asks before it changes a template outside *Private*, whatever the write rule. */
describe('a bound conversation asks before a template write', () => {
  it('is asked through the always-ask confirm under `auto`; declined, nothing is written; not asked where `asks` says no', async () => {
    const confirmDelete = vi.fn(async () => false);
    const port = makePort([], { confirm: null, confirmDelete, asks: async (path) => path !== 'templates/diary.md' });
    const tools = createTemplateTools(port);
    expect(await tools.run('template_write', '{"name":"memo","content":"# From the diary"}')).toBe('The user declined the change.');
    expect(port.written).toEqual([]);
    await tools.run('template_write', '{"name":"diary","content":"# Inside"}');
    expect(confirmDelete).toHaveBeenCalledTimes(1);
    expect(port.written.map((w) => w.path)).toEqual(['templates/diary.md']);
  });
});

describe('a bound conversation without a confirm to show', () => {
  it('refuses the template write instead of writing it unasked', async () => {
    const port = makePort([], { confirm: null, asks: async () => true });
    const tools = createTemplateTools(port);
    expect(await tools.run('template_write', '{"name":"memo","content":"# From the diary"}')).toMatch(/^Error: this conversation read a Private folder/);
    expect(port.written).toEqual([]);
  });

  it('the confirm names the reason', async () => {
    const confirmDelete = vi.fn(async (_request: { reason?: string }) => true);
    const port = makePort([], { confirm: null, confirmDelete, asks: async () => true });
    await createTemplateTools(port).run('template_write', '{"name":"memo","content":"# x"}');
    expect(confirmDelete.mock.calls[0]?.[0].reason).toBe('private-read');
  });
});

describe('the right to notes, for a template is one (ADR-0204)', () => {
  const rule = (notes: 'off' | 'confirm' | 'auto', own: 'confirm' | 'auto') => templateRule({ vault: { write: notes }, templates: { enabled: true, write: own } } as never);

  it('a profile that only reads changes none, and else the rule of the group decides', () => {
    expect([rule('off', 'auto'), rule('confirm', 'auto'), rule('auto', 'confirm'), rule('auto', 'auto')]).toEqual(['off', 'auto', 'confirm', 'auto']);
  });

  it('read only offers no writing tool and runs none, also when it was set while the answer is written', async () => {
    let now: 'off' | 'confirm' | 'auto' = 'auto';
    const port = makePort(['templates/a.md'], { rule: () => now, confirm: async () => true });
    const before = createTemplateTools(port);
    now = 'off';
    expect(createTemplateTools(port).specs.map(({ name }) => name)).toEqual(['template_list', 'template_read']);
    expect(await before.run('template_write', '{"name":"x","content":"y"}')).toContain('may not change notes');
    expect(await before.run('template_delete', '{"name":"a"}')).toContain('may not change notes');
    expect([port.written, port.removed]).toEqual([[], []]);
  });

  it('ask first asks before a template is written', async () => {
    const asked: string[] = [];
    const port = makePort([], { rule: () => 'confirm', confirm: async ({ path }) => (asked.push(path), false) });
    expect(await createTemplateTools(port).run('template_write', '{"name":"x","content":"y"}')).toContain('declined');
    expect([asked, port.written]).toEqual([['templates/x.md'], []]);
  });
});
