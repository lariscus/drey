import { SESSION_KEY, copiesNamedOutside } from './shared-layout';

/** What is read here of a stored session (`session-snapshot.ts`), and all of it that this changes. */
interface StoredPane {
  readonly tabs: readonly string[];
  readonly active: string | null;
}
interface StoredLayout {
  readonly panes: Readonly<Record<string, StoredPane>>;
  readonly focusedId: string;
}
interface StoredTab {
  readonly vaultId: string | null;
  readonly path: string;
  readonly backupId?: string;
}
interface Stored {
  readonly version: 2;
  readonly tabs: readonly StoredTab[];
  readonly layout: StoredLayout;
  readonly views?: Readonly<Record<string, StoredLayout>>;
}

const keyOf = (tab: StoredTab): string => (tab.vaultId === null ? tab.path : `${tab.vaultId}::${tab.path}`);
const keyFor = (id: string | null): string => (id === null ? SESSION_KEY : `${SESSION_KEY}:${id}`);
const shows = (layout: StoredLayout, key: string): boolean => Object.values(layout.panes).some((pane) => pane.tabs.includes(key));

/** The stored session under `key`: null when there is none; undefined when it is damaged or older, and stays as it is. */
function read(key: string): Stored | null | undefined {
  const raw = localStorage.getItem(key);
  if (raw === null || raw === '') {
    return null;
  }
  try {
    const stored = JSON.parse(raw) as Partial<Stored> | null;
    const layouts = [stored?.layout, ...Object.values(stored?.views ?? {})];
    const isWhole = stored?.version === 2 && Array.isArray(stored.tabs) && layouts.every((layout) => layout?.panes !== undefined && Object.values(layout.panes).every((pane) => Array.isArray(pane.tabs)));
    return isWhole ? (stored as Stored) : undefined;
  } catch {
    return undefined;
  }
}

/** The layout with `keys` after the tabs of its focused pane, those it shows already left where they are. */
function withTabs(layout: StoredLayout, keys: readonly string[]): StoredLayout {
  const id = layout.panes[layout.focusedId] === undefined ? Object.keys(layout.panes)[0] : layout.focusedId;
  const added = keys.filter((key) => !shows(layout, key));
  if (id === undefined || added.length === 0) {
    return layout;
  }
  const pane = layout.panes[id]!;
  return { ...layout, panes: { ...layout.panes, [id]: { ...pane, tabs: [...pane.tabs, ...added], active: pane.active ?? added[0]! } } };
}

/** Text typed while the list of workspaces could not be read goes along to the one that is open once it can: no other window shows it. One that another workspace names is that one's. */
export function carryUnfiledTexts(from: string | null, to: string | null): void {
  const elsewhere = copiesNamedOutside(keyFor(from), keyFor(to));
  carryTabs(from, to, (tab) => tab.vaultId === null && tab.backupId !== undefined && !elsewhere.has(tab.backupId));
}

/**
 * The open tabs of the notes folder go along to the project the window starts over on, with their unsaved text
 * (ADR-0149): they leave the stored session of `from` and join that of `to`. One closed meanwhile does not come back
 * with `to`, except with a text of its own that nobody was given back. Where both hold a text, both come back: the
 * session gives the second one a tab of its own.
 */
export function carryNotesTabs(from: string | null, to: string | null, notesVault: string): void {
  carryTabs(from, to, (tab) => tab.vaultId === notesVault);
}

function carryTabs(from: string | null, to: string | null, isNote: (tab: StoredTab) => boolean): void {
  const source = read(keyFor(from));
  const target = read(keyFor(to));
  if (from === to || source === null || source === undefined || target === undefined) {
    return;
  }
  const kept = (target?.tabs ?? []).filter((tab) => isNote(tab) && tab.backupId !== undefined);
  const notes = source.tabs.filter(isNote).map((tab) => ({ ...kept.find((one) => tab.backupId === undefined && keyOf(one) === keyOf(tab)), ...tab }));
  const carried = new Set(notes.map((tab) => tab.backupId).filter((id) => id !== undefined));
  const own = (target?.tabs ?? []).filter((tab) => !isNote(tab));
  // After the carried ones: of two texts for one note, the one just typed keeps its tab.
  const left = kept.filter((tab) => tab.backupId !== undefined && !carried.has(tab.backupId));
  if (notes.length === 0 && own.length + left.length === (target?.tabs.length ?? 0)) {
    return;
  }
  try {
    localStorage.setItem(keyFor(to), JSON.stringify(joined(source, target, notes, [...own, ...notes, ...left])));
    // What `from` shows keeps the places: a tab that is open when the window comes back stands where it stood.
    localStorage.setItem(keyFor(from), JSON.stringify({ ...source, tabs: source.tabs.filter((tab) => !isNote(tab)) }));
  } catch {
    // Storage full: the tabs stay with the project they were opened in.
  }
}

function joined(source: Stored, target: Stored | null, notes: readonly StoredTab[], tabs: readonly StoredTab[]): Stored {
  const keys = notes.map(keyOf);
  if (target === null) {
    const front = Object.values(source.layout.panes).map((pane) => pane.active).find((key) => key !== null && keys.includes(key));
    const layout = { root: { kind: 'leaf', paneId: 'p1' }, panes: { p1: { id: 'p1', tabs: keys, active: front ?? keys[0] ?? null } }, focusedId: 'p1' };
    return { version: 2, tabs: notes, layout };
  }
  // A tab stands in the views it stood in; a view the target does not know leaves it to Notes.
  const views = Object.entries(target.views ?? {}).map(([id, layout]) => [id, withTabs(layout, keys.filter((key) => shows(source.views?.[id] ?? { panes: {}, focusedId: '' }, key)))] as const);
  const placed = keys.filter((key) => views.some(([, layout]) => shows(layout, key)));
  const layout = withTabs(target.layout, keys.filter((key) => shows(source.layout, key) || !placed.includes(key)));
  return { ...target, tabs, layout, ...(target.views === undefined ? {} : { views: Object.fromEntries(views) }) };
}
