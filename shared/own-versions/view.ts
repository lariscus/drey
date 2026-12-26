/** What Settings shows of the owner's own versions. */

/** A version as it is called: `Drey 0.10.0-rc.3`, or `Crew 1.1.0-rc.7` for one of Crew alone. */
export interface ShownVersion {
  /** Its name in the list. */
  readonly id: string;
  readonly label: string;
  /** The plugins that came with Drey, such as `Crew 1.1.0-rc.6`. */
  readonly plugins: readonly string[];
  readonly title: string;
  readonly ticket: string | null;
}

export interface RunningVersion extends ShownVersion {
  /** Since when it runs, ISO; null for one that was not installed as an own version. */
  readonly since: string | null;
}

/** Where *Go back* leads. */
export interface WorkedVersion extends ShownVersion {
  /** Until when it ran, ISO. */
  readonly until: string | null;
}

/** A version that is not offered, because these plugins would not run with it. */
export interface HeldBack {
  readonly label: string;
  readonly plugins: readonly string[];
  /** It is a plugin alone, and this Drey is too old for it. */
  readonly needsDrey: boolean;
}

export interface OwnVersionsView {
  /** The folder of versions; empty until one is chosen. */
  readonly folder: string;
  readonly running: RunningVersion;
  /** The running version is the last one that worked. */
  readonly runningWorked: boolean;
  /** The last version that worked, when another one runs. */
  readonly worked: WorkedVersion | null;
  /** Why the last version that worked cannot come back, now or once another one runs: its files are not kept. Null when it can. */
  readonly noWayBack: string | null;
  /** The version that is offered, once a look found one. */
  readonly offered: ShownVersion | null;
  /** The newest version that is not offered, because these plugins would not run with it. */
  readonly heldBack: HeldBack | null;
}
