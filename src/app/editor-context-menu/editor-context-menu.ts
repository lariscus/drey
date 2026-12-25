// i18n: catalog
import { ChangeDetectionStrategy, Component, HostListener, computed, inject } from '@angular/core';
import { EditorView } from '@codemirror/view';
import { MenuService } from '../titlebar';
import { EditorService } from '../services/editor.service';
import { OverlayGuardDirective } from '../services/overlay-guard.directive';
import { EditorContextMenuRegistry } from '../plugin-host';
import { Icon, type IconName } from '../icons/icon';
import { I18nPipe } from '../i18n';
import { KeybindingService } from '../keybindings';
import { linkAt, removeLinkEdit, type LinkAt } from '@markdown-surface/link-at';
import { linkOpener } from '@markdown-surface/link-open';
import { TABLE_OPS, applyTableEdit, tableAt, tableOpAllowed, type TableOp } from '@markdown-surface/table-edit';
import { dispatchEdit } from '@markdown-surface/toolbar-dispatch';
import { hasCellRect, tableClip, writeClip } from '@markdown-surface/live-preview/table-cell-select';
import type { ContextMenuItem } from '../../../shared/plugin-api/renderer';
import { tagAt } from '../editor/tags';
import { EditorPrefsService } from '../editor/editor-prefs.service';
import { EditorContextMenuService } from './editor-context-menu.service';
import { contextMenuGroups } from './context-menu-groups';

/** One row of the table group: its operation, catalog label and whether a separator leads it. */
interface TableRow {
  readonly op: TableOp;
  readonly label: string;
  readonly enabled: boolean;
  readonly separated: boolean;
}

const TABLE_LABELS: Readonly<Record<TableOp, string>> = {
  rowAbove: 'editor.menu.row_above',
  rowBelow: 'editor.menu.row_below',
  colLeft: 'editor.menu.col_left',
  colRight: 'editor.menu.col_right',
  deleteRow: 'editor.menu.delete_row',
  deleteCol: 'editor.menu.delete_col',
  deleteTable: 'editor.menu.delete_table',
};

/**
 * The editor's right-click menu (req-468, board *Editor toolbar*), rendered at App level:
 * actions on what the click is on, never formatting or note actions (those are the toolbar and its …
 * menu). Cut / Copy / Paste / Select all -- routed through `MenuService.execEdit` with the view of the
 * clicked surface, Cut and Copy disabled without a selection -- then by what was clicked: the actions
 * on the selection (*Add comment*; contributed with `group:
 * 'selection'`), the table group in a table (insert rows and columns, delete row, column, table), the
 * link group on a link (Open, Edit, Copy, Remove link), and the element rows plugins contribute (an
 * image's *Recognize text*). The one row that is not an action on the click is the last: *Formatting
 * toolbar* pins or releases the note editor's strip (req-728) -- with the strip off by default, this
 * menu is one of its doors.
 */
@Component({
  selector: 'app-editor-context-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [OverlayGuardDirective, Icon, I18nPipe],
  templateUrl: './editor-context-menu.html',
  styleUrl: './editor-context-menu.css',
})
export class EditorContextMenu {
  protected readonly svc = inject(EditorContextMenuService);
  protected readonly menu = inject(MenuService);
  protected readonly editor = inject(EditorService);
  protected readonly keys = inject(KeybindingService);
  private readonly contributions = inject(EditorContextMenuRegistry);
  private readonly prefs = inject(EditorPrefsService);

  /** The CodeMirror view the open menu sits on; null for an image tab or while closed. */
  private readonly view = computed<EditorView | null>(() => (this.svc.anchor() === null ? null : this.svc.resolveView()));

  /** The clicked surface has selected text: Cut and Copy work, the selection group shows. */
  protected readonly hasSelection = computed(() => {
    this.svc.anchor(); // read per open: the view object stays the same while its selection changes
    const view = this.view();
    return view !== null && !view.state.selection.main.empty;
  });

  /** Copy works on selected text and on a cell rectangle in a rendered table (req-596). */
  protected readonly canCopy = computed(() => {
    this.svc.anchor();
    const view = this.view();
    return this.hasSelection() || (view !== null && hasCellRect(view));
  });

  protected readonly onImage = computed(() => this.svc.menuTarget()?.surface === 'image');

  /** A read-only surface (View mode, a ticket's reading view, the manual): no Cut, Paste or edits. */
  protected readonly readOnly = computed(() => {
    this.svc.anchor();
    return this.view()?.state.readOnly === true;
  });

  protected readonly groups = computed(() => {
    const target = this.svc.menuTarget();
    if (this.svc.anchor() === null || target === null) {
      return { selection: [], element: [] };
    }
    return contextMenuGroups(this.contributions.groupedItems(target), this.hasSelection());
  });

  /** The view the table and link rows edit: an editable Markdown surface. */
  private readonly editView = computed<EditorView | null>(() => {
    const view = this.view();
    const target = this.svc.menuTarget();
    if (view === null || target === null || target.surface !== 'editor' || view.state.readOnly) {
      return null;
    }
    return target.docPath === null || this.editor.isMarkdown(target.docPath) ? view : null;
  });

  /** Where in the text the click landed, taken at the event (a rendered table cell maps back to its source cell). */
  private readonly clickPos = computed<number | null>(() => (this.view() === null ? null : this.svc.textPos()));

  /**
   * *Formatting toolbar* closes the menu (req-728): the clicked surface is a pane editor's that takes
   * formatting -- the table and link rows' rule -- never an image tab, a composer or a plugin's view,
   * whose strip is not the preference's.
   */
  protected readonly toolbarRow = computed(() => {
    const target = this.svc.menuTarget();
    return target?.surface === 'editor' && target.docPath !== null && this.editView() !== null;
  });

  /** Pins or releases the strip; the menu closes first, as after every row. */
  protected toggleToolbar(): void {
    this.close();
    this.prefs.toggleToolbar();
  }

  protected readonly tableRows = computed<readonly TableRow[]>(() => {
    const view = this.editView();
    const pos = this.clickPos();
    if (view === null || pos === null) {
      return [];
    }
    const table = tableAt(view.state.doc.toString(), pos);
    if (table === null) {
      return [];
    }
    return TABLE_OPS.map((op) => ({ op, label: TABLE_LABELS[op], enabled: tableOpAllowed(table, op), separated: op === 'deleteRow' }));
  });

  /** The table under the click, read-only surfaces included: *Copy table* and *Copy as text with tabs* (req-596). */
  protected readonly tableFrom = computed<number | null>(() => {
    const view = this.view();
    const pos = this.clickPos();
    return view === null || pos === null ? null : (tableAt(view.state.doc.toString(), pos)?.from ?? null);
  });

  /** The link under the click; read-only surfaces still open and copy it. */
  protected readonly link = computed<LinkAt | null>(() => {
    const view = this.view();
    const pos = this.clickPos();
    return view === null || pos === null || this.tableFrom() !== null ? null : linkAt(view.state, pos);
  });

  /** The topic under the click: its page, and the way to the search. */
  protected readonly tag = computed<string | null>(() => {
    const view = this.view();
    const pos = this.clickPos();
    const target = this.svc.menuTarget();
    if (view === null || pos === null || target?.surface !== 'editor' || (target.docPath !== null && !this.editor.isMarkdown(target.docPath))) {
      return null;
    }
    return tagAt(view.state, pos);
  });

  protected runForTag(command: 'topic.open' | 'search.open'): void {
    const tag = this.tag();
    this.close();
    this.keys.run(command, { tag });
  }

  protected readonly canOpenLink = computed(() => this.view()?.state.facet(linkOpener) != null);
  protected readonly canEditLink = computed(() => this.editView() !== null);
  protected readonly canRemoveLink = computed(() => {
    const link = this.link();
    return link !== null && this.editView() !== null && link.kind !== 'bare';
  });

  /** A contributed row's shortcut, from the command it names (the user's binding, not a copy). */
  protected keyOf(item: ContextMenuItem): string {
    return item.commandId === undefined ? '' : this.keys.hint(item.commandId);
  }

  protected iconOf(item: ContextMenuItem): IconName | null {
    return (item.icon as IconName | undefined) ?? null;
  }

  // Close the menu (and its full-screen backdrop) FIRST, then run the action: a throwing action
  // must not leave the backdrop covering the app. The view is resolved BEFORE closing (close()
  // drops the target), so every row lands on the right-clicked editor.
  protected edit(kind: 'cut' | 'copy' | 'paste' | 'selectAll'): void {
    const view = this.svc.resolveView();
    this.close();
    this.menu.execEdit(kind, view);
  }

  protected table(op: TableOp): void {
    const view = this.editView();
    const pos = this.clickPos();
    this.close();
    if (view === null || pos === null) {
      return;
    }
    const edit = applyTableEdit(view.state.doc.toString(), pos, op);
    if (edit !== null) {
      dispatchEdit(view, edit);
    }
  }

  /** Copies the cell rectangle in the clicked table, or the whole table: Markdown and HTML, or tab-separated text. */
  protected copyTable(format: 'markdown' | 'tsv'): void {
    const view = this.view();
    const from = this.tableFrom();
    this.close();
    const clip = view === null || from === null ? null : tableClip(view, from);
    if (clip !== null) {
      writeClip(format === 'tsv' ? clip.tsv : clip.markdown, format === 'tsv' ? null : clip.html);
    }
  }

  protected openLink(): void {
    const opener = this.view()?.state.facet(linkOpener) ?? null;
    const link = this.link();
    this.close();
    if (opener !== null && link !== null) {
      opener(link.href);
    }
  }

  /** *Edit link*: the target is selected in the source, where Live Preview shows it for typing. */
  protected editLink(): void {
    const view = this.editView();
    const link = this.link();
    this.close();
    if (view !== null && link !== null) {
      view.dispatch({ selection: { anchor: link.urlFrom, head: link.urlTo }, scrollIntoView: true });
      view.focus();
    }
  }

  protected copyLink(): void {
    const link = this.link();
    this.close();
    if (link !== null) {
      void navigator.clipboard?.writeText(link.href.replace(/^mailto:/i, ''));
    }
  }

  protected removeLink(): void {
    const view = this.editView();
    const link = this.link();
    this.close();
    const edit = view === null || link === null ? null : removeLinkEdit(view.state, link);
    if (view !== null && edit !== null) {
      dispatchEdit(view, edit);
    }
  }

  protected runItem(item: ContextMenuItem): void {
    this.close();
    if (item.disabled !== true) {
      item.run();
    }
  }

  protected close(): void {
    this.svc.close();
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.close();
  }
}
