// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeDrey, settle } from '../fake-drey.spec-support';

/**
 * The panel as the owner meets it: which tasks it lists, how it groups them, what its controls change and where a
 * change of a task goes.
 */
let drey: FakeDrey;
let body: HTMLElement;
let unmount: () => void;

const TWO = [
  { id: 'home', name: 'Home', active: true },
  { id: 'work', name: 'Work', active: false },
];
const WEEK =
  '# Week #plan\n- [ ] Call the harbour 📅 2026-10-09\n- [ ] Buy paint ⏫ 📅 2026-10-10\n- [x] Sweep\nWrite Café list #task\n- [ ] 📅 2026-12-24';

async function start(
  files: FakeDrey['files'],
  { prefs = {} as object | string, vaults = TWO as FakeDrey['vaults'], before = (_drey: FakeDrey): void => undefined } = {},
): Promise<void> {
  localStorage.setItem('drey.tasks', typeof prefs === 'string' ? prefs : JSON.stringify(prefs));
  drey = new FakeDrey(files);
  drey.vaults = vaults;
  before(drey);
  await drey.startWindow();
  body = document.body.appendChild(document.createElement('div'));
  unmount = drey.widget.mount(body) as () => void;
}
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 9, 10, 12) }));
afterEach(() => {
  drey.end();
  localStorage.clear();
  vi.useRealTimers();
});

const all = (selector: string): HTMLElement[] => [...body.querySelectorAll<HTMLElement>(selector)];
const titles = (): string[] => all('.find-task-title').map((title) => title.textContent);
const row = (title: string): HTMLElement => all('.find-task').find((candidate) => candidate.textContent.includes(title))!;
const heads = (): string[] =>
  all('.find-group-head').map(
    (head) =>
      `${head.getAttribute('aria-expanded') === 'true' ? 'open' : 'folded'} ${[...head.querySelectorAll('span:not(.find-chevron)')].map((part) => part.textContent).join('|')}`,
  );
const press = (label: string): void => body.querySelector<HTMLElement>(`header [aria-label="${label}"]`)!.click();
const status = (): string | null => drey.widget.status!({} as never);
const query = (text: string, tags: string[] = [], scope: 'file' | 'vault' | 'all' = 'vault', cause: 'text' | 'scope' = 'text'): void =>
  drey.header.onChange({ text, tags, scope }, cause);
const stored = (): Record<string, unknown> => JSON.parse(localStorage.getItem('drey.tasks')!) as Record<string, unknown>;
const choose = (label: string): void =>
  drey.menu!.flatMap((entry) => (entry.kind === 'check' && entry.label === label ? [entry] : []))[0]!.run();
const checked = (): string[] =>
  drey.menu!.flatMap((entry) => (entry.kind === 'check' ? [`${entry.label}${entry.checked ? ' x' : ''}`] : []));

describe('the list', () => {
  it('shows the open tasks of the folder by due date, what can wait folded', async () => {
    await start({ home: { 'boats/week.md': WEEK }, work: { 'b.md': '- [ ] other' } });
    expect(heads()).toEqual(['open Overdue|1', 'open Today|1', 'folded Later|1', 'folded No date|1']);
    expect(titles()).toEqual(['Call the harbour', 'Buy paint', 'Untitled task', 'Write Café list']);
    expect(status()).toBe('4 open');
    expect(drey.widget).toMatchObject({
      id: 'tasks',
      title: 'Tasks',
      icon: 'check-square',
      defaultDock: 'right',
      defaultOpen: false,
      defaultFlex: 200,
      order: 35,
      flush: true,
      tabView: true,
    });
  });

  it('draws a task with its box, its title and its marks', async () => {
    await start({ home: { 'boats/week.md': WEEK } }, { prefs: { hideDone: false } });
    const parts = (title: string): string[] =>
      [...row(title).querySelectorAll('.find-task-meta > *')].map((part) => `${part.className}: ${part.textContent}`);
    expect(parts('Buy paint')).toEqual([
      'find-badge today: Today',
      'find-task-dot: ·',
      'find-badge prio-high: High',
      'find-task-dot: ·',
      'find-task-heading: Week #plan',
    ]);
    expect(parts('Call')[0]).toBe('find-badge overdue: Oct 9');
    expect(parts('Write')).toEqual(['find-task-kind: #task', 'find-task-dot: ·', 'find-task-heading: Week #plan']);
    const box = (title: string) =>
      ['role', 'aria-checked', 'aria-label', 'data-find-part'].map((name) =>
        row(title).querySelector('.find-task-box')!.getAttribute(name),
      );
    expect(box('Sweep')).toEqual(['checkbox', 'true', 'Mark not done', '']);
    expect(box('Call')).toEqual(['checkbox', 'false', 'Mark done', '']);
    expect([row('Sweep').className, row('Call').className, row('Call').hasAttribute('data-find-line')]).toEqual([
      'find-task done',
      'find-task',
      true,
    ]);
    const badge = row('Buy').querySelector<HTMLElement>('.prio-high')!;
    expect([badge.title, badge.getAttribute('aria-label'), badge.querySelector('i')!.id]).toEqual([
      'Change priority (High)',
      'Change priority (High)',
      'icon-arrow-up',
    ]);
    row('Call').querySelector<HTMLElement>('.find-task-title')!.click();
    expect(drey.opened).toEqual([['boats/week.md', 2, { vaultId: 'home' }]]);
  });

  it('groups by note in the order of the files, and lists by priority without groups', async () => {
    await start(
      { home: { 'boats/week.md': WEEK, 'a.md': '- [ ] low 🔽' }, work: { 'a.md': '- [ ] other' } },
      { prefs: { scope: 'all', sort: 'file' } },
    );
    expect(heads()).toEqual(['open a.md|1', 'open a.md|Work|1', 'open week.md|boats|4']);
    expect(all('.find-group-head').map((head) => [head.title, head.dataset['findRow']])).toEqual([
      ['a.md', 'home a.md'],
      ['a.md', 'work a.md'],
      ['boats/week.md', 'home boats/week.md'],
    ]);
    press('Order');
    expect(checked()).toEqual(['File order x', 'Due date', 'Priority']);
    choose('Priority');
    expect(heads()).toEqual([]);
    expect(titles()).toEqual(['Buy paint', 'other', 'Call the harbour', 'Write Café list', 'Untitled task', 'low']);
    expect(stored()).toMatchObject({ sort: 'priority' });
  });

  it('remembers a fold while the list is drawn anew', async () => {
    await start({ home: { 'boats/week.md': WEEK } });
    all('.find-group-head').forEach((head) => head.click());
    query('c');
    expect(heads()).toEqual(['folded Overdue|1', 'open No date|1']);
    all('.find-group-head')[0]!.click();
    query('write');
    expect(heads()).toEqual(['folded No date|1']);
    query('');
    expect(heads()).toEqual(['open Overdue|1', 'folded Today|1', 'open Later|1', 'open No date|1']);
  });

  it('begins with "No date" open where nothing stands above it', async () => {
    await start({ home: { 'a.md': '- [ ] a' } });
    expect(heads()).toEqual(['open No date|1']);
  });

  it('keeps its rows, its place and the focus as far as it can', async () => {
    await start({ home: { 'a.md': '- [ ] a\n- [ ] b\n- [ ] c' } });
    const first = row('a');
    drey.say({ type: 'active-changed', path: null, vaultId: null });
    expect(row('a')).toBe(first);
    first.parentElement!.parentElement!.parentElement!.scrollTop = 7;
    row('b').querySelector<HTMLElement>('.find-task-box')!.focus();
    drey.saved({ vaultId: 'home', path: 'a.md', content: '- [ ] new\n- [ ] B' });
    await settle();
    expect(document.activeElement!.textContent).toBe('B');
    expect(body.querySelector('.find-tasks')!.scrollTop).toBe(7);
    drey.saved({ vaultId: 'home', path: 'a.md', content: '- [ ] only' });
    await settle();
    expect((document.activeElement as HTMLElement).dataset['findRow']).toBe('none');
  });

  it('is grouped anew when the day changes, and ends with the panel', async () => {
    await start({ home: { 'a.md': '- [ ] a 📅 2026-10-11' } });
    vi.setSystemTime(new Date(2026, 9, 11, 0, 1));
    window.dispatchEvent(new Event('focus'));
    expect(heads()).toEqual(['open Today|1']);
    unmount();
    query('nothing');
    drey.end();
  });
});

describe('the filter', () => {
  it('takes words without accents and case from text and heading, and tags with what is below them', async () => {
    await start({ home: { 'a.md': `${WEEK}\n# Other #plan/b #c\n- [ ] Paint` } }, { prefs: { sort: 'priority' } });
    query('CAFE week');
    expect([titles(), status()]).toEqual([['Write Café list'], '1 open']);
    query('paint', ['plan', 'c']);
    expect(titles()).toEqual(['Paint']);
    query('', ['pla']);
    expect([body.textContent, status()]).toEqual(['No matching tasks', null]);
    expect(stored()).toMatchObject({ queryTags: [], queryText: '' });
  });

  it('shows done tasks and the kinds of line that are chosen, never none', async () => {
    await start({ home: { 'a.md': WEEK } }, { prefs: { sort: 'priority' } });
    press('Show done');
    expect(titles()).toContain('Sweep');
    expect([status(), body.querySelector('[aria-label="Show done"]')!.getAttribute('aria-pressed')]).toEqual(['4 open', 'true']);
    const at = document.createElement('div');
    const gone = drey.widget.headerActions!(at) as () => void;
    const more = at.querySelector('button')!;
    expect([more.title, more.getAttribute('aria-haspopup'), more.getAttribute('aria-expanded')]).toEqual(['More', 'menu', 'false']);
    more.click();
    expect(checked()).toEqual(['Checkbox tasks x', '#task lines x']);
    choose('Checkbox tasks');
    expect(titles()).toEqual(['Write Café list']);
    choose('#task lines');
    expect(titles()).toEqual(['Write Café list']);
    more.click();
    expect(drey.menu).toBeNull();
    more.click();
    expect(checked()).toEqual(['Checkbox tasks', '#task lines x']);
    expect(stored()).toEqual({ scope: 'vault', hideDone: false, kinds: ['tag'], queryTags: [], queryText: '', sort: 'priority' });
    gone();
    expect(at.childElementCount).toBe(0);
  });

  it.each([
    ['{ not json', ['open Overdue|1', 'folded No date|1']],
    [{ scope: 'galaxy', kinds: ['bogus'], sort: 'x', hideDone: 'no', queryText: 7 }, ['open Overdue|1', 'folded No date|1']],
    [{ kinds: [], queryText: 'nothing', queryTags: ['x'] }, ['open Overdue|1', 'folded No date|1']],
    [{ scope: 'all', kinds: ['tag'], hideDone: false }, ['open No date|2']],
  ])('starts from what was stored, as far as it can be used: %o', async (prefs, expected) => {
    await start({ home: { 'a.md': '- [ ] a 📅 2026-01-01\n- [x] b\nc #task' }, work: { 'a.md': 'd #task' } }, { prefs });
    expect(heads()).toEqual(expected);
  });

  it('opens from the command and from nowhere with the focus in its field', async () => {
    await start({ home: {} });
    drey.commands.get('tasks.open')!();
    expect(drey.pushes).toContain('reveal tasks');
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(drey.headerFocused).toBe(1);
  });
});

describe('the scope', () => {
  it('of the folder takes the notes folder in, of the workspace every vault', async () => {
    await start(
      { home: { 'a.md': '- [ ] a' }, work: { 'a.md': '- [ ] b' }, notes: { 'a.md': '- [ ] c' } },
      { vaults: [...TWO, { id: 'notes', name: 'Notes', active: false, notes: true }] },
    );
    expect(titles()).toEqual(['a', 'c']);
    query('', [], 'all', 'scope');
    expect(titles()).toEqual(['a', 'c', 'b']);
    expect(stored()['scope']).toBe('all');
  });

  it('of the note reads the text of its tab, in its order', async () => {
    await start(
      { home: { 'a.md': '- [ ] a' } },
      { prefs: { scope: 'document', sort: 'file' }, before: (d) => d.open('a.md', 'home', '- [ ] z 📅 2026-01-01\n- [ ] typed') },
    );
    expect([titles(), heads(), status()]).toEqual([['z', 'typed'], [], '2 open in this note']);
    drey.tabs[0]!.buffer = '- [ ] more';
    drey.say({ type: 'buffer-changed', path: 'a.md', vaultId: 'home', content: '- [ ] more' });
    await vi.waitFor(() => expect(titles()).toEqual(['more']));
    drey.active = null;
    drey.say({ type: 'active-changed', path: null, vaultId: null });
    expect(body.textContent).toBe('No matching tasks');
    drey.open('pic.png', 'home', '- [ ] no text', 'image');
    drey.say({ type: 'active-changed', path: 'pic.png', vaultId: 'home' });
    expect(body.textContent).toBe('No matching tasks');
  });

  it('takes an unsaved tab instead of its file, unless the index would not read that', async () => {
    const draft = (d: FakeDrey): void => {
      ['meta/patterns/m.md', 'prompts/r.md', 'templates/x.md', 'site.css', '.drafts/d.md', 'out/a.md'].forEach((path) =>
        d.open(path, 'home', `- [ ] ${path}`),
      );
      d.open('a.md', 'home', '- [ ] new');
      d.open('a.md', 'work', '- [ ] twin, unsaved');
      d.open('scratch.md', null, '- [ ] nowhere');
      d.open('pic.md', 'home', '- [ ] no text', 'image');
    };
    await start({ home: { 'a.md': '- [ ] old' }, work: { 'a.md': '- [ ] twin', 'b.md': '- [ ] saved' } }, { before: draft });
    await settle();
    expect(titles()).toEqual(['new']);
    query('', [], 'all');
    expect(titles()).toEqual(['new', 'twin, unsaved', 'saved']);
  });
});

describe('a list with gaps', () => {
  it('says that the index is being built or what it could not read, and claims no emptiness', async () => {
    let open = (): void => undefined;
    localStorage.setItem('drey.tasks', '{}');
    await start(
      { home: { 'a.md': '- [ ] a 📅 2026-10-10', 'b.md': '- [ ] b 📅 2026-10-10' } },
      { before: (d) => void ((d.unread = { home: ['locked'] }), (d.gate = new Promise((resolve) => (open = resolve)))) },
    );
    expect(body.textContent).toBe('The index is still being built.');
    query('', [], 'file');
    expect(body.textContent).toBe('No matching tasks');
    expect(body.querySelector<HTMLElement>('.find-foot')!.hidden).toBe(true);
    query('');
    drey.saved({ vaultId: 'home', path: 'a.md', content: '- [ ] a 📅 2026-10-10' });
    await settle();
    expect(titles()).toEqual(['a']);
    expect(drey.notified).toEqual([]);
    open();
    await settle();
    await settle();
    expect(titles()).toEqual(['a', 'b']);
    expect(body.querySelector('.find-foot')!.textContent).toBe('Could not be read: Home/locked.');
    query('nothing');
    expect(body.textContent).toBe('Could not be read: Home/locked.');
    expect(drey.notified.map((digest) => digest.body)).toEqual(['2 tasks due today']);
  });

  it('names what is missing only for the vaults in its scope', async () => {
    await start({ home: {}, work: {} }, { vaults: [TWO[0]!], before: (d) => (d.unread = { home: ['x'] }) });
    drey.vaults = [
      { ...TWO[0]!, active: false },
      { ...TWO[1]!, active: true },
    ];
    drey.change({ kind: 'refresh', vaultId: 'home' });
    await settle();
    expect(body.textContent).toBe('No matching tasks');
    query('', [], 'all');
    expect(body.textContent).toBe('Could not be read: Home/x.');
  });

  it('is empty when the main half does not answer', async () => {
    await start({ home: { 'a.md': '- [ ] a' } });
    drey.handlers.set('list', () => Promise.reject(new Error('no answer')));
    drey.change({ kind: 'refresh', vaultId: 'home' });
    await settle();
    expect(body.textContent).toBe('No matching tasks');
  });
});

describe('a change from the list', () => {
  const NOTE = '- [ ] a 📅 2026-10-09 ⏫';
  const click = async (selector: string): Promise<void> => {
    body.querySelector<HTMLElement>(selector)!.click();
    await settle();
  };

  it('goes to the file of a closed note', async () => {
    await start({ home: { 'a.md': NOTE } }, { prefs: { hideDone: false }, before: (d) => d.open('a.md', 'work', NOTE) });
    await click('.find-task-box');
    expect(drey.files['home']!['a.md']).toBe('- [x] a 📅 2026-10-09 ⏫ ✅ 2026-10-10');
    expect(row('a').className).toBe('find-task done');
    await click('.find-badge.overdue');
    expect(drey.picks[0]).toMatchObject({ value: '2026-10-09', anchor: { left: 0, top: 0, above: 0 } });
    drey.picks[0]!.onCommit('2026-12-24');
    await settle();
    await click('.find-badge.prio-high');
    [...document.querySelectorAll<HTMLElement>('.tasks-prio-picker button')].at(-1)!.click();
    await settle();
    expect(drey.files['home']!['a.md']).toBe('- [x] a ✅ 2026-10-10 📅 2026-12-24');
    await click('.find-task-box');
    expect(drey.files['home']!['a.md']).toBe('- [ ] a 📅 2026-12-24');
    expect([drey.tabs[0]!.buffer, drey.toasts]).toEqual([NOTE, []]);
  });

  it('goes into the open tab of its own vault, with what is unsaved there, and saves it', async () => {
    await start(
      { home: { 'a.md': NOTE }, work: { 'a.md': NOTE } },
      { before: (d) => (d.open('a.md', 'work'), d.open('a.md', 'home', `${NOTE}\nunsaved`)) },
    );
    await click('.find-task-box');
    expect(drey.files['home']!['a.md']).toBe('- [x] a 📅 2026-10-09 ⏫ ✅ 2026-10-10\nunsaved');
    expect([drey.tabs[0]!.buffer, drey.files['work']!['a.md'], drey.toasts]).toEqual([NOTE, NOTE, []]);
  });

  it('reaches a tab that belongs to no vault', async () => {
    await start(
      { home: {} },
      { prefs: { scope: 'document' }, before: (d) => ((d.onSave = (tab) => (tab.saved = tab.buffer)), d.open('s.md', null, '- [ ] a')) },
    );
    await click('.find-task-box');
    expect([drey.tabs[0]!.saved, drey.toasts]).toEqual(['- [x] a ✅ 2026-10-10', []]);
  });

  const REFUSED = 'Task not changed: a.md has changed in the meantime.';
  it.each<[string, string, (d: FakeDrey) => void]>([
    [
      'the tab was not saved',
      'Task changed in the open tab, but a.md was not saved.',
      (d) => ((d.onSave = () => undefined), d.open('a.md')),
    ],
    ['the version on disk was taken', REFUSED, (d) => ((d.onSave = (tab) => (tab.buffer = tab.saved)), d.open('a.md'))],
    ['the task is gone from the tab', REFUSED, (d) => (d.open('a.md').buffer = '')],
    ['the task is gone from the file', REFUSED, (d) => (d.files['home']!['a.md'] = '')],
    ['the tab is no text', REFUSED, (d) => ((d.files['home']!['a.md'] = ''), d.open('a.md', 'home', NOTE, 'image'))],
    ['the main half does not answer', REFUSED, (d) => d.handlers.set('change', () => Promise.reject(new Error('no answer')))],
  ])('says so when %s, and reads the list again', async (_why, says, happens) => {
    await start({ home: { 'a.md': NOTE } });
    happens(drey);
    const list = vi.fn(drey.handlers.get('list')!);
    drey.handlers.set('list', list);
    await click('.find-task-box');
    expect(drey.toasts).toEqual([says]);
    expect(list).toHaveBeenCalled();
  });
});

describe('the daily reminder', () => {
  const day = async (date: Date): Promise<void> => {
    vi.setSystemTime(date);
    drey.say({ type: 'dirty-changed', path: 'a.md', vaultId: 'home', dirty: false });
    await settle();
  };
  const told = (): string[] => drey.notified.map(({ title, body: says, tag }) => `${tag}: ${title}: ${says}`);

  it.each([
    ['- [ ] a 📅 2026-10-10\n- [ ] b 📅 2026-10-10\n- [ ] c 📅 2026-10-09', ['tasks-due: Tasks due today: 2 due today, 1 overdue']],
    ['- [ ] a 📅 2026-10-10', ['tasks-due: Tasks due today: 1 task due today']],
    ['- [ ] a 📅 2026-10-10\n#task b 📅 2026-10-10', ['tasks-due: Tasks due today: 2 tasks due today']],
    ['- [ ] a 📅 2026-10-09', ['tasks-due: Overdue tasks: 1 task is overdue']],
    ['- [ ] a 📅 2026-10-09\n- [ ] b 📅 2026-01-01', ['tasks-due: Overdue tasks: 2 tasks are overdue']],
    ['- [x] a 📅 2026-10-09\n- [ ] b 📅 2026-10-11\n- [ ] c', []],
  ])('counts the open tasks: %s', async (note, expected) => {
    await start({ home: { 'a.md': note } });
    expect(told()).toEqual(expected);
    expect(drey.settings.get('remindersLastDay')).toBe(expected.length === 0 ? undefined : '2026-10-10');
  });

  it('counts all vaults as they stand in the files, comes once a day and opens the panel', async () => {
    await start(
      { home: { 'a.md': '- [ ] a 📅 2026-10-10' }, work: { 'a.md': '- [ ] b 📅 2026-10-10' } },
      { before: (d) => d.open('a.md', 'home', '- [ ] a 📅 2026-10-10\n- [ ] unsaved 📅 2026-10-10') },
    );
    await day(new Date(2026, 9, 10, 23));
    expect(told()).toEqual(['tasks-due: Tasks due today: 2 tasks due today']);
    drey.notified[0]!.onClick!();
    expect(drey.pushes).toContain('reveal tasks');
    await day(new Date(2026, 9, 11, 1));
    expect(told().slice(1)).toEqual(['tasks-due: Overdue tasks: 2 tasks are overdue']);
  });

  it('comes once from many saves at a time', async () => {
    await start({ home: { 'a.md': '- [ ] a 📅 2026-10-11' } });
    vi.setSystemTime(new Date(2026, 9, 11));
    [1, 2, 3].forEach(() => drey.say({ type: 'dirty-changed', path: 'a.md', vaultId: 'home', dirty: false }));
    await settle();
    expect(drey.notified).toHaveLength(1);
  });

  it('does not use up a day on which nothing is due', async () => {
    await start({ home: { 'a.md': '- [ ] a 📅 2026-10-11' } });
    await day(new Date(2026, 9, 11));
    expect(drey.notified).toHaveLength(1);
  });

  it('looks once a minute while Drey runs, and no longer than that', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: new Date(2026, 9, 10, 23, 59, 30) });
    await start({ home: { 'a.md': '- [ ] a 📅 2026-10-11' } });
    vi.advanceTimersByTime(59_999);
    await settle();
    expect(drey.notified).toHaveLength(0);
    vi.advanceTimersByTime(1);
    await settle();
    expect(drey.notified).toHaveLength(1);
    drey.end();
    vi.setSystemTime(new Date(2026, 9, 12));
    vi.advanceTimersByTime(300_000);
    await settle();
    expect(drey.notified).toHaveLength(1);
  });

  it('stays silent when it came today already or is switched off, and has its switch in Settings', async () => {
    await start({ home: { 'a.md': '- [ ] a 📅 2026-10-10' } }, { before: (d) => d.settings.set('remindersEnabled', false) });
    expect([drey.notified, drey.settings.has('remindersLastDay')]).toEqual([[], false]);
    const label = 'Due-date reminders';
    expect(drey.page).toMatchObject({
      id: 'tasks',
      label: 'Tasks',
      hint: label,
      entries: [{ key: 'tasks.reminders', label, description: 'Once a day, a notification counts the open tasks due today or overdue.' }],
    });
    const gone = drey.page.mount(body);
    await settle();
    const box = body.querySelector<HTMLInputElement>('section input')!;
    expect([box.title, box.checked]).toEqual([label, false]);
    box.click();
    expect(drey.settings.get('remindersEnabled')).toBe(true);
    gone();
    expect(body.querySelector('section')).toBeNull();
    drey.settings.set('remindersLastDay', '2026-10-10');
    await day(new Date(2026, 9, 10, 13));
    expect(drey.notified).toEqual([]);
  });
});

describe('a reminder at a time', () => {
  const NOTE = '# Car\n- [ ] Call the garage ⏰ 2026-10-10 17:00';
  const at = async (hour: number, minute = 0, date = 10): Promise<void> => {
    vi.setSystemTime(new Date(2026, 9, date, hour, minute));
    drey.change({ kind: 'refresh', vaultId: 'home' });
    await settle();
  };
  const told = (): string[] => drey.notified.map(({ title, body: says }) => `${title}: ${says}`);

  /** Ends the window and starts it anew over the same notes and settings. */
  const restart = async (now: Date): Promise<void> => {
    const { files, settings } = drey;
    drey.end();
    vi.setSystemTime(now);
    await start(files, { before: (d) => settings.forEach((value, key) => d.settings.set(key, value)) });
  };

  it('comes at its time, once, and opens the line where it stands by then', async () => {
    await start({ home: { 'car.md': NOTE } });
    await at(16, 59);
    expect(told()).toEqual([]);
    await at(17);
    expect(told()).toEqual(['Call the garage: 17:00']);
    drey.files['home']!['car.md'] = `Moved down\n${NOTE}`;
    await at(17, 1);
    drey.notified[0]!.onClick!();
    expect(drey.opened).toEqual([['car.md', 3, { vaultId: 'home' }]]);
    drey.files['home']!['car.md'] = NOTE.replace('garage', 'new garage');
    await at(18);
    await restart(new Date(2026, 9, 10, 19));
    expect(told()).toEqual([]);
  });

  it('looks at the very time, not only once a minute', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: new Date(2026, 9, 10, 16, 59, 20) });
    await start({ home: { 'car.md': NOTE } });
    vi.advanceTimersByTime(40_000);
    await settle();
    expect(told()).toEqual(['Call the garage: 17:00']);
  });

  it('comes at the next start with its time when Drey was closed, once', async () => {
    await start({ home: { 'car.md': NOTE } });
    await restart(new Date(2026, 9, 10, 20));
    expect(told()).toEqual(['Call the garage: Was due 17:00']);
    await restart(new Date(2026, 9, 11, 8));
    expect(told()).toEqual(['Overdue tasks: 1 task is overdue']);
  });

  it('names the day when it was missed on another one', async () => {
    await start({ home: { 'car.md': NOTE } });
    await restart(new Date(2026, 9, 11, 8));
    expect(told()).toContain('Call the garage: Was due Oct 10 17:00');
  });

  it('comes again for a new time, and not for a task that is done', async () => {
    await start({ home: { 'car.md': NOTE } });
    await at(17);
    drey.files['home']!['car.md'] = NOTE.replace('17:00', '18:00');
    await at(18);
    expect(told()).toEqual(['Call the garage: 17:00', 'Call the garage: 18:00']);
    drey.files['home']!['car.md'] = NOTE.replace('[ ]', '[x]').replace('17:00', '19:00');
    await at(19);
    expect(told()).toHaveLength(2);
  });

  it('is silent about what was past when a vault is first seen', async () => {
    await start({ home: { 'old.md': '- [ ] Old ⏰ 2025-01-01 09:00\n- [ ] Soon ⏰ 2026-10-10 13:00' } });
    await at(13);
    expect(told().filter((one) => !one.startsWith('Overdue'))).toEqual(['Soon: 13:00']);
  });

  it('shows its time in the row, and moves to another day at the same time', async () => {
    await start({ home: { 'car.md': NOTE } });
    const badge = row('Call').querySelector<HTMLElement>('.find-badge')!;
    expect([badge.className, badge.textContent, badge.querySelector('i')!.id]).toEqual(['find-badge today', 'Today 17:00', 'icon-bell']);
    expect(row('Call').querySelectorAll('.find-badge')).toHaveLength(1);
    badge.click();
    drey.picks[0]!.onCommit('2026-10-12');
    await settle();
    expect(drey.files['home']!['car.md']).toBe(NOTE.replace('10-10', '10-12'));
  });
});
