import type { OpenDoc } from '../services/editor.service';

/** One tab of the band as the bar draws it. */
export interface BandTab {
  /** The entry's index on the band. */
  readonly index: number;
  readonly paneId: string;
  readonly path: string;
  readonly doc: OpenDoc;
  readonly dirty: boolean;
  /**
   * The open card: the tab of the column he works in, on the content surface and merged into its column -- the
   * active entry's only while he works in no column (one column, the caret in a dock). Drawn over the strip.
   */
  readonly open: boolean;
  /** A neighbour in view: the one quiet fill. */
  readonly inView: boolean;
  /** The outline (req-796): on the open card, from two columns on. */
  readonly outline: boolean;
  /** The faint mark after a tab out of view whose right neighbour is out of view too (req-406). */
  readonly sep: boolean;
  /** The first tab of an area that shares this row because the window is narrow. */
  readonly joined: boolean;
}

export interface BandTabsInput {
  /** The band's pane ids, in order. */
  readonly band: readonly string[];
  /** The document a band entry shows; `null` for the band's lone empty pane. */
  readonly pathOf: (paneId: string) => string | null;
  readonly docFor: (path: string) => OpenDoc | undefined;
  /** The pane ids the aperture's slots show (`null` for an empty slot). */
  readonly shown: readonly (string | null)[];
  /** The active entry's band index: the middle of the aperture, where the block of the tabs in view is centred. */
  readonly active: number;
  /** The column he works in (the focused pane's, from two columns on), else `null`. */
  readonly frame: string | null;
  /** The pane ids an area that joined this row begins with. */
  readonly joinedAt?: ReadonlySet<string>;
}

/**
 * The band's tabs in order with their states (req-766): the open card, the
 * neighbours in view, the outline on the open card from two columns on (req-796), and the faint mark between two
 * tabs out of view. An entry with no document draws no tab.
 */
export function bandTabs(input: BandTabsInput): BandTab[] {
  const shown = new Set(input.shown);
  const out: BandTab[] = [];
  input.band.forEach((paneId, index) => {
    const path = input.pathOf(paneId);
    const doc = path === null ? undefined : input.docFor(path);
    if (path === null || doc === undefined) {
      return;
    }
    // He works in this column: its tab is the open card, outlined. He works in no column: the active entry's is.
    const outline = input.frame === paneId;
    const open = outline || (input.frame === null && index === input.active);
    const inView = !open && shown.has(paneId);
    out.push({
      index,
      paneId,
      path,
      doc,
      dirty: doc.bufferContent !== doc.savedContent,
      open,
      inView,
      outline,
      sep: false,
      joined: input.joinedAt?.has(paneId) ?? false,
    });
  });
  const quiet = (t: BandTab | undefined): boolean => t !== undefined && !t.open && !t.inView;
  return out.map((tab, i) => (quiet(tab) && quiet(out[i + 1]) ? { ...tab, sep: true } : tab));
}
