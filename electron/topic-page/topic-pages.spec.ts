import { describe, expect, it } from 'vitest';
import type { NoteSweepRequest, SdkTaskRecord, TaskQueryProvider } from '../../shared/plugin-api';
import type { VaultStatus } from '../../shared/ipc-api';
import { SectionIndex } from '../search';
import { FLAT_ENTRIES, MONTH_PAGE, TopicPages, type TopicPagesDeps } from './topic-pages';

const CHANGED = new Date(2026, 11, 17, 12).getTime();
type Files = Record<string, string>;

/** An index over the files of one vault, all last changed on December 17. */
function indexOf(files: Files): SectionIndex {
  return new SectionIndex(async ({ wants, take }: NoteSweepRequest) => {
    const stamp = { mtimeMs: CHANGED, size: 1 };
    Object.entries(files).forEach(([path, content]) => wants(path, stamp) && take({ path, content, stamp }));
    return Object.keys(files);
  }, () => 'forms');
}

function pages(files: Files, deps: Partial<TopicPagesDeps> = {}): TopicPages {
  const index = indexOf(files);
  const vaults = [{ id: 'v', name: 'Home', active: true, chatsDir: 'chats' }] as unknown as VaultStatus[];
  return new TopicPages({ index: async () => index, vaults: () => vaults, dailyDir: () => 'daily', read: async (path) => ({ content: files[path]! }), tabs: { dirty: async () => [] }, tasks: () => null, ...deps });
}

const page = (files: Files, deps?: Partial<TopicPagesDeps>) => pages(files, deps).page('garden');
const heads = async (files: Files): Promise<string[]> =>
  (await page(files)).entries.map(({ day, source, time, note, heading }) => [day, source, time ?? note, heading].filter((part) => part !== '').join(' '));

describe('the date of an entry', () => {
  it('is the day of the daily note with the time above it, the latest first', async () => {
    const files = {
      'daily/2026/12/2026-12-20.md': '## 10:15\n#garden',
      'daily/2026/12/2026-12-22.md': '# Tuesday\n\n## 9:05 Call #garden\none\n\n### Costs #garden\ntwo\n\n## 18:40\n#garden',
    };
    expect(await heads(files)).toEqual(['2026-12-22 daily 18:40', '2026-12-22 daily 09:05 Call', '2026-12-22 daily 09:05 Costs', '2026-12-20 daily 10:15']);
  });

  it('is in any other note the date in the heading, then `updated:`, then the last change of the file', async () => {
    const files = {
      'Offers.md': '---\nupdated: 2026-12-19T08:00:00\n---\n# Offers\n\n## Wood #garden\nlarch\n\n## Visit 24.12.2026 #garden\nx\n\n### Later #garden\ny',
      'Plans.md': '# Plans\n#garden\n\n## 2026-02-31 #garden\nno such day',
    };
    expect(await heads(files)).toEqual([
      '2026-12-24 heading Offers Visit',
      '2026-12-24 heading Offers Later',
      '2026-12-19 updated Offers Wood',
      '2026-12-17 file Plans',
      '2026-12-17 file Plans 2026-02-31',
    ]);
  });
});

describe('what a topic page lists', () => {
  it('is what the search finds for the topic: with its sub-topics, without chats, templates and frontmatter tags', async () => {
    const files = {
      'a.md': '#garden/shed',
      'b.md': '---\ntags: #garden\n---\ntext',
      'c.md': '#gardening',
      'chats/d.md': '#garden',
      'forms/e.md': '#garden',
      'f.md': '```\n#garden\n```',
    };
    const { entries, notes, tasks } = await page(files);
    expect(entries.map(({ path }) => path)).toEqual(['a.md']);
    expect({ notes, tasks }).toEqual({ notes: 1, tasks: null });
  });

  it('shows a text without the frontmatter and the closing topic', async () => {
    const { entries } = await page({ 'a.md': '---\ntitle: A\n---\n\nabout #seeds\n\n#garden #tools\n' });
    expect(entries.map(({ text }) => text)).toEqual(['about #seeds\n\n#tools']);
  });

  it('reads a note with unsaved changes as it stands in its tab', async () => {
    const dirty = async () => [{ vaultId: 'v', path: 'a.md', content: 'new\r\n#garden', dirty: true }, { vaultId: 'v', path: 'forms/x.md', content: '#garden', dirty: true }];
    const { entries } = await page({ 'a.md': 'old #garden' }, { tabs: { dirty } });
    expect(entries.map(({ text }) => text)).toEqual(['new']);
  });

  it('folds many entries by month and brings every one of them', async () => {
    const count = MONTH_PAGE + 5;
    const december = Array.from({ length: count }, (_, i) => `## Note ${i} #garden\nx`).join('\n');
    const topics = pages({ 'a.md': december, 'daily/2026/11/2026-11-29.md': '## 09:30\n#garden' });
    const first = await topics.page('garden');
    expect(first).toMatchObject({ byMonth: true, months: [{ month: '2026-12', count }, { month: '2026-11', count: 1 }] });
    const rest = await topics.month({ topic: 'garden', month: '2026-12', offset: first.entries.length });
    const older = await topics.month({ topic: 'garden', month: '2026-11', offset: 0 });
    expect(new Set([...first.entries, ...rest, ...older].map(({ id }) => id)).size).toBe(count + 1);
    expect(count).toBeGreaterThan(FLAT_ENTRIES);
  });
});

describe('open tasks', () => {
  const task = (line: number, text: string) => ({ vaultId: 'v', path: 'a.md', line, text, done: false, kind: 'checkbox' }) as SdkTaskRecord;
  const withTasks = (...tasks: SdkTaskRecord[]) => ({ tasks: () => ({ query: async () => tasks }) as unknown as TaskQueryProvider });

  it('stand above the entries and not in them again; a done one stays', async () => {
    const files = { 'a.md': '## Visit #garden\n- [ ] order gravel\n- [x] ask\n- [ ] measure\n  twice\n\n## Only a task #garden\n- [ ] call' };
    const { entries, tasks } = await page(files, withTasks(task(2, 'order gravel'), task(4, 'measure'), task(8, 'call')));
    expect(tasks).toHaveLength(3);
    expect(entries.map(({ text }) => text)).toEqual(['- [x] ask\n- [ ] measure\n  twice']);
  });

  it('are left alone when the record is older than the note', async () => {
    const { entries } = await page({ 'a.md': 'a line\n- [ ] order gravel\n#garden' }, withTasks(task(1, 'order gravel'), task(2, 'something else')));
    expect(entries[0]!.text).toBe('a line\n- [ ] order gravel');
  });

  it('without the Tasks plugin stay where they are', async () => {
    expect((await page({ 'a.md': '- [ ] order gravel\n#garden' })).entries[0]!.text).toBe('- [ ] order gravel');
  });

  it('ticked change no mark, another text does', async () => {
    const mark = async (text: string) => (await pages({ 'a.md': `${text}\n#garden` }).state('garden')).marks['v::a.md'];
    expect(await mark('- [x] order gravel ✅ 2026-12-24')).toBe(await mark('- [ ] order gravel'));
    expect(await mark('call #task/done')).toBe(await mark('call #task'));
    expect(await mark('- [ ] order sand')).not.toBe(await mark('- [ ] order gravel'));
  });
});
