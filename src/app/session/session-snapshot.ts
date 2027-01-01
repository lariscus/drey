import type { EditorViewMode } from '../editor/editor-prefs.service';
import type { PaneLayoutSnapshot } from '../panes';

/**
 * One persisted open tab. `vaultId` is the tab's vault (ADR-0051; null for
 * vault-less docs -- a scratch tab or a registered doc kind, whose `path`
 * IS its synthetic key). The `text` / `image` members are the base kinds
 * (a text tab with nothing on disk to reload from -- a never-saved scratch
 * buffer, or unsaved edits to a real file -- carries a `backupId`, the name
 * of its content file under `<userData>/session-backups/`, ADR-0043). Any
 * other kind is a registered doc kind (ADR-0044): its owner's
 * `serialize`/`restore` answer the payload, and a kind that is not
 * registered at restore time closes silently -- as is a tab whose vault is
 * no longer registered, unless it has unsaved text ({@link TextTab}). A never-saved draft of a vault file carries `dirty`:
 * false when its buffer was the untouched template, so it comes back clean
 * and never raises the exit prompt (absent reads as dirty).
 */
export type SessionTab =
  | TextTab
  | { vaultId: string | null; path: string; kind: 'image'; pinned?: boolean }
  | { vaultId: string | null; path: string; kind: 'pdf'; pinned?: boolean }
  | ExternalTab
  | { vaultId: null; path: string; kind: string; data: unknown };

/**
 * A file outside every vault, `path` absolute: one a plugin's document route claims (D-328: a ticket of a store
 * checkout), which main reads in any run, or one with unsaved text (`backupId`), whose path main keeps beside the text.
 */
export type ExternalTab = { vaultId: null; path: string; kind: 'external'; viewMode?: EditorViewMode; backupId?: string; name?: string };

/** A text tab; with unsaved text (`backupId`) it is kept for the next start when it cannot come back at this one. */
export type TextTab = {
  vaultId: string | null;
  path: string;
  kind: 'text';
  onDisk: boolean;
  /** How the tab showed its text; absent in a list written before this was kept, then it opens in the default mode. */
  viewMode?: EditorViewMode;
  backupId?: string;
  pinned?: boolean;
  dirty?: boolean;
  /** What a plugin called the document, where that is not its file name: at the start the plugin may not know it yet. */
  name?: string;
};

export interface SessionSnapshot {
  version: 2;
  savedAt: number;
  /** The Notes view's layout -- what a snapshot without views already was. */
  layout: PaneLayoutSnapshot;
  tabs: SessionTab[];
  /**
   * Every other view's layout by view id (ADR-0089), additive: a snapshot
   * without it restores into Notes. The tab list above is the union over
   * all views; each layout names the tabs its view shows.
   */
  views?: Record<string, PaneLayoutSnapshot>;
}

export function isTextTab(tab: SessionTab): tab is TextTab {
  return tab.kind === 'text' && !('data' in tab);
}

export function isExternalTab(tab: SessionTab): tab is ExternalTab {
  return tab.kind === 'external' && !('data' in tab);
}
