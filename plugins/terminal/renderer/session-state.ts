import type { PaneNode, SplitDirection } from './pane-tree';

/**
 * What the Terminal panel keeps across a restart (req-601c,
 * owner decision 5): the tabs, each tab's pane layout and each pane's
 * profile and folder — never what the screen showed. Stored in the plugin's
 * device config (`userData`), never in a vault. Pure.
 */
export interface SavedLeaf {
  readonly profileId: string;
  readonly cwd: string;
  /** The owner chose this very folder (`PaneState.here`). */
  readonly here?: true;
  /** The terminal the pane shows: only in the layout a switch of the workspace hands over, never in the config. */
  readonly sessionId?: string;
}

export type SavedPane =
  | ({ readonly kind: 'leaf' } & SavedLeaf)
  | { readonly kind: 'split'; readonly direction: SplitDirection; readonly ratio: number; readonly first: SavedPane; readonly second: SavedPane };

export interface SavedSession {
  readonly tabs: readonly SavedPane[];
  /** Index of the tab that was active. */
  readonly active: number;
}

const MAX_TABS = 20;
const MAX_DEPTH = 6;

/** A tab's pane tree → its saved form; `pane` gives each leaf's profile and folder. */
export function savePane(node: PaneNode, pane: (id: string) => SavedLeaf | undefined): SavedPane | null {
  if (node.kind === 'leaf') {
    const found = pane(node.id);
    return found === undefined ? null : { kind: 'leaf', profileId: found.profileId, cwd: found.cwd, ...(found.here === true ? { here: true } : {}), ...(found.sessionId === undefined ? {} : { sessionId: found.sessionId }) };
  }
  const first = savePane(node.first, pane);
  const second = savePane(node.second, pane);
  if (first === null || second === null) {
    return first ?? second;
  }
  return { kind: 'split', direction: node.direction, ratio: node.ratio, first, second };
}

function readPane(raw: unknown, depth: number): SavedPane | null {
  if (raw === null || typeof raw !== 'object' || depth > MAX_DEPTH) {
    return null;
  }
  const value = raw as Record<string, unknown>;
  if (value['kind'] === 'leaf') {
    const { profileId, cwd, here, sessionId } = value;
    return typeof profileId === 'string' && profileId !== '' && typeof cwd === 'string' && cwd !== ''
      ? { kind: 'leaf', profileId, cwd, ...(here === true ? { here } : {}), ...(typeof sessionId === 'string' ? { sessionId } : {}) }
      : null;
  }
  if (value['kind'] !== 'split' || (value['direction'] !== 'right' && value['direction'] !== 'down')) {
    return null;
  }
  const ratio = typeof value['ratio'] === 'number' && value['ratio'] > 0.05 && value['ratio'] < 0.95 ? value['ratio'] : 0.5;
  const first = readPane(value['first'], depth + 1);
  const second = readPane(value['second'], depth + 1);
  if (first === null || second === null) {
    return first ?? second;
  }
  return { kind: 'split', direction: value['direction'], ratio, first, second };
}

/** Untrusted config → a session; anything malformed is dropped, an empty session is null. */
export function readSession(raw: unknown): SavedSession | null {
  if (raw === null || typeof raw !== 'object') {
    return null;
  }
  const value = raw as Record<string, unknown>;
  const tabs = Array.isArray(value['tabs']) ? value['tabs'].slice(0, MAX_TABS).flatMap((tab) => readPane(tab, 0) ?? []) : [];
  if (tabs.length === 0) {
    return null;
  }
  const active = typeof value['active'] === 'number' && Number.isInteger(value['active']) ? value['active'] : 0;
  return { tabs, active: Math.min(Math.max(0, active), tabs.length - 1) };
}

/** The leaves of a saved tab, first to last. */
export function savedLeaves(pane: SavedPane): SavedLeaf[] {
  return pane.kind === 'leaf' ? [{ profileId: pane.profileId, cwd: pane.cwd, ...(pane.here === true ? { here: true } : {}), ...(pane.sessionId === undefined ? {} : { sessionId: pane.sessionId }) }] : [...savedLeaves(pane.first), ...savedLeaves(pane.second)];
}

/** A saved tab without the leaves `keep` refuses (a profile that is gone); null when none is left. */
export function prunePane(pane: SavedPane, keep: (leaf: { profileId: string }) => boolean): SavedPane | null {
  if (pane.kind === 'leaf') {
    return keep(pane) ? pane : null;
  }
  const first = prunePane(pane.first, keep);
  const second = prunePane(pane.second, keep);
  if (first === null || second === null) {
    return first ?? second;
  }
  return { ...pane, first, second };
}
