import { carryNotesTabs, carryUnfiledTexts } from './notes-tabs';

interface Tab {
  readonly vaultId: string | null;
  readonly path: string;
  readonly kind: string;
  readonly backupId?: string;
}

const text = (vaultId: string, path: string, backupId?: string): Tab => ({ vaultId, path, kind: 'text', ...(backupId === undefined ? {} : { backupId }) });
const layoutOf = (tabs: readonly string[], active: string | null = tabs[0] ?? null) => ({ root: { kind: 'leaf', paneId: 'p1' }, panes: { p1: { id: 'p1', tabs, active } }, focusedId: 'p1' });
const keys = (tabs: readonly Tab[]): string[] => tabs.map((tab) => `${tab.vaultId}::${tab.path}`);
const store = (id: string, tabs: readonly Tab[], active?: string): void =>
  localStorage.setItem(`drey.session:${id}`, JSON.stringify({ version: 2, savedAt: 1, tabs, layout: layoutOf(keys(tabs), active) }));
const stored = (id: string) => JSON.parse(localStorage.getItem(`drey.session:${id}`)!) as { tabs: Tab[]; layout: ReturnType<typeof layoutOf>; views?: Record<string, ReturnType<typeof layoutOf>> };

describe('text typed while the list of workspaces could not be read', () => {
  beforeEach(() => localStorage.clear());

  it('goes along to the workspace that opens, beside the text it has; everything else stays', () => {
    const untitled = (backupId: string): Tab => ({ vaultId: null, path: 'untitled.md', kind: 'text', backupId });
    const settings: Tab = { vaultId: null, path: 'settings://', kind: 'settings' };
    localStorage.setItem('drey.session', JSON.stringify({ version: 2, savedAt: 1, tabs: [text('v', 'a.md'), settings, untitled('typed')], layout: layoutOf(['untitled.md']) }));
    store('w', [text('v', 'plan.md'), untitled('older')]);
    carryUnfiledTexts(null, 'w');
    expect(stored('w').tabs).toEqual([text('v', 'plan.md'), untitled('typed'), untitled('older')]);
    expect((JSON.parse(localStorage.getItem('drey.session')!) as { tabs: Tab[] }).tabs).toEqual([text('v', 'a.md'), settings]);
  });
});

describe('the open tabs of the notes folder on a switch', () => {
  beforeEach(() => localStorage.clear());

  it('go along with their unsaved text, and the project’s own stay with it', () => {
    store('a', [text('va', 'plan.md'), text('n', 'today.md', 'copy-1')]);
    store('b', [text('vb', 'list.md')]);
    carryNotesTabs('a', 'b', 'n');
    expect(stored('b').tabs).toEqual([text('vb', 'list.md'), text('n', 'today.md', 'copy-1')]);
    expect(stored('b').layout.panes.p1).toMatchObject({ tabs: ['vb::list.md', 'n::today.md'], active: 'vb::list.md' });
    expect(keys(stored('a').tabs)).toEqual(['va::plan.md']);
  });

  it('are the first tabs of a project that was never open', () => {
    store('a', [text('va', 'plan.md'), text('n', 'one.md'), text('n', 'two.md')], 'n::two.md');
    carryNotesTabs('a', 'b', 'n');
    expect(keys(stored('b').tabs)).toEqual(['n::one.md', 'n::two.md']);
    expect(stored('b').layout.panes.p1.active).toBe('n::two.md');
  });

  it('do not come back from a project they were closed in elsewhere, except with a text nobody was given back', () => {
    store('a', [text('va', 'plan.md')]);
    store('b', [text('vb', 'list.md'), text('n', 'closed.md'), text('n', 'typed.md', 'copy-2')]);
    carryNotesTabs('a', 'b', 'n');
    expect(keys(stored('b').tabs)).toEqual(['vb::list.md', 'n::typed.md']);
  });

  it('keep the unsaved text the other project holds of the same note', () => {
    store('a', [text('n', 'today.md')]);
    store('b', [text('vb', 'list.md'), text('n', 'today.md', 'copy-b')]);
    carryNotesTabs('a', 'b', 'n');
    expect(stored('b').tabs).toEqual([text('vb', 'list.md'), text('n', 'today.md', 'copy-b')]);
  });

  it('keep both texts where both projects hold one, the one just typed in the note’s own tab', () => {
    store('a', [text('n', 'today.md', 'copy-a')]);
    store('b', [text('n', 'today.md', 'copy-b')]);
    carryNotesTabs('a', 'b', 'n');
    expect(stored('b').tabs).toEqual([text('n', 'today.md', 'copy-a'), text('n', 'today.md', 'copy-b')]);
    expect(stored('b').layout.panes.p1.tabs).toEqual(['n::today.md']);
  });

  it('keep the view they stood in', () => {
    const tabs = [text('n', 'today.md')];
    localStorage.setItem('drey.session:a', JSON.stringify({ version: 2, savedAt: 1, tabs, layout: layoutOf([]), views: { work: layoutOf(keys(tabs)) } }));
    localStorage.setItem('drey.session:b', JSON.stringify({ version: 2, savedAt: 1, tabs: [], layout: layoutOf([]), views: { work: layoutOf([]) } }));
    carryNotesTabs('a', 'b', 'n');
    expect(stored('b').views!['work']!.panes.p1.tabs).toEqual(['n::today.md']);
    expect(stored('b').layout.panes.p1.tabs).toEqual([]);
  });

  it('stay where they are when the other session does not read whole', () => {
    store('a', [text('n', 'today.md', 'copy-1')]);
    localStorage.setItem('drey.session:b', '{"tabs": [');
    carryNotesTabs('a', 'b', 'n');
    expect(localStorage.getItem('drey.session:b')).toBe('{"tabs": [');
    expect(stored('a').tabs).toEqual([text('n', 'today.md', 'copy-1')]);
  });
});
