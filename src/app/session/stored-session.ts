import type { PaneLayoutSnapshot } from '../panes';
import { externalDocKey } from '../../../shared/external-open';
import { COMMENTS_BACKUP_ID } from '../services/comments-backup-id';
import { docKey } from '../services/open-doc';
import { isExternalTab, type SessionSnapshot, type SessionTab } from './session-snapshot';

/** A stored list of open tabs as it can be used. */
export interface StoredSession {
  readonly tabs: SessionTab[];
  readonly layout: PaneLayoutSnapshot;
  readonly views: Record<string, PaneLayoutSnapshot>;
  /** False when the list was damaged or of another version: `tabs` is what could be read of it. */
  readonly whole: boolean;
}

interface ActiveVault {
  readonly id: string | null;
  readonly path: string | null;
}

type Fields = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);

/** A view without tabs. */
export const EMPTY_LAYOUT: PaneLayoutSnapshot = flatLayout([]);

function flatLayout(tabs: string[]): PaneLayoutSnapshot {
  return { root: { kind: 'leaf', paneId: 'p1' }, panes: { p1: { id: 'p1', tabs, active: tabs[0] ?? null } }, focusedId: 'p1' };
}

function isNode(value: unknown): boolean {
  return isRecord(value) && (value['kind'] === 'leaf' ? typeof value['paneId'] === 'string' : Array.isArray(value['children']) && value['children'].every(isNode));
}

function isLayout(value: unknown): value is PaneLayoutSnapshot {
  const isPane = (pane: unknown): boolean => isRecord(pane) && Array.isArray(pane['tabs']) && pane['tabs'].every((tab) => typeof tab === 'string');
  return isRecord(value) && isNode(value['root']) && isRecord(value['panes']) && Object.values(value['panes']).every(isPane);
}

/** The key a tab's document opens under. */
export function keyOf(tab: SessionTab): string {
  return isExternalTab(tab) ? externalDocKey(tab.path) : docKey(tab.vaultId, tab.path);
}

/** Every copy of unsaved text a stored list names, damaged or not. */
export function backupsNamedIn(raw: string): string[] {
  return [...new Set([...raw.matchAll(/"backupId"\s*:\s*"([^"\\]+)"/g)].map((found) => found[1]!))];
}

/**
 * Reads a stored list; null when there is none or it names no tab. Of one that is not whole every tab that reads comes
 * back, and every unsaved text it names: under its tab, or untitled when nothing says whose it was. `unnamed` are
 * texts no list names; they come back untitled with a list that is not whole.
 */
export function readStoredSession(raw: string | null, active: ActiveVault, unnamed: readonly string[] = []): StoredSession | null {
  if (raw === null || raw === '') {
    return null;
  }
  const parsed = parse(raw);
  if (isRecord(parsed) && Array.isArray(parsed['tabs'])) {
    if (parsed['tabs'].length === 0) {
      return null;
    }
    const current = parsed['version'] === 1 ? fromFirstVersion(parsed, active) : parsed;
    if (current !== null && current['version'] === 2 && isLayout(current['layout']) && hasWholeViews(current)) {
      const stored = current['tabs'] as unknown[];
      const tabs = readable(stored);
      if (tabs.length === stored.length) {
        return { tabs, layout: current['layout'], views: viewsOf(current), whole: true };
      }
    }
  }
  return salvage(raw, parsed, unnamed);
}

const readable = (stored: readonly unknown[]): SessionTab[] => stored.map(tabOf).filter((tab) => tab !== null);

/** Whether the list was cut off or overwritten: it may have named texts it does not name any more. */
export const isBrokenList = (raw: string | null): raw is string => raw !== null && raw !== '' && !isRecord(parse(raw));

function parse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

const hasWholeViews = (parsed: Fields): boolean => parsed['views'] === undefined || (isRecord(parsed['views']) && Object.values(parsed['views']).every(isLayout));

function viewsOf(parsed: Fields): Record<string, PaneLayoutSnapshot> {
  const views = isRecord(parsed['views']) ? parsed['views'] : {};
  return Object.fromEntries(Object.entries(views).filter((entry): entry is [string, PaneLayoutSnapshot] => isLayout(entry[1])));
}

const FILE_KINDS: readonly unknown[] = ['text', 'image', 'pdf'];

/** One stored tab, or null when it does not read as one: a file's has to say which vault it is in, or that it is in none. */
function tabOf(value: unknown): SessionTab | null {
  if (!isRecord(value) || typeof value['path'] !== 'string' || typeof value['kind'] !== 'string') {
    return null;
  }
  const { vaultId } = value;
  const placed = vaultId === null || typeof vaultId === 'string' || (vaultId === undefined && !FILE_KINDS.includes(value['kind']));
  return placed ? ({ ...value, vaultId: vaultId ?? null } as SessionTab) : null;
}

/** The tabs of a list that is no JSON any more; a text tab holds no braces but its own. */
const looseTabs = (raw: string): unknown[] => (raw.match(/\{[^{}]*\}/g) ?? []).map(parse);

function salvage(raw: string, parsed: unknown, unnamed: readonly string[]): StoredSession {
  const fields = isRecord(parsed) ? parsed : {};
  const tabs = readable(Array.isArray(fields['tabs']) ? fields['tabs'] : looseTabs(raw));
  const found = new Set(tabs.map((tab) => ('backupId' in tab ? tab.backupId : undefined)));
  const nameless = [...new Set([...backupsNamedIn(raw), ...unnamed])].filter((id) => !found.has(id));
  const all = [...tabs, ...untitledTabs(nameless)];
  const layout = isLayout(fields['layout']) ? fields['layout'] : flatLayout(all.map(keyOf));
  return { tabs: all, layout, views: viewsOf(fields), whole: false };
}

/** A tab for each unsaved text nothing is known of but its copy. */
function untitledTabs(backupIds: readonly string[]): SessionTab[] {
  return backupIds.map((backupId, index) => ({ vaultId: null, path: `recovered-${index + 1}.md`, kind: 'text', onDisk: false, backupId }));
}

/**
 * A list of the first version: one global vault, whose files' paths are not marked. It reads while that vault is the
 * active one; its scratch tabs and doc kinds were without a vault even then. Can go one release after ADR-0051 ships.
 */
function fromFirstVersion(parsed: Fields, active: ActiveVault): Fields | null {
  const { id } = active;
  const { layout } = parsed;
  const tabs = (parsed['tabs'] as unknown[]).filter(isRecord);
  if (id === null || parsed['vault'] !== active.path || !isLayout(layout)) {
    return null;
  }
  const isScratch = (tab: Fields): boolean => tab['kind'] === 'text' && tab['onDisk'] === false;
  const scratch = new Set(tabs.filter(isScratch).map((tab) => tab['path']));
  const rekey = (path: string): string => (scratch.has(path) ? path : docKey(id, path));
  const panes = Object.entries(layout.panes).map(([key, pane]) => [key, { ...pane, tabs: pane.tabs.map(rekey), active: pane.active === null ? null : rekey(pane.active) }]);
  return {
    version: 2,
    tabs: tabs.map((tab) => ({ ...tab, vaultId: isScratch(tab) ? null : id })),
    layout: { ...layout, panes: Object.fromEntries(panes) as SessionSnapshot['layout']['panes'] },
  };
}

const COPY = '.unread-';

/** Keeps a list that did not read whole beside the new one, under `<key>.unread-<time>`. */
export function keepUnreadList(key: string, raw: string): void {
  try {
    localStorage.setItem(`${key}${COPY}${new Date().toISOString()}`, raw);
  } catch {
    // Storage full: what could be read is in the next list, and no backup it names is deleted.
  }
}

/** The copies of unsaved text no stored list names, this one's excepted. */
export function unnamedBackups(ids: readonly string[], except: string): string[] {
  const lists = Object.keys(localStorage)
    .filter((key) => key.startsWith('drey.session') && key !== except)
    .map((key) => localStorage.getItem(key) ?? '')
    .join('\n');
  return ids.filter((id) => id !== COMMENTS_BACKUP_ID && !lists.includes(id));
}
