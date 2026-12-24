import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { DiagramChange, DiagramChangesService } from '../comments';
import { Editor } from '../editor/editor';
import { ImageTab } from '../image-viewer';
import { PdfTab } from '../pdf-viewer';
import { DocKindRegistry, PluginDocHost } from '../plugin-host';
import { EditorService } from '../services/editor.service';
import { TabBar } from '../tab-bar/tab-bar';
import { TabDragService } from '../tab-bar/tab-drag.service';
import { PaneDropService } from './pane-drop.service';
import { PaneService } from './pane.service';

/** Elements with their own drop handling (CodeMirror content, native fields). */
const OWNS_DROP = '.cm-content, input, textarea, [contenteditable="true"]';

/**
 * One pane of the document area: a pane's own tab strip
 * plus its shown document -- `Editor` for text, `ImageTab` for an image
 * viewer, or an empty state while it has no tabs (only possible
 * for the tree's sole pane; a non-root pane collapses out of the layout the
 * moment its last tab closes, see `PaneService`).
 *
 * A `mousedown` anywhere in the pane (a tab, the meta bar, the content)
 * focuses it -- the same "whichever pane you interact with becomes the one
 * `EditorService`'s facade follows" rule `PaneService`'s doc comment
 * describes. A document that lives in an iframe (the draw.io editor) fires
 * no `mousedown` in the document around it; `PanePager` follows the window's
 * blur for it (D-193).
 *
 * `data-pane-id` on the host makes the whole pane body a tab drop target:
 * a tab dropped anywhere in it that is not over a tab strip
 * (`data-tabstrip-pane`, `TabBar`) moves into this pane, appended.
 *
 * A **file** dropped on the pane body but not into `.cm-content` (the tab
 * strip, meta bar, empty state, the padding / gutter around the text) opens
 * as a tab here -- `PaneDropService`. A drop on
 * `.cm-content` is left to CodeMirror's own handler (image link / inlined
 * text).
 */
@Component({
  selector: 'app-pane-leaf',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TabBar, DiagramChange, Editor, ImageTab, PdfTab, PluginDocHost],
  templateUrl: './pane-leaf.html',
  styleUrl: './pane-leaf.css',
  host: {
    '[attr.data-pane-id]': 'paneId()',
    '[class.drop-target]': 'isBodyDropTarget()',
    '[class.file-drop-target]': 'fileDropActive()',
    '(mousedown)': 'panes.focus(paneId())',
    '(dragover)': 'onDragOver($event)',
    '(dragleave)': 'onDragLeave($event)',
    '(drop)': 'onDrop($event)',
  },
})
export class PaneLeaf {
  protected readonly panes = inject(PaneService);
  protected readonly tabDrag = inject(TabDragService);
  private readonly editor = inject(EditorService);
  private readonly docKinds = inject(DocKindRegistry);
  private readonly paneDrop = inject(PaneDropService);
  private readonly diagrams = inject(DiagramChangesService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly paneId = input.required<string>();

  protected readonly pane = computed(() => this.panes.pane(this.paneId()));
  protected readonly activeDoc = computed(() => this.editor.docFor(this.pane()?.active ?? null));

  /**
   * The active doc's `DocKindRegistry` contribution, if its kind is neither
   * of the base kinds. `null` marks a kind that is *not registered* -- a
   * plugin tab whose plugin is disabled (the session drops those on
   * restore; this state is the live safety net).
   */
  protected readonly pluginDocKind = computed(() => {
    const kind = this.activeDoc()?.kind;
    return kind === undefined || kind === 'text' || kind === 'image' || kind === 'pdf'
      ? undefined
      : this.docKinds.get(kind) ?? null;
  });

  /**
   * req-832 (board J): the tab shows a diagram Pia changed — the row and what changed in colour — in place of its own
   * view while the change waits: the active tab's diagram, when it is this pane's.
   */
  protected readonly diagramChange = computed(() => {
    const active = this.pane()?.active ?? null;
    return active !== null && this.editor.activePath() === active && this.diagrams.target() !== null && this.diagrams.cards().length > 0;
  });

  /** A band entry draws no tab strip of its own (req-763): the bar over the band names it. A docked pane keeps its strip. */
  protected readonly ringColumn = computed(() => this.panes.areaOf(this.paneId()) !== null);

  protected readonly focused = computed(() => this.panes.focusedId() === this.paneId());

  /** A tab is being dragged over this pane's body (not its strip) -- show the wash. */
  protected readonly isBodyDropTarget = computed(() => {
    const t = this.tabDrag.dropTarget();
    return !!t && t.kind === 'body' && t.paneId === this.paneId();
  });

  /** A file drag is hovering this pane's body (not its text) -- show the wash. */
  protected readonly fileDropActive = signal(false);

  protected onDragOver(event: DragEvent): void {
    if (ownsDrop(event.target) || !this.paneDrop.canOpen(event.dataTransfer)) {
      return;
    }
    event.preventDefault(); // required for `drop` to fire here instead of navigating
    this.fileDropActive.set(true);
  }

  protected onDragLeave(event: DragEvent): void {
    // Ignore the boundary crossings between child elements -- only clear
    // once the pointer has actually left the pane.
    if (event.relatedTarget instanceof Node && this.host.contains(event.relatedTarget)) {
      return;
    }
    this.fileDropActive.set(false);
  }

  protected onDrop(event: DragEvent): void {
    this.fileDropActive.set(false);
    if (ownsDrop(event.target) || !this.paneDrop.canOpen(event.dataTransfer)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    void this.paneDrop.openFromDrop(this.paneId(), event.dataTransfer);
  }
}

function ownsDrop(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(OWNS_DROP) !== null;
}
