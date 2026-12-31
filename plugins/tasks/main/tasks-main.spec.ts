import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SdkTaskRecord, TaskQueryOptions } from '../../../shared/plugin-api';
import { FakeDrey, settle } from '../fake-drey.spec-support';

/** The main half: which notes it reads and when, what it answers to a model, and how a task is completed for one. */
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 9, 10, 12) }));
afterEach(() => vi.useRealTimers());

const texts = (tasks: readonly SdkTaskRecord[]): string[] => tasks.map((task) => task.text);
const TWO = [
  { id: 'home', name: 'Home', active: true },
  { id: 'work', name: 'Work', active: false },
];

/** Two vaults with every kind of file the index leaves out. */
async function twoVaults(): Promise<FakeDrey> {
  const drey = new FakeDrey({
    home: {
      'daily/a.md': '- [ ] one\n- [x] two',
      'templates/t.md': '- [ ] literal',
      'meta/patterns/p.md': '- [ ] pattern',
      'prompts/p.md': '- [ ] prompt',
      'x.css': '- [ ] code',
      '.drafts/d.md': '- [ ] draft',
    },
    work: { 'daily/a.md': '- [ ] three' },
  });
  drey.vaults = TWO;
  return drey.startMain();
}

describe('the index', () => {
  it('holds the tasks of all vaults, but none of patterns, code and drafts', async () => {
    expect((await (await twoVaults()).list()).map(({ vaultId, text }) => `${vaultId} ${text}`)).toEqual([
      'home one',
      'home two',
      'work three',
    ]);
  });

  it('follows a save, a write and a deletion, each in its own vault, and tells the panel', async () => {
    const drey = await twoVaults();
    drey.pushes.length = 0;
    drey.saved({ vaultId: 'work', path: 'daily/a.md', content: '- [x] landed' });
    drey.saved({ vaultId: 'home', path: 'prompts/new.md', content: '- [ ] prompt' });
    drey.saved({ vaultId: 'home', path: 'out/copy.md', content: '- [ ] git ignores it' });
    await settle();
    expect(texts(await drey.list())).toEqual(['one', 'two', 'landed']);
    expect(drey.pushes).toEqual(['index-updated', 'index-updated', 'index-updated']);
    drey.files['home']!['b.md'] = '- [ ] four';
    drey.change({ kind: 'write', vaultId: 'home', path: 'b.md' });
    drey.saved({ vaultId: 'home', path: 'c.md', content: '- [ ] five' });
    drey.change({ kind: 'delete', vaultId: 'home', path: 'c.md' });
    drey.change({ kind: 'delete', vaultId: 'work', path: 'daily/a.md' });
    await settle();
    expect(texts(await drey.list())).toEqual(['one', 'two', 'four']);
    expect(drey.pushes).toHaveLength(7);
  });

  it('reads one vault again for its own refresh, and all for a refresh without a vault', async () => {
    const drey = await twoVaults();
    drey.files = { home: { 'n.md': '- [ ] new' }, work: { 'n.md': '- [ ] newer' } };
    drey.change({ kind: 'refresh', vaultId: 'home' });
    await settle();
    expect(texts(await drey.list())).toEqual(['new', 'three']);
    drey.vaults = [TWO[1]!];
    drey.change({ kind: 'refresh' });
    await settle();
    expect(texts(await drey.list())).toEqual(['newer']);
  });

  it('keeps nothing of a vault the open workspace does not list', async () => {
    const drey = await new FakeDrey({ home: { 'a.md': '- [ ] one' }, other: { 'a.md': '- [ ] two' } }).startMain();
    drey.change({ kind: 'write', vaultId: 'other', path: 'a.md' });
    drey.change({ kind: 'refresh', vaultId: 'other' });
    drey.saved({ vaultId: 'other', path: 'b.md', content: '- [ ] three' });
    await settle();
    expect(texts(await drey.list())).toEqual(['one']);
  });

  it('tells which open notes git ignores', async () => {
    const notes = [
      { vaultId: 'home', path: 'out/a.md' },
      { vaultId: 'other', path: 'out/a.md' },
      { vaultId: 'home', path: 'a.md' },
    ];
    expect(await (await twoVaults()).ask('ignored-notes', { notes })).toEqual([notes[0]]);
  });

  /** `push(...list)` threw above the engine's argument limit. */
  it('lists 400,000 tasks', async () => {
    const note = '- [ ] task\n'.repeat(1000);
    const files = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`n${i}.md`, note]));
    const drey = new FakeDrey({ home: files, work: files });
    drey.vaults = TWO;
    await drey.startMain();
    expect(await drey.provider.whenIndexed!()).toEqual([]);
    expect(await drey.list()).toHaveLength(400_000);
  });
});

describe('the first round', () => {
  it('lets a model wait, and tells the panel that it runs and when it is through', async () => {
    const drey = new FakeDrey({ home: { 'a.md': '- [ ] one' } });
    let open = (): void => undefined;
    drey.gate = new Promise((resolve) => (open = resolve));
    await drey.startMain(false);
    expect(await drey.ask('index-state')).toEqual({ building: true, unread: {} });
    const waited = drey.provider.whenIndexed!();
    open();
    expect(await waited).toEqual([]);
    expect(await drey.provider.query()).toHaveLength(1);
    await settle();
    expect(drey.pushes).toContain('index-updated');
    expect(await drey.ask('index-state')).toEqual({ building: false, unread: {} });
  });

  it('names the vault that cannot be listed', async () => {
    const drey = new FakeDrey();
    drey.gate = Promise.reject(new Error('gone'));
    await drey.startMain(false);
    expect(await drey.provider.whenIndexed!('home')).toEqual(['home']);
    expect(await drey.provider.whenIndexed!('other')).toEqual([]);
    expect(await drey.ask('index-state')).toEqual({ building: false, unread: { home: ['Home'] } });
    expect(await drey.provider.unread!()).toEqual([]);
  });

  it('names the places that could not be read, the first three to the panel', async () => {
    const drey = new FakeDrey();
    drey.unread = { home: ['a', 'b', 'c', 'd', 'e'] };
    await drey.startMain();
    expect(await drey.ask('index-state')).toEqual({
      building: false,
      unread: { home: ['Home/a', 'Home/b', 'Home/c', expect.stringContaining('2')] },
    });
    expect(await drey.provider.unread!('home')).toHaveLength(5);
    expect(await drey.provider.unread!('other')).toEqual([]);
  });
});

describe('the answers to a model', () => {
  const NOTE = [
    '# View',
    '- [ ] Plain',
    '- [ ] High ⏫',
    '- [ ] Überfällig 🔺 📅 2026-10-01',
    '- [ ] Today 📅 2026-10-10',
    '- [ ] Later 🔽 📅 2026-11-09',
    '- [ ] Later too ⏫ 📅 2026-11-09',
    '- [x] Done #thema/x',
    '# Other',
    '- [x] Last week ✅ 2026-10-03',
    '- [x] Yesterday ✅ 2026-10-09',
  ].join('\n');
  const OPEN = ['Plain', 'High', 'Überfällig', 'Today', 'Later', 'Later too'];

  it.each<[TaskQueryOptions | undefined, string[]]>([
    [undefined, OPEN],
    [{ includeDone: true }, [...OPEN, 'Done #thema/x', 'Last week', 'Yesterday']],
    [{ status: 'open', includeDone: true }, OPEN],
    [{ status: 'done', includeDone: false }, ['Done #thema/x', 'Last week', 'Yesterday']],
    [{ status: 'all', vaultId: 'other' }, []],
    [{ sort: 'importance' }, ['Überfällig', 'Today', 'Later too', 'Later', 'High', 'Plain']],
    [{ sort: 'due' }, ['Überfällig', 'Today', 'Later', 'Later too', 'Plain', 'High']],
    [{ sort: 'priority' }, ['Überfällig', 'High', 'Later too', 'Plain', 'Today', 'Later']],
    [{ sort: 'completed', status: 'done' }, ['Yesterday', 'Last week', 'Done #thema/x']],
    [{ completedSince: '2026-10-09', status: 'done' }, ['Yesterday']],
    [{ overdue: true }, ['Überfällig']],
    [{ overdue: true, text: 'plain' }, []],
    [{ text: ' LATER  view ' }, ['Later', 'Later too']],
    // A model's words count with their accents, other than the panel's.
    [{ text: 'uberfallig' }, []],
    [{ tag: ' #Thema ' }, OPEN],
    [{ tag: 'them' }, []],
    [{ tag: '#' }, []],
  ])('%o', async (query, expected) => {
    const drey = await new FakeDrey({ home: { 'n.md': NOTE } }).startMain();
    expect(texts(await drey.provider.query(query))).toEqual(expected);
  });

  it('take the day of a dated note for a task without one, and order by place in the end', async () => {
    const drey = new FakeDrey({
      home: { '2026-01-01/plan.md': '- [x] none', 'b/2026-10-02 to 2026-10-04.md': '- [x] note', 'a.md': '- [x] own ✅ 2026-10-03' },
      work: { 'a.md': '- [x] twin ✅ 2026-10-03\n- [x] twin 2 ✅ 2026-10-03' },
    });
    drey.vaults = TWO;
    await drey.startMain();
    expect(texts(await drey.provider.query({ status: 'done', sort: 'completed' }))).toEqual(['own', 'twin', 'twin 2', 'note', 'none']);
    expect(texts(await drey.provider.query({ status: 'done', completedSince: '2026-10-02' }))).toEqual(['own', 'twin', 'twin 2', 'note']);
  });

  it('and a guide that tells how a task is written', async () => {
    const { guide } = await new FakeDrey().startMain();
    expect([guide.id, guide.when]).toEqual(['tasks', 'how a task or a reminder ("remind me at five") is written in a note: box, due date, time, priority, done']);
    expect(String(await guide.text({} as never))).toMatch(
      /^# Tasks\n[^]*- \[ \] Clarify image rights with the editor 📅 2026-10-14 ⏫[^]*leave its words as they are\.$/,
    );
  });
});

describe('completing a task for a model', () => {
  const NOTE = '# Tag\n- [ ] Call 📅 2026-10-02\n#task Write';
  const DONE = NOTE.replace('[ ] Call 📅 2026-10-02', '[x] Call 📅 2026-10-02 ✅ 2026-10-10');

  /** Drey with the note, and in a tab too when `tab` is its text there. */
  async function withNote(tab?: string): Promise<{ drey: FakeDrey; complete: () => Promise<SdkTaskRecord> }> {
    const drey = await new FakeDrey({ home: { 'n.md': NOTE } }).startMain();
    if (tab !== undefined) {
      drey.open('n.md', 'home', tab);
    }
    const [task] = await drey.provider.query();
    drey.pushes.length = 0;
    return { drey, complete: () => drey.provider.setDone(task!, true) };
  }

  it('changes a closed note in its file, and the next question sees it at once', async () => {
    const { drey, complete } = await withNote();
    expect(await complete()).toMatchObject({ text: 'Call', done: true, completed: '2026-10-10', due: '2026-10-02' });
    expect(texts(await drey.provider.query())).toEqual(['Write']);
    expect(drey.files['home']!['n.md']).toBe(DONE);
    expect(drey.pushes[0]).toBe('index-updated');
  });

  it('tries once more when another program was faster, then gives up and changes nothing', async () => {
    const { drey, complete } = await withNote();
    drey.meanwhile = [`top\n${NOTE}`];
    expect(await complete()).toMatchObject({ line: 3, done: true });
    const second = await withNote();
    second.drey.meanwhile = [`1\n${NOTE}`, `2\n${NOTE}`];
    await expect(second.complete()).rejects.toThrow('n.md changed at the same moment; the task was left as it is.');
    expect(second.drey.files['home']!['n.md']).toBe(`2\n${NOTE}`);
    expect(second.drey.pushes).toEqual([]);
  });

  it('says so when the task or its note is gone', async () => {
    const { drey, complete } = await withNote();
    drey.files['home']!['n.md'] = '- [ ] other';
    await expect(complete()).rejects.toThrow('The task could not be located in n.md (moved or gone).');
    delete drey.files['home']!['n.md'];
    await expect(complete()).rejects.toThrow('ENOENT');
    drey.open('n.md', 'home', 'no task');
    await expect(complete()).rejects.toThrow('could not be located');
  });

  it.each([
    ['saved', 1],
    ['unsaved', 0],
  ] as const)('changes an open note in its tab and never in its file: %s', async (answer, told) => {
    const { drey, complete } = await withNote(`${NOTE}\nunsaved`);
    drey.tabAnswer = answer;
    expect(await complete()).toMatchObject({ done: true, completed: '2026-10-10' });
    expect(drey.tabs[0]!.buffer).toBe(`${DONE}\nunsaved`);
    expect(drey.files['home']!['n.md']).toBe(NOTE);
    expect(texts(await drey.provider.query())).toHaveLength(2 - told);
    expect(drey.pushes).toHaveLength(told);
  });

  it('keeps what is typed into the tab in between, and gives up when that goes on', async () => {
    const { drey, complete } = await withNote(NOTE);
    drey.typed = [' one'];
    expect((await complete()).done).toBe(true);
    expect(drey.tabs[0]!.buffer).toBe(`${DONE} one`);
    const second = await withNote(NOTE);
    second.drey.typed = [' one', ' two', ' three'];
    await expect(second.complete()).rejects.toThrow('changed at the same moment');
    expect(second.drey.tabs[0]!.buffer).toBe(`${NOTE} one two`);
  });

  it.each([
    ['undone', 'n.md was open and the version on disk was kept instead of the change; the task is not changed.'],
    [
      'unanswered',
      'The change of the task in n.md is not confirmed: the note is open, and its tab may hold the change. Look at the note before you try again.',
    ],
  ] as const)('never reports a change it does not know to be there: %s', async (answer, says) => {
    const { drey, complete } = await withNote(NOTE);
    drey.tabAnswer = answer;
    await expect(complete()).rejects.toThrow(says);
    expect(drey.pushes).toEqual([]);
  });

  it('leaves a task alone that is done in the tab already', async () => {
    const { drey, complete } = await withNote(DONE);
    drey.tabAnswer = 'undone';
    expect(await complete()).toMatchObject({ done: true, completed: '2026-10-10' });
  });

  it('answers the panel with whether it was done, and logs why not', async () => {
    const { drey } = await withNote();
    const [task] = await drey.list();
    drey.files['home']!['n.md'] = '';
    expect(await drey.ask('change', { task, change: { kind: 'done', done: true } })).toBe(false);
    expect(drey.log.at(-1)).toBe('task not changed: The task could not be located in n.md (moved or gone).');
  });
});
