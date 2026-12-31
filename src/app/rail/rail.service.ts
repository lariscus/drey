import { refuseTaken } from '../../../shared/taken-id';
import { warnInLog } from '../services/log.service';
import { Injectable, computed, signal } from '@angular/core';
import type { RailItemHandle, RailItemSpec } from '../../../shared/plugin-api/renderer';
import { isIconName, type IconName } from '../icons/icon';
import { arrangeItems, EMPTY_ARRANGEMENT, moveInOrder, parseArrangement, splitGroups, type RailArrangement, type RailGroups } from './rail-layout';

/**
 * The glyph of a view's switcher when the plugin names none the host's set
 * has (req-741, owner 2026-12-06): columns in a frame, beside the menu's lines.
 */
export const SWITCHER_GLYPH: IconName = 'kanban';

/** One registered rail item, as the rail draws it. */
export interface RailEntry {
  /** `<pluginId>:<spec.id>`. */
  readonly key: string;
  readonly pluginId: string;
  readonly spec: RailItemSpec;
  /** The spec's icon when the host's set has it; else `kanban` for a switcher and a neutral fallback for an action. */
  readonly icon: IconName;
  readonly order?: number;
  readonly seq: number;
  /** For a tab item: opens the plugin's tab (the host's doc-kind restore), when it is not open yet. */
  readonly openTab?: (path: string) => void;
}

/**
 * The left rail's registry (SDK 1.88 `ui.registerRailItem`): the
 * items plugins hang in, the attention dots they set, and the owner's own
 * order and hidden set. The arrangement is per-machine layout state, kept in
 * `localStorage` beside the dock layout. The base attaches no
 * meaning to an item beyond the group the rail draws it in: what a click does
 * is the rail component's.
 */
@Injectable({ providedIn: 'root' })
export class RailService {
  static readonly KEY = 'drey.rail';

  private seq = 0;
  private readonly entries = signal<readonly RailEntry[]>([]);
  private readonly badges = signal<ReadonlySet<string>>(new Set());
  private readonly arrangement = signal<RailArrangement>(this.load());

  /** What the plus at the top offers beside a note: the items that make something new, in their spec order. */
  readonly creators = computed(() => arrangeItems(this.entries().filter((entry) => entry.spec.creates), EMPTY_ARRANGEMENT).visible);

  /** The other items: the visible ones in their order, and the hidden ones (for the `⋯` menu). */
  readonly arranged = computed(() => arrangeItems(this.entries().filter((entry) => !entry.spec.creates), this.arrangement()));

  /** The rail's two groups (req-741): the actions above, the view switchers below. */
  readonly groups = computed<RailGroups<RailEntry>>(() => splitGroups(this.arranged()));

  register(pluginId: string, spec: RailItemSpec, openTab?: (path: string) => void): RailItemHandle {
    const key = `${pluginId}:${spec.id}`;
    if (this.entries().some((entry) => entry.key === key)) {
      return { setBadge: () => undefined, dispose: refuseTaken(warnInLog, 'rail item', key) }; // i18n-ignore: a log line's noun
    }
    if (!isIconName(spec.icon)) {
      warnInLog(`rail item "${key}": no icon "${spec.icon}" in the app's set, another one is shown`); // i18n-ignore: a log line
    }
    const entry: RailEntry = {
      key,
      pluginId,
      spec,
      icon: isIconName(spec.icon) ? spec.icon : spec.opens.kind === 'view' ? SWITCHER_GLYPH : 'layers',
      ...(spec.order !== undefined ? { order: spec.order } : {}),
      seq: this.seq++,
      ...(openTab !== undefined ? { openTab } : {}),
    };
    this.entries.update((list) => [...list, entry]);
    return {
      setBadge: (on) => this.setBadge(key, on),
      dispose: () => {
        this.entries.update((list) => list.filter((e) => e !== entry));
        this.setBadge(key, false);
      },
    };
  }

  hasBadge(key: string): boolean {
    return this.badges().has(key);
  }

  hide(key: string): void {
    this.save({ ...this.arrangement(), hidden: [...new Set([...this.arrangement().hidden, key])] });
  }

  /** Every item back in its spec order, nothing hidden. */
  reset(): void {
    this.save(EMPTY_ARRANGEMENT);
  }

  /** Drag and drop: `key` before `beforeKey` (null = last), as the owner's order. */
  move(key: string, beforeKey: string | null): void {
    const order = moveInOrder(this.arranged().visible.map((e) => e.key), key, beforeKey);
    this.save({ ...this.arrangement(), order });
  }

  private setBadge(key: string, on: boolean): void {
    this.badges.update((set) => {
      if (set.has(key) === on) {
        return set;
      }
      const next = new Set(set);
      if (on) {
        next.add(key);
      } else {
        next.delete(key);
      }
      return next;
    });
  }

  private save(next: RailArrangement): void {
    this.arrangement.set(next);
    try {
      localStorage.setItem(RailService.KEY, JSON.stringify(next));
    } catch {
      // A full or unavailable storage keeps the arrangement for this session.
    }
  }

  private load(): RailArrangement {
    try {
      const raw = localStorage.getItem(RailService.KEY);
      return raw === null ? EMPTY_ARRANGEMENT : parseArrangement(JSON.parse(raw));
    } catch {
      return EMPTY_ARRANGEMENT;
    }
  }
}
