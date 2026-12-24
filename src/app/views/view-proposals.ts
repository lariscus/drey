import { Injectable, inject } from '@angular/core';
import type {
  ViewPlan,
  ViewPlanColumn,
  ViewPlanRegion,
  ViewProposal,
  ViewProposalFacts,
  ViewProposalVerdict,
} from '../../../shared/plugin-api/renderer';
import { CLAMP_TABLE, DockService, FRAME_LAYOUT, WidgetRegistryService, bottomRoom, fitSideWidths, sideRoom, type DockLayoutSize } from '../dock';
import type { VaultFileContent } from '../../../shared/ipc-api';
import { EditorService } from '../services/editor.service';
import { ViewLayoutValidator } from './view-layout.validator';
import { ViewService } from './view.service';
import { isDocumentTab, tabName } from './layout-tab';
import type { LayoutColumn, ViewLayoutDescription } from './view-layout';
import { twelfths } from './twelfths';

/** The document kinds the plugin host knows: what a proposal may name, and how one of its tabs opens. */
export interface ProposalKinds {
  list(): readonly string[];
  restore(kind: string, path: string): void;
}

/** The most columns a proposal may ask for, whatever the window. */
export const MAX_PROPOSED_COLUMNS = 6;

/**
 * The kind a vault file's tab is compiled into, so the resolver's description carries it as it carries a plugin
 * document; the opener of a kept proposal opens it as a file. Never a registered kind: a proposal naming it is refused.
 */
const FILE_KIND = 'drey-proposal-file';

const KEYS: readonly string[] = ['left', 'right', 'bottom', 'documents'];
const SIDES = ['left', 'right', 'bottom'] as const;
type Side = (typeof SIDES)[number];

type Raw = Record<string, unknown>;
const isRecord = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);
const baseName = (path: string): string => path.split('/').filter((part) => part !== '').pop() ?? path;
const quoted = (ids: readonly string[]): string => ids.map((id) => `"${id}"`).join(', ');

/** A proposal as the check read it: her layout clamped (what *keep* is handed back), its compiled description, its plan. */
interface Read {
  readonly label: string;
  readonly layout: Raw;
  readonly description: ViewLayoutDescription;
  readonly plan: ViewPlan;
}

/**
 * A view a model proposes (req-746): the host's half of the Assistant's
 * `propose_view`, behind `api.ui.viewProposals` (SDK 1.125).
 *
 * It refuses in one plain sentence what is wrong in meaning -- a label empty or taken, an unknown panel or
 * document kind, more columns than the window shows, anything the resolver's own validator does not
 * understand -- and clamps what is only out of size: a dock's size into the clamp table's limits for this
 * window, twelfths that do not sum to 12. The description it builds is the resolver's, validated by the
 * resolver's validator; *keep* hands it to the views as a new saved view of the owner's and opens it. It
 * never changes a view that exists.
 */
@Injectable({ providedIn: 'root' })
export class ViewProposals {
  private readonly views = inject(ViewService);
  private readonly dock = inject(DockService);
  private readonly registry = inject(WidgetRegistryService);
  private readonly editor = inject(EditorService);
  private readonly validator = new ViewLayoutValidator();

  /** What a proposal may name now, and this window's limits: the columns as the frame's docks leave them. */
  facts(kinds: ProposalKinds): ViewProposalFacts {
    const row = this.dock.rowSize();
    const sideMax = row === null ? undefined : sideRoom(row.width, 2) - CLAMP_TABLE.side.min;
    const bottomMax = row === null ? undefined : bottomRoom(row.height);
    return {
      panels: this.registry.allWidgetIds().map((id) => ({ id, title: this.registry.titleOf(id) })),
      kinds: kinds.list().filter((kind) => kind !== FILE_KIND),
      side: { min: CLAMP_TABLE.side.min, ...(sideMax !== undefined ? { max: sideMax } : {}) },
      bottom: { min: CLAMP_TABLE.bottom.min, ...(bottomMax !== undefined ? { max: bottomMax } : {}), panelMin: CLAMP_TABLE.side.fold },
      columns: columnsFor(row, FRAME_LAYOUT.left?.size ?? 0, FRAME_LAYOUT.right?.size ?? 0),
    };
  }

  check(proposal: ViewProposal, kinds: ProposalKinds): ViewProposalVerdict {
    const read = this.read(proposal, kinds);
    return typeof read === 'string' ? { ok: false, sentence: read } : { ok: true, label: read.label, layout: read.layout, plan: read.plan };
  }

  /** Checks again, then makes the proposal a saved view and opens it; the files it names are read first, so their tabs land in their columns. */
  async keep(proposal: ViewProposal, kinds: ProposalKinds): Promise<ViewProposalVerdict> {
    const first = this.read(proposal, kinds);
    if (typeof first === 'string') {
      return { ok: false, sentence: first };
    }
    const files = await this.readFiles(first.description.documents ?? []);
    // The owner may have named a view the same while the files were read.
    const read = this.read(proposal, kinds);
    if (typeof read === 'string') {
      return { ok: false, sentence: read };
    }
    const viewId = this.views.addDescribed(read.label, {
      kind: 'description',
      layout: read.description,
      opener: (kind, path) => {
        if (kind !== FILE_KIND) {
          kinds.restore(kind, path);
          return;
        }
        const prefetched = files.get(path);
        if (prefetched !== undefined) {
          // Prefetched, the file's tab is added before the call returns: into the column the area focused.
          void this.editor.openFile(path, undefined, { prefetched, keepFocused: true });
        }
      },
    });
    return { ok: true, label: read.label, layout: read.layout, plan: read.plan, viewId };
  }

  private async readFiles(columns: readonly LayoutColumn[]): Promise<Map<string, VaultFileContent>> {
    const files = new Map<string, VaultFileContent>();
    const api = typeof window !== 'undefined' ? window.dreyApi : undefined;
    for (const tab of columns.flatMap((column) => column.tabs)) {
      if (!isDocumentTab(tab) || tab.kind !== FILE_KIND || api === undefined) {
        continue;
      }
      const read = await api.readVaultFile(tab.path).catch(() => null);
      // A file that cannot be read is skipped, as a tab that cannot be opened is.
      if (read !== null) {
        files.set(tab.path, { content: read.content, modifiedMs: read.modifiedMs, ...(read.otherEncoding === true ? { otherEncoding: true } : {}) });
      }
    }
    return files;
  }

  /** The whole check: a refusal's sentence, or the proposal read, clamped, compiled and validated. */
  private read(proposal: ViewProposal, kinds: ProposalKinds): Read | string {
    const label = typeof proposal.label === 'string' ? proposal.label.trim() : '';
    if (label === '') {
      return 'The view needs a name.';
    }
    if (this.views.labelTaken(label)) {
      return `There is already a view named "${label}"; give this one another name.`;
    }
    const layout = proposal.layout;
    if (!isRecord(layout)) {
      return 'The layout is not an object of regions and columns.';
    }
    const unknown = Object.keys(layout).find((key) => !KEYS.includes(key));
    if (unknown !== undefined) {
      return `A proposed view has only left, right, bottom and documents; "${unknown}" is not one of them.`;
    }
    const registered = this.registry.allWidgetIds();
    const known = kinds.list().filter((kind) => kind !== FILE_KIND);
    const wrong = namesOf(layout, registered, known);
    if (wrong !== null) {
      return wrong;
    }
    const row = this.dock.rowSize();
    const clamped = clampRegions(layout, row);
    const documents = Array.isArray(layout['documents']) ? layout['documents'] : undefined;
    const most = columnsFor(row, sizeOf(clamped['left']), sizeOf(clamped['right']));
    if (documents !== undefined && documents.length > most) {
      return `This window shows at most ${most} ${most === 1 ? 'column' : 'columns'} beside these docks; the view asks for ${documents.length}.`;
    }
    const mine: Raw = { ...clamped, ...(documents !== undefined ? { documents: withTwelfths(documents) } : {}) };
    const description = compiled(mine);
    const verdict = this.validator.validate(description, new Set(registered));
    if (!verdict.ok) {
      return `The layout was not understood: ${verdict.reasons[0]}.`;
    }
    return { label, layout: mine, description: verdict.layout, plan: this.planOf(verdict.layout) };
  }

  private planOf(description: ViewLayoutDescription): ViewPlan {
    const region = (side: Side): { [key: string]: ViewPlanRegion } => {
      const read = description[side];
      return read === undefined ? {} : { [side]: { size: read.size, panels: read.panels.map((id) => this.registry.titleOf(id)) } };
    };
    const columns: ViewPlanColumn[] = (description.documents ?? []).map((column) => ({
      tabs: column.tabs.map((tab) => (!isDocumentTab(tab) ? { name: tabName(tab) } : tab.kind === FILE_KIND ? { name: baseName(tab.path) } : { name: baseName(tab.path), kind: tab.kind })),
      ...(column.width !== undefined ? { width: column.width } : {}),
    }));
    return { ...region('left'), ...region('right'), ...region('bottom'), columns };
  }
}

/** The columns the document area holds beside side docks of these widths: one per `EDITOR_MIN` width, one to six; six with no window. */
function columnsFor(row: DockLayoutSize | null, left: number, right: number): number {
  if (row === null) {
    return MAX_PROPOSED_COLUMNS;
  }
  const shown = (left > 0 ? 1 : 0) + (right > 0 ? 1 : 0);
  const area = row.width - left - right - shown * CLAMP_TABLE.divider;
  return Math.max(1, Math.min(MAX_PROPOSED_COLUMNS, Math.floor(area / CLAMP_TABLE.document.min.width)));
}

/** The first panel id or document kind a layout names that is not registered, as the sentence that says so; null when there is none. */
function namesOf(layout: Raw, panels: readonly string[], kinds: readonly string[]): string | null {
  for (const side of SIDES) {
    const region = layout[side];
    const ids = isRecord(region) && Array.isArray(region['panels']) ? region['panels'] : [];
    const missing = ids.find((id): id is string => typeof id === 'string' && !panels.includes(id));
    if (missing !== undefined) {
      return `There is no panel "${missing}"; the panels are ${quoted(panels)}.`;
    }
  }
  const columns = Array.isArray(layout['documents']) ? layout['documents'] : [];
  for (const column of columns) {
    const tabs = isRecord(column) && Array.isArray(column['tabs']) ? column['tabs'] : [];
    for (const tab of tabs) {
      const kind = isRecord(tab) ? tab['kind'] : undefined;
      if (typeof kind === 'string' && !kinds.includes(kind)) {
        return kinds.length === 0 ? `There is no document kind "${kind}"; none is registered now.` : `There is no document kind "${kind}"; the kinds are ${quoted(kinds)}.`;
      }
    }
  }
  return null;
}

const sizeOf = (region: unknown): number => (isRecord(region) && typeof region['size'] === 'number' ? region['size'] : 0);

/** The regions with their sizes clamped to this window: each at its least at least, the side docks fitted beside the editor's room, the bottom under it. */
function clampRegions(layout: Raw, row: DockLayoutSize | null): Raw {
  const out: Raw = {};
  const size = (side: Side): number | undefined => {
    const region = layout[side];
    const value = isRecord(region) ? region['size'] : undefined;
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return undefined;
    }
    const least = side === 'bottom' ? CLAMP_TABLE.bottom.min : CLAMP_TABLE.side.min;
    return Math.max(least, Math.round(value));
  };
  let left = size('left');
  let right = size('right');
  let bottom = size('bottom');
  if (row !== null) {
    const shown = (left !== undefined ? 1 : 0) + (right !== undefined ? 1 : 0);
    const fitted = fitSideWidths({ left: left ?? null, right: right ?? null }, sideRoom(row.width, shown), CLAMP_TABLE.side.min);
    left = fitted.left === null ? left : Math.max(CLAMP_TABLE.side.min, Math.floor(fitted.left));
    right = fitted.right === null ? right : Math.max(CLAMP_TABLE.side.min, Math.floor(fitted.right));
    bottom = bottom === undefined ? undefined : Math.max(CLAMP_TABLE.bottom.min, Math.min(bottom, bottomRoom(row.height)));
  }
  const sizes: Record<Side, number | undefined> = { left, right, bottom };
  for (const side of SIDES) {
    const region = layout[side];
    if (region !== undefined) {
      out[side] = isRecord(region) && sizes[side] !== undefined ? { ...region, size: sizes[side] } : region;
    }
  }
  return out;
}

/** The columns with their twelfths summing to 12, when any column declares one and each declared one is a number over 0. */
function withTwelfths(columns: readonly unknown[]): unknown[] {
  const widths = columns.map((column) => (isRecord(column) ? column['width'] : undefined));
  const shares = twelfths(widths);
  if (shares === undefined) {
    return [...columns];
  }
  return columns.map((column, at) => (isRecord(column) ? { ...column, width: shares[at] } : column));
}

/** Her layout in the resolver's description: a vault file's tab `{ file }` becomes a tab of the file kind. */
function compiled(layout: Raw): unknown {
  const documents = layout['documents'];
  if (!Array.isArray(documents)) {
    return layout;
  }
  return {
    ...layout,
    documents: documents.map((column) => {
      if (!isRecord(column) || !Array.isArray(column['tabs'])) {
        return column;
      }
      const tabs = column['tabs'].map((tab) => (isRecord(tab) && typeof tab['file'] === 'string' && Object.keys(tab).length === 1 ? { kind: FILE_KIND, path: tab['file'] } : tab));
      return { ...column, tabs };
    }),
  };
}
