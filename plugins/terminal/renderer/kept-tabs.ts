import { KEPT_NOTHING, type KeptTerminalsResult, type TerminalProfile } from '../shared/protocol';
import { readSession, savePane, savedLeaves, type SavedSession } from './session-state';
import type { PaneState, TerminalTabs } from './tab-model';

/** A pane to start; with a `sessionId` it takes that terminal back instead of starting a shell. */
export interface PaneStart {
  readonly pane: PaneState;
  readonly sessionId?: string | undefined;
}

/** The panel's tabs as they stand, each pane with the terminal it shows. */
export function layoutToKeep(tabs: TerminalTabs, sessionOf: (paneId: string) => string | null): SavedSession {
  const active = tabs.tabs.findIndex((tab) => tab === tabs.activeTab);
  const saved = tabs.tabs.flatMap(
    (tab) =>
      savePane(tab.root, (id) => {
        const pane = tabs.pane(id);
        const sessionId = sessionOf(id);
        return pane === undefined ? undefined : { profileId: pane.profileId, cwd: pane.cwd, ...(pane.here === true ? { here: true } : {}), ...(sessionId === null ? {} : { sessionId }) };
      }) ?? [],
  );
  return { tabs: saved, active: Math.max(0, active) };
}

/** Tells main the layout when it changed: nobody can ask a page that crashed. */
export class LayoutTeller {
  private told = JSON.stringify(KEPT_NOTHING);

  constructor(private readonly tell: (layout: SavedSession) => Promise<unknown>) {}

  /** `again`: also what main knows, for an answer that it has it. */
  async say(layout: SavedSession, again = false): Promise<void> {
    const text = JSON.stringify(layout);
    if (again || text !== this.told) {
      this.told = text;
      await this.tell(layout);
    }
  }
}

/** The tabs of the terminals that ran on, as they were; one that stands in no tab (a command of another plugin) gets its own. */
export function restoreKept(tabs: TerminalTabs, kept: KeptTerminalsResult, profiles: readonly TerminalProfile[]): PaneStart[] {
  const nameOf = (id: string): string => profiles.find((profile) => profile.id === id)?.name ?? id;
  const waiting = new Set(kept.sessions);
  const starts: PaneStart[] = [];
  const saved = readSession(kept);
  const tabIds: string[] = [];
  for (const tab of saved?.tabs ?? []) {
    const leaves = savedLeaves(tab);
    const panes = tabs.restoreTab(tab, (leaf) => ({ profileId: leaf.profileId, cwd: leaf.cwd, profileName: nameOf(leaf.profileId), ...(leaf.here === true ? { here: true } : {}) }));
    tabIds.push(tabs.activeTab!.id);
    panes.forEach((pane, index) => {
      const sessionId = leaves[index]?.sessionId;
      starts.push(sessionId !== undefined && waiting.delete(sessionId) ? { pane, sessionId } : { pane });
    });
  }
  const shown = profiles.filter((profile) => !profile.hidden);
  const fallback = shown.find((profile) => profile.isDefault) ?? shown[0];
  for (const sessionId of waiting) {
    starts.push({ pane: tabs.addTab({ profileId: fallback?.id ?? '', profileName: fallback?.name ?? '', cwd: '' }), sessionId });
  }
  const front = tabIds[saved?.active ?? 0];
  if (front !== undefined) {
    tabs.activate(front);
  }
  return starts;
}
