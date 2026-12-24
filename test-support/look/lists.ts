/**
 * What the look guards of this folder know by name: folders, token sheets and the exceptions, each with its owner.
 * Drey's stand in `drey-lists.ts`; Crew registers its own from its set-up file, as it does with its texts
 * (`plugin-catalogs.ts`). The guards read both as one, so a repository with one side only needs no other guard.
 *
 * These lists and the baselines beside them only shrink; a new line needs the reason its list names:
 *
 * - `titles`: a panel's or page's own title (a dock section header, a Settings page head, a dialog title), 14 / 600.
 *   Everything inside a panel is the text size; a group head is set apart by its weight. A card title or a row is none.
 * - `small`: secondary information beside something (a path, a count, a time), 12 px in the quiet ink. A meta line that
 *   mentions a time among other facts, or a time that is itself the title of a row, stays at the text size.
 * - `offTheMenuSurface`: what casts the popover shadow and is no menu. An entry that has moved onto the surface leaves.
 * - `onTheMenuSurface`: `surface` paints `--bg-input` with the popover border and the radius of what floats; `hover`, a
 *   hovered or chosen entry, paints `--hover-bg-strong`; `lines`, a separator, paints `--divider-faint`.
 * - `mono`, `monoCode`: code, diffs, line numbers, commands, the terminal; *borderline* marks what the owner still rules on.
 * - `noOverlay`: probes nobody sees, what follows the pointer, and passing hints: a browser page that stepped back for
 *   each of them would flicker.
 */

/** The selectors of a file, by its path. */
export type Selectors = Readonly<Record<string, readonly string[]>>;

export interface TokenSheet {
  /** How `--fs-text`, `--fs-title` and `--fs-small` begin. */
  readonly sizes: readonly [text: string, title: string, small: string];
  /** Whether the sheet sets the three attention pastels. */
  readonly pastels: boolean;
}

export interface MenuParts {
  readonly surface: readonly string[];
  readonly hover: readonly string[];
  readonly lines: readonly string[];
}

export interface LookLists {
  /** Every folder that draws, with the fewest stylesheets it can hold: a scan that lost its files fails. */
  readonly folders: Readonly<Record<string, number>>;
  readonly sheets: Readonly<Record<string, TokenSheet>>;
  /** The quiet ink of the files below a folder. */
  readonly quietInk: Readonly<Record<string, string>>;
  /** Content stylesheets: the reading scale lives here, not the chrome's sizes. Short on purpose. */
  readonly content: readonly RegExp[];
  /** Beside the content, who may use the reading sizes: a sheet that defines one from the other. */
  readonly readingSizes: readonly string[];
  readonly titles: Selectors;
  readonly small: Selectors;
  /** The smallest font size of a folder in px, where a guard holds one. */
  readonly smallest: Readonly<Record<string, number>>;
  readonly offTheMenuSurface: Selectors;
  readonly onTheMenuSurface: Readonly<Record<string, MenuParts>>;
  /** Folders whose controls need every state. */
  readonly controls: readonly string[];
  readonly mono: Selectors;
  readonly monoCode: readonly string[];
  readonly iconFactories: readonly string[];
  /** The SVGs that are not icons, each with its reason. */
  readonly notIcons: Readonly<Record<string, string>>;
  readonly noOverlay: readonly string[];
  readonly codeTokenReaders: readonly string[];
  /** Tokens a sheet leaves to whoever embeds it. */
  readonly openTokens: readonly string[];
  /** Tokens the window sets for a plugin where this repository cannot read it. */
  readonly hostTokens: readonly string[];
  /** Dock panels with a place in the frame of Notes. */
  readonly framePanels: readonly string[];
  /** Folders without a literal text in their sources (ADR-0091). */
  readonly literalFree: readonly string[];
  /** The fewest places that read a text by its written-out key, and the fewest templates: a scan that lost its files fails. */
  readonly fewest: { readonly keyReads: number; readonly templates: number };
}

const sides: LookLists[] = [];

/** Adds the lists of one side. Called from a set-up file of `vitest.plugins.config.mts`. */
export function addLook(lists: LookLists): void {
  sides.push(lists);
}

type Tables = { [K in keyof LookLists]: LookLists[K] extends readonly unknown[] ? never : K extends 'fewest' ? never : K }[keyof LookLists];
type Rows = { [K in keyof LookLists]: LookLists[K] extends readonly unknown[] ? K : never }[keyof LookLists];

/** A table of all sides. Two sides never name the same key. */
export function table<K extends Tables>(name: K): LookLists[K] {
  const entries = sides.flatMap((side) => Object.entries(side[name]));
  if (new Set(entries.map(([key]) => key)).size !== entries.length) {
    throw new Error(`two sides name the same key in ${name}`);
  }
  return Object.fromEntries(entries) as LookLists[K];
}

/** A list of all sides. */
export const rows = <K extends Rows>(name: K): LookLists[K][number][] => sides.flatMap((side) => [...(side[name] as readonly LookLists[K][number][])]);

export const fewest = (what: keyof LookLists['fewest']): number => sides.reduce((sum, side) => sum + side.fewest[what], 0);
