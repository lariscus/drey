import { Injectable } from '@angular/core';
import { PaneService } from '../panes';
import { PagerService } from '../panes';
import { HomeViewRouter } from '../services/home-view-router.service';
import { LogService } from '../services/log.service';
import { isDiffTab, isDocumentTab, isFileTab, tabName } from './layout-tab';
import type { FileOpener, LayoutColumn, LayoutTab, TabOpener } from './view-layout';

/** What opens a description's tabs: the kind's restore for a plugin document, the editor for a vault file (req-745). */
export interface TabOpeners {
  readonly opener?: TabOpener;
  readonly files?: FileOpener;
}

/** One step of opening; a step that waits (a vault file is read first) hands back its promise. */
type Step = () => void | Promise<void>;

/**
 * What the document area of a view shows first (req-743): the tabs of its description's columns, opened the way a restored
 * session opens them. The resolver hands it the description's columns once
 * the view is the active one in both services.
 *
 * The columns are neighbours on the band (req-768): the tabs of every column, in declared order, each
 * entering right after the one before; a column's `width` is no longer read. Afterwards the declared
 * documents lead the band, the middle one of them active.
 *
 * The three forms of a tab (req-745): a plugin document opens through its
 * kind, at once; a vault file through the editor, which reads it first -- so
 * the steps after it wait for it, and every file enters the band in turn; a
 * diff is reserved and opens nothing. While no file is among the tabs,
 * everything happens before `show` returns, as it always did.
 */
@Injectable({ providedIn: 'root' })
export class DocumentArea {
  constructor(
    private readonly panes: PaneService,
    private readonly homeViews: HomeViewRouter,
    private readonly log: LogService,
    private readonly pager: PagerService,
  ) {}

  /**
   * Opens what `columns` names into the active view `view`: each tab the view does not hold already. Returns
   * a promise only when a step had to wait for a vault file; otherwise every tab is in when it returns.
   */
  show(view: string, columns: readonly LayoutColumn[] | undefined, openers: TabOpeners): void | Promise<void> {
    if ((openers.opener === undefined && openers.files === undefined) || columns === undefined || columns.length === 0) {
      return undefined;
    }
    const held = new Set(this.panes.tabsOfView(view));
    // The view's own tabs land in this view, whatever home view their kind
    // names (the Crew tab's kind names Work): no routing while they open.
    const release = this.homeViews.suspend();
    const steps = this.tabSteps(view, held, columns.flatMap((column) => column.tabs), openers);
    steps.push(() => this.pager.lead(this.ledKeys(view, held, columns)));
    return run(steps, release);
  }

  /**
   * The documents a description declared, as the view holds them now, in declared order -- they lead the
   * column pager's ring (req-747). Only when this visit opened something: a visit that opens nothing leaves
   * the owner's order of the ring as he made it. A vault file's key is not known before it opens; it is the
   * next document the visit opened that no plugin tab names.
   */
  private ledKeys(view: string, held: ReadonlySet<string>, columns: readonly LayoutColumn[]): string[] {
    const now = this.panes.tabsOfView(view);
    const fresh = now.filter((key) => !held.has(key));
    if (fresh.length === 0) {
      return [];
    }
    const tabs = columns.flatMap((column) => column.tabs);
    const named = new Set(tabs.filter(isDocumentTab).map((tab) => tab.path));
    const keys: string[] = [];
    for (const tab of tabs) {
      if (isDiffTab(tab)) {
        continue;
      }
      const key = isFileTab(tab) ? fresh.find((k) => !named.has(k) && !keys.includes(k)) : tab.path;
      if (key !== undefined && now.includes(key) && !keys.includes(key)) {
        keys.push(key);
      }
    }
    return keys;
  }

  /** One step per tab the view does not hold, into the focused pane; a tab that cannot be opened costs only a log line. */
  private tabSteps(view: string, held: ReadonlySet<string>, tabs: readonly LayoutTab[], openers: TabOpeners): Step[] {
    return tabs.map((tab) => () => this.open(view, held, tab, openers));
  }

  private open(view: string, held: ReadonlySet<string>, tab: LayoutTab, openers: TabOpeners): void | Promise<void> {
    if (isDiffTab(tab)) {
      this.skip(view, tab, 'a diff tab is reserved and opens nothing yet');
      return undefined;
    }
    if (isFileTab(tab)) {
      const files = openers.files;
      if (files === undefined) {
        this.skip(view, tab, 'this source opens no vault file');
        return undefined;
      }
      return files(tab.file).then(
        (opened) => (opened ? undefined : this.skip(view, tab, 'it could not be opened as a tab')),
        (error: unknown) => this.skip(view, tab, reason(error)),
      );
    }
    if (held.has(tab.path) || openers.opener === undefined) {
      return undefined;
    }
    try {
      openers.opener(tab.kind, tab.path);
    } catch (error) {
      this.skip(view, tab, reason(error));
    }
    return undefined;
  }

  private skip(view: string, tab: LayoutTab, why: string): void {
    this.log.record('warn', `view "${view}": opening ${tabName(tab)} failed: ${why}`);
  }
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Runs `steps` in order, at once until one hands back a promise, then each after the one before has settled;
 * `done` runs last either way. A promise is returned only when a step waited.
 */
function run(steps: readonly Step[], done: () => void): void | Promise<void> {
  for (let at = 0; at < steps.length; at++) {
    let waits: void | Promise<void>;
    try {
      waits = steps[at]();
    } catch (error) {
      done();
      throw error;
    }
    if (waits instanceof Promise) {
      const rest = steps.slice(at + 1);
      return waits.then(() => run(rest, () => undefined)).finally(done);
    }
  }
  done();
  return undefined;
}
