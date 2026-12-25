/** What the card of a planned architecture change is given, and what it gives back. Plain data, so that a page of another device can draw it too. */
import type { ChangedPage, CheckedChange } from '../architecture-change';

export interface ChangeReportView {
  /** Names the plan and its text. Another key is another report: words begun for sending back go, and open pages close. */
  readonly key: string;
  /** What `checkChange` answers. Whoever has no reader of the code gives it `{ unread: 'the reason' }` as facts. */
  readonly change: CheckedChange;
  /** Components somebody looked at and that the change does not touch. Left out: nobody looked, and the card says so. */
  readonly notAffected?: readonly string[];
  /** SDK 1.233: the picture `notAffected` was taken from has so many components. */
  readonly inPicture?: number;
  /** SDK 1.233: so many more files use the components that change, and no call of what changes was found in them. */
  readonly otherUsers?: number;
  /** SDK 1.233: what else the interfaces serve that change; `onShowFunction` gets the `id`. */
  readonly alsoServes?: readonly { readonly id: string; readonly name: string }[];
  /** What the owner decided. Left out while the change waits for him. */
  readonly outcome?: ChangeReportOutcome;
  /** Why an action cannot be used now, in a short sentence. The action stays in its place, greyed. */
  readonly closed?: Partial<Record<ChangeReportAction, string>>;
}

export type ChangeReportAction = 'confirm' | 'sendBack' | 'picture';

export interface ChangeReportOutcome {
  readonly kind: 'confirmed' | 'sent_back';
  readonly by: string;
  /** ISO 8601. */
  readonly at: string;
  /** What he wrote when he sent it back. */
  readonly words?: string;
  /** He confirmed it although something contradicts it. */
  readonly anyway?: boolean;
}

/**
 * The actions. Each is told the `key` of the report that was on screen when it was pressed: another may have come since.
 * While the promise of one runs, all of them rest; a rejection or `false` says that it did not go through. After a
 * success *Confirm* and *Send back* rest until the next `update`, which one made inside the callback is as well. What was
 * decided the card shows only from `outcome` of that view. A late answer to a report with another key counts for nothing.
 * One that is left out is greyed; with none at all the card is only for reading.
 */
export interface ChangeReportCallbacks {
  /** `anyway`: the card showed him that something contradicts the change. */
  readonly onConfirm?: (key: string, anyway: boolean) => ChangeReportReply;
  readonly onSendBack?: (key: string, words: string) => ChangeReportReply;
  readonly onShowPicture?: (key: string) => ChangeReportReply;
  /**
   * SDK 1.233: the caller shows picture and pages itself, with this card above them. The card then lists no pages,
   * names files only in tooltips, has all findings on top, and each name of code is a button that hands
   * over the names it may be found by, the closest first. It is no action: alone it leaves the card for reading.
   */
  readonly onShowPlace?: (names: readonly string[]) => void;
  /** SDK 1.233, beside `onShowPlace`: each finding names its line of the plan, and leads to it. */
  readonly onShowLine?: (line: number) => void;
  /** SDK 1.233, beside `onShowPlace`: a decision, or somebody affected by the name in this file. */
  readonly onOpenFile?: (file: string, name: string) => void;
  /** SDK 1.233, beside `onShowPlace`: one of `alsoServes`. */
  readonly onShowFunction?: (id: string) => void;
}

/** SDK 1.233: one page as `comparePage` gives it, drawn on its own (`ui.createChangedPage`). */
export interface ChangedPageView {
  readonly page: ChangedPage;
  /** A change is shown: *Changes* and *Final* and the steps between the changes have their place, greyed on a page it leaves as it is. */
  readonly isPlanned: boolean;
  /** Begins with *Final*, for a reader who chose it on the page before. */
  readonly isFinal?: boolean;
}

export type ChangeReportReply = void | boolean | Promise<void | boolean>;
