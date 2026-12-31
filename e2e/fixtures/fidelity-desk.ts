import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from './drey';

/**
 * Shared pieces of the e2e specs that write pictures: the output folder under
 * `test-results/fidelity`, the window size and the dock arrangement by panel
 * name. Not a regression helper.
 */

export const OUT = path.resolve(__dirname, '..', '..', 'test-results', 'fidelity');
export const WIDTH = 1440;
export const HEIGHT = 900;

export interface DockArrangement {
  /** Left dock panels in order, by their strip title. */
  readonly left: readonly string[];
  /** Panels open (shown in their dock). */
  readonly shown: readonly string[];
  /** Panels folded to their header. */
  readonly collapsed: readonly string[];
  /** Flex weights by panel name (others 1). */
  readonly flexes: Readonly<Record<string, number>>;
}

/** The `localStorage` key of the docks this window shows: one per workspace, `drey.dock` for plain vaults. */
export async function dockKey(page: Page): Promise<string> {
  const id = await page.evaluate(async () => (await window.dreyApi.getWorkspaces()).activeId);
  return id === null ? 'drey.dock' : `drey.dock:${id}`;
}

/** Writes the arrangement into the stored layout; the caller reloads. */
export async function arrangeDocks(page: Page, arrangement: DockArrangement): Promise<void> {
  await page.evaluate(([a, key]) => {
    const ids = new Map<string, string>();
    for (const btn of document.querySelectorAll<HTMLElement>('app-dock-strip button[data-widget]')) {
      ids.set((btn.getAttribute('title') ?? '').split(' · ')[0], btn.dataset['widget'] ?? '');
    }
    const named = (names: readonly string[]): string[] =>
      names.map((n) => ids.get(n)).filter((id): id is string => id !== undefined);
    const left = named(a.left);
    const right = named(['Assistant', 'Pia']);
    const shown = new Set(named([...a.shown, 'Assistant', 'Pia']));
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}') as {
      active: string;
      views: Record<string, Record<string, unknown>>;
    };
    const view = saved.views[saved.active];
    // The panels behind a strip's `⋯` are laid out too.
    const all = [...new Set([...ids.values(), ...Object.values(view['dock'] as Record<string, string[]>).flat()])];
    const rest = all.filter((id) => !left.includes(id) && !right.includes(id));
    const flexes: Record<string, number> = Object.fromEntries(all.map((id) => [id, 1]));
    for (const [name, flex] of Object.entries(a.flexes)) {
      const id = ids.get(name);
      if (id !== undefined) {
        flexes[id] = flex;
      }
    }
    saved.views[saved.active] = {
      ...view,
      dock: { left: left.concat(rest), right, bottom: [] },
      open: Object.fromEntries(all.map((id) => [id, shown.has(id)])),
      flexes,
      collapsed: Object.fromEntries(named(a.collapsed).map((id) => [id, true])),
      leftW: 300,
      rightW: 420,
      foldedSides: [],
    };
    localStorage.setItem(key, JSON.stringify(saved));
  }, [arrangement, await dockKey(page)] as const);
}

export async function sizeWindow(app: ElectronApplication): Promise<void> {
  await app.evaluate(
    ({ BrowserWindow }, size) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (win.webContents.getURL().startsWith('app://')) {
          win.setContentSize(size.width, size.height);
        }
      }
    },
    { width: WIDTH, height: HEIGHT },
  );
}

export function ensureOut(): void {
  fs.mkdirSync(OUT, { recursive: true });
}
