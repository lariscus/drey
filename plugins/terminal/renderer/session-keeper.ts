import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { TerminalProfile } from '../shared/protocol';
import { TERMINAL_SETTINGS } from '../shared/settings-keys';
import { prunePane, readSession, savePane, type SavedLeaf, type SavedSession } from './session-state';
import type { PaneState, TerminalTabs } from './tab-model';

/**
 * Keeps the Terminal panel's layout in the plugin's device config (req-601c): written whenever tabs, panes or the active tab change —
 * a title or busy change writes nothing — and read once on the first look.
 */
export class SessionKeeper {
  private savedJson = '';
  private ready = false;

  constructor(private readonly api: DreyPluginApi) {}

  /** The saved session while *Reopen terminals on start* is on, else null. From now on changes are written. */
  async load(): Promise<SavedSession | null> {
    const reopen = (await this.api.settings.get<boolean>(TERMINAL_SETTINGS.reopenOnStart)) !== false;
    const saved = reopen ? readSession(await this.api.settings.get(TERMINAL_SETTINGS.session)) : null;
    this.savedJson = saved === null ? '' : JSON.stringify(saved);
    this.ready = true;
    return saved;
  }

  save(tabs: TerminalTabs): void {
    if (!this.ready) {
      return;
    }
    const active = tabs.tabs.findIndex((tab) => tab === tabs.activeTab);
    const session = { tabs: tabs.tabs.flatMap((tab) => savePane(tab.root, (id) => leafOf(tabs.pane(id))) ?? []), active: Math.max(0, active) };
    const json = JSON.stringify(session);
    if (json !== this.savedJson) {
      this.savedJson = json;
      void this.api.settings.set(TERMINAL_SETTINGS.session, session);
    }
  }
}

/** What the config keeps of a pane. */
function leafOf(pane: PaneState | undefined): SavedLeaf | undefined {
  return pane === undefined ? undefined : { profileId: pane.profileId, cwd: pane.cwd, ...(pane.here === true ? { here: true } : {}) };
}

/**
 * Rebuilds the saved tabs in `tabs`, the saved active tab active again; a
 * pane whose profile is gone is left out, a tab left empty too. Returns the
 * new panes, whose shells the panel then starts. `folder` places each pane's
 * saved folder (D-181: one main still allows, else the start folder).
 */
export function restoreTabs(
  tabs: TerminalTabs,
  saved: SavedSession,
  profiles: readonly TerminalProfile[],
  folder: (saved: string) => string = (cwd) => cwd,
): PaneState[] {
  const byId = new Map(profiles.map((profile) => [profile.id, profile]));
  const panes: PaneState[] = [];
  let activeId: string | null = null;
  saved.tabs.forEach((tab, index) => {
    const kept = prunePane(tab, (leaf) => byId.has(leaf.profileId));
    if (kept !== null) {
      panes.push(...tabs.restoreTab(kept, (leaf) => {
        const cwd = folder(leaf.cwd);
        return { profileId: leaf.profileId, cwd, profileName: byId.get(leaf.profileId)!.name, ...(leaf.here === true && cwd === leaf.cwd ? { here: true } : {}) };
      }));
      if (index === saved.active || activeId === null) {
        activeId = tabs.activeTab?.id ?? null;
      }
    }
  });
  if (activeId !== null) {
    tabs.activate(activeId);
  }
  return panes;
}
