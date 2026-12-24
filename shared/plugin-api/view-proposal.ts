/**
 * A view a model proposes (SDK 1.125, req-746, ADR-0089): the host's half of the
 * Assistant's `propose_view` tool. DOM-free, so a plugin's main half can
 * name the same shapes.
 *
 * The plugin hands in a label and a layout in the resolver's description
 * (req-743) -- the docks and the document area's columns, nothing else: no
 * top strip, no whole space. A column's tab is a plugin document
 * (`{ kind, path }`) or a vault file (`{ file }`, vault-relative, in the
 * active vault); which files a model may name is the plugin's to decide. The host checks it against what is registered
 * now and against the window, clamps what can be clamped and answers with
 * one plain sentence where the meaning is wrong. It never changes a view
 * that exists: *keep* makes a new saved view and opens it.
 */

/** A proposal as the model wrote it: `layout` is unknown on purpose -- the host decides whether it understands it. */
export interface ViewProposal {
  readonly label: string;
  readonly layout: unknown;
}

/** One registered panel a proposal may name: its id and the title its header shows. */
export interface ViewProposalPanel {
  readonly id: string;
  readonly title: string;
}

/**
 * What a proposal may name and how big it may be, read now (SDK 1.125). The
 * maxima are this window's; with no measured window they are absent and only
 * the least sizes hold.
 */
export interface ViewProposalFacts {
  /** The panels registered now. */
  readonly panels: readonly ViewProposalPanel[];
  /** The document kinds registered now (a column's tab `{ kind, path }`). */
  readonly kinds: readonly string[];
  /** A side dock's width in px: from `min` to what the area leaves. */
  readonly side: { readonly min: number; readonly max?: number };
  /** The bottom dock: its height from `min` to `max`, each of its panels at least `panelMin` wide. */
  readonly bottom: { readonly min: number; readonly max?: number; readonly panelMin: number };
  /** The most columns the document area can show in this window, six at most. */
  readonly columns: number;
}

/** One region of a plan, as the card draws it: its size in px and the titles of its panels. */
export interface ViewPlanRegion {
  readonly size: number;
  readonly panels: readonly string[];
}

/** One tab of a plan's column: the name the card shows, and its document kind -- absent for a vault file. */
export interface ViewPlanTab {
  readonly name: string;
  readonly kind?: string;
}

/** One column of a plan: its tabs and, when the proposal declared it, its share in twelfths (clamped to sum to 12). */
export interface ViewPlanColumn {
  readonly tabs: readonly ViewPlanTab[];
  readonly width?: number;
}

/** What a proposal will really draw, clamped -- the card's small plan of the regions. */
export interface ViewPlan {
  readonly left?: ViewPlanRegion;
  readonly right?: ViewPlanRegion;
  readonly bottom?: ViewPlanRegion;
  readonly columns: readonly ViewPlanColumn[];
}

/**
 * The host's answer to a proposal. Refused: one plain sentence a model can
 * relay, nothing shown. Accepted: the label, the layout as clamped (what
 * *keep* is handed back) and its plan; for `keep`, `viewId` names the view
 * that was made and opened.
 */
export type ViewProposalVerdict =
  | { readonly ok: false; readonly sentence: string }
  | { readonly ok: true; readonly label: string; readonly layout: unknown; readonly plan: ViewPlan; readonly viewId?: string };

/** `api.ui.viewProposals` (SDK 1.125). */
export interface ViewProposalsApi {
  /** What a proposal may name now, and the limits of this window. */
  facts(): ViewProposalFacts;
  /** Checks and clamps a proposal; changes nothing. */
  check(proposal: ViewProposal): ViewProposalVerdict;
  /**
   * Checks the proposal again and, accepted, makes it a saved view of the
   * owner's -- named, renamable, closable like his own -- and opens it, as
   * *New view from this layout* does. Its files open once read, so it
   * resolves when the view stands. Never changes a view that exists.
   */
  keep(proposal: ViewProposal): Promise<ViewProposalVerdict>;
}
