import {
  AfterViewInit,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  OnDestroy,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Transaction, type StateEffect } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { editorFontFamilyStacks } from '../../../shared/app-config';
import type { MenuContribution, MetaBarItem } from '../../../shared/plugin-api/renderer';
import { CaretMemory, EditorService, EditorViewMode, NewEntryRequest } from '../services/editor.service';
import { HistoryService } from '../history';
import { KeybindingService } from '../keybindings';
import { SkillLine } from '../skills';
import { ChangeBar, ProposalBar } from '../changes';
import { CommentsService, ProposalsService, ReviewMenu } from '../comments';
import { PagerService } from '../panes';
import { EditorContextMenuRegistry, MenuContributionsService, MetaBarItemsService, MetaBarMenusService } from '../plugin-host';
import { PaneService } from '../panes';
import { SettingsService } from '../services/settings.service';
import { SpellcheckService } from '../services/spellcheck.service';
import { NgTemplateOutlet } from '@angular/common';
import { I18nPipe, I18nService } from '../i18n';
import { Icon, type IconName } from '../icons/icon';
import { caretBehindLeadingTable } from '@markdown-surface/live-preview/leading-table';
import { EditorPrefsService } from './editor-prefs.service';
import { LinkFollower, WikilinkService } from './wikilinks';
import { MarkdownSurface, type ReviewRoom } from './markdown-surface/markdown-surface';
import { undoOf } from './markdown-surface/undo-memory';
import { MarkdownToolbar } from './markdown-toolbar';
import { EditorModeSwitch } from './mode-switch/mode-switch';
import { PlantUmlView } from './plantuml-view/plantuml-view';
import { isPlantUmlPath } from '../../../shared/plantuml-source';
import { textColourAt, type TextColour } from '@markdown-surface/text-colour';
import { documentMenuRows } from '../editor-context-menu/context-menu-groups';
import type { SlashFormattingToolbar } from './slash-commands';
import type { ToolbarDocumentRow } from './toolbar-items';
import { MENU_SHORT_PX, MetaBarMenuButton, menuWordsPx } from './meta-bar-menu/meta-bar-menu';
import { metaBarActionsOf, metaBarLinesOf, type MetaBarAction } from './meta-bar-actions';
import { revealLine } from './revealed-line';

/** The path's distance from the pane's edge while the text column gives no reading: the bar's own margin. */
const PATH_EDGE = 16;

/**
 * The column's parts whose size moves it: the scroller's content box (a scrollbar), the gutters, the column and the
 * line-number column (D-326: the gutters' own width is fixed, only the number column goes from display none to shown).
 */
const COLUMN_PARTS = ['.cm-scroller', '.cm-gutters', '.cm-lineNumbers', '.cm-content'] as const;

/**
 * One pane's document editor (ADR-0037): hosts one `MarkdownSurface` (the
 * shared CodeMirror component -- ADR-0009)
 * bound to *this pane's* shown document (`shownPath` / `shownDoc`, from
 * `PaneService.pane(paneId)`), and owns everything document-shaped around
 * it: syncing that document's buffer, the meta bar's menus, and quick-capture
 * / capture-input entries. Save (`Ctrl+S` / `Ctrl+Shift+S`) is an app-wide
 * command (`App`) that acts on the *focused* pane -- see `EditorService`'s
 * doc comment.
 *
 * Global per-id requests (`newEntryRequest`, `insertRequest`) are gated on
 * `PaneService.focusedId() === paneId()`: every open pane's `Editor` sees
 * the same request, but only the focused one should act on it, or a quick
 * capture / assistant insert would land in every pane at once.
 * `revealRequest` needs no such gate -- it is scoped by path instead
 * (`loadedPath === request.path`), and a path lives in exactly one pane.
 *
  * Three modes over the one always-visible surface, switched from the meta
  * bar's mode button (`EditorModeSwitch`, req-373): **live** (Live Preview decorations), **view** (read-only through
  * the same engine, links open on a plain click) and **source** (raw
  * Markdown, the escape hatch). The mode travels through the surface's
  * `mode` input.
 *
 * Multi-tab (ADR-0003): one view per pane; a tab switch within the pane
 * swaps its document via `loadActiveDoc()`. The caret and, while the text
 * is the same, the undo history are remembered per doc key for the
 * whole app session (surviving even a clean tab's
 * replacement) and replayed into every fresh state, also in the editor of
 * another area the tab was moved to, an explicit reveal
 * (link click, search hit) still winning. Entering a tab also focuses the
 * editor, so typing lands in the document without a click first.
 */
@Component({
  selector: 'app-editor',
  templateUrl: './editor.html',
  styleUrl: './editor.css',
  imports: [ChangeBar, EditorModeSwitch, I18nPipe, Icon, MarkdownSurface, MarkdownToolbar, MetaBarMenuButton, NgTemplateOutlet, PlantUmlView, ProposalBar, ReviewMenu, SkillLine],
  host: {
    // Editor typeface (Settings -> Appearance). Re-points the two font vars
    // on this host only, so the document editor's body + headings follow the
    // choice while the sidebar, drawer and assistant panel stay on the app
    // defaults. `editor-theme.ts` reads `--drey-heading-font` for headings.
    '[style.--font-sans]': 'fontStacks().body',
    '[style.--drey-heading-font]': 'fontStacks().heading',
    // This host's open document (vault-relative), for surface-scoped
    // behaviour that keys off the DOM (the context menu's click
    // target). Removed while no document is shown.
    '[attr.data-drey-doc]': 'shownPath()',
  },
})
export class Editor implements AfterViewInit, OnDestroy {
  protected readonly editor = inject(EditorService);
  protected readonly settings = inject(SettingsService);
  protected readonly history = inject(HistoryService);
  protected readonly keys = inject(KeybindingService);
  protected readonly menuContributions = inject(MenuContributionsService);
  /** Whether the formatting strip is pinned into the meta bar (persisted per machine). */
  protected readonly prefs = inject(EditorPrefsService);
  private readonly panes = inject(PaneService);
  private readonly spellcheck = inject(SpellcheckService);
  private readonly wikiLinks = inject(WikilinkService);
  private readonly links = inject(LinkFollower);
  private readonly contextMenu = inject(EditorContextMenuRegistry);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  /** The meta bar (`editor.html`): the path's inset is read against it. */
  private readonly bar = viewChild<ElementRef<HTMLElement>>('bar');
  /** The inset last written to the host as `--path-inset`; `null` before the first reading. */
  private pathInset: number | null = null;

  /** Which pane this editor belongs to (ADR-0037) -- set once by `PaneLeaf`. */
  readonly paneId = input.required<string>();
  /** The vault-relative path *this pane* currently shows (its own active tab). */
  protected readonly shownPath = computed<string | null>(
    () => this.panes.pane(this.paneId())?.active ?? null,
  );
  /** A skill's path in two parts: every skill's file has the same name, so the folder it lies in stays readable where the rest does not. */
  protected readonly shownSkill = computed(() => {
    const [, folders, file] = /^(.*\/)([^/]+\/SKILL\.md)$/i.exec(this.shownDoc()?.path ?? this.shownPath() ?? '') ?? [];
    return folders === undefined || file === undefined ? null : { folders, file };
  });
  private readonly metaBarItemsService = inject(MetaBarItemsService);
  private readonly metaBarMenusService = inject(MetaBarMenusService);
  protected readonly comments = inject(CommentsService);
  protected readonly proposals = inject(ProposalsService);
  private readonly pager = inject(PagerService);
  private readonly i18n = inject(I18nService);
  /**
   * req-831, req-832: where this pane's cards of the comments and changes stand — in the lane where it is the
   * column he works in and the width leaves room (`PagerService.laneKey`), in the text where it is that column and
   * the width does not (`PagerService.workedKey`), nowhere in another column.
   */
  protected readonly reviewRoom = computed<ReviewRoom>(() =>
    this.pager.laneKey() === this.paneId() ? 'lane' : this.pager.workedKey() === this.paneId() ? 'inline' : 'none',
  );
  /** The lines plugins set for the shown document (SDK 1.69). */
  protected readonly metaBarItems = computed(() =>
    this.metaBarItemsService.itemsFor(this.shownDoc()?.vaultId ?? null, this.shownDoc()?.path ?? ''),
  );
  protected readonly menuShortPx = MENU_SHORT_PX;
  protected readonly menuWordsPx = menuWordsPx;
  /** The menus plugins hang into the shown document's head (SDK 1.245). */
  protected readonly metaBarMenus = computed(() => this.metaBarMenusService.menusFor(this.shownDoc()?.vaultId ?? null, this.shownDoc()?.path ?? ''));
  /** Whether the formatting strip sits in the meta bar: then the bar has no room for a plugin's line. */
  protected readonly stripPinned = computed(
    () =>
      this.prefs.toolbar() &&
      this.editor.isMarkdown(this.shownPath()) &&
      (this.shownDoc()?.viewMode ?? 'live') !== 'view',
  );
  /** req-679: the items' text, after the path (the buttons are {@link metaBarActions}). */
  protected readonly metaBarLines = computed(() => metaBarLinesOf(this.metaBarItems()));
  /** req-679: the bar's actions at its right end, icon-only — the plugins' buttons (*Hand to Pia* went with req-699). */
  protected readonly metaBarActions = computed<readonly MetaBarAction[]>(() =>
    metaBarActionsOf({
      items: this.metaBarItems(),
      lookup: (key, params) => this.i18n.lookup(key, params),
    }),
  );
  protected metaItemTail(item: MetaBarItem, key: string): string {
    return this.i18n.lookup(key, item.params);
  }
  protected metaItemText(item: MetaBarItem): string {
    return this.i18n.lookup(item.labelKey, item.params);
  }
  /** The `OpenDoc` for `shownPath`, or null. */
  protected readonly shownDoc = computed(() => this.editor.docFor(this.shownPath()));

  /** req-654c: the shown tab is a `.puml` / `.plantuml` file (View shows its diagram, Source its text). */
  protected readonly plantUmlFile = computed(() => isPlantUmlPath(this.shownDoc()?.path ?? this.shownPath() ?? ''));
  protected readonly plantUmlModes = ['view', 'source'] as const;
  /** The source to draw while a PlantUML file is in View mode, else `null`. */
  protected readonly plantUmlShown = computed(() => {
    const doc = this.shownDoc();
    return this.plantUmlFile() && doc?.kind === 'text' && doc.viewMode === 'view' ? doc.bufferContent : null;
  });

  /**
   * Passed to the surface: a `Ctrl`/`Cmd`-click on a Markdown link. Web /
   * mail targets open in the OS default handler; a `file:` link opens the
   * document in its own program; a vault-relative path opens as a tab
   * (or, for a document type, in its own program too). An arrow function
   * so it keeps `this`.
   */
  protected readonly activateLink = (href: string): void => this.links.follow(href, this.shownDoc());

  /**
   * A `Ctrl`/`Cmd`-click on a `[[wikilink]]` (req-20): resolve against this
   * pane's note -- in ITS vault (ADR-0051) -- sibling-first for ambiguous
   * basenames, open at the `#heading` anchor when given, create the note
   * when nothing resolves (in the linking note's vault). An arrow function
   * so it keeps `this` when the extension calls it.
   */
  protected readonly activateWikilink = (target: string, anchor: string | null): void => {
    void this.wikiLinks.open(
      target,
      anchor,
      this.shownDoc()?.vaultId ?? null,
      this.shownDoc()?.path ?? null,
    );
  };

  /**
   * The document is spellchecked as you type, like the entry drawer. Past
   * `FULL_SCAN_LIMIT` the extension follows the viewport instead of
   * scanning the whole note on every pause.
   */
  protected readonly spellcheckSource = this.spellcheck.makeSource();

  protected readonly surface = viewChild.required(MarkdownSurface);
  /** The same surface as an optional query: readable before the view exists (the toolbar's paragraph label reads it). */
  private readonly surfaceQuery = viewChild(MarkdownSurface);

  /** Path whose text CodeMirror currently holds -- distinguishes a tab switch from an in-place reload. */
  private loadedPath: string | null = null;
  /**
   * Frontmatter fold state per document path (ADR-0009): the single reused
   * CodeMirror view can't hold per-tab state itself, so a tab switch saves
   * the outgoing tab's state here and replays the incoming tab's.
   */
  private readonly frontmatterFoldByPath = new Map<string, boolean>();
  /** Set once the child surface's view exists (its ngAfterViewInit runs before ours). */
  private surfaceReady = false;
  /**
   * The surface's CodeMirror view, cached when it appears: `ngOnDestroy`
   * must be able to read its (still queryable) selection without going
   * through the viewChild query, which may already be torn down.
   */
  private currentView: EditorView | undefined;

  /** `--font-sans` / `--drey-heading-font` overrides for the chosen editor typeface. */
  protected readonly fontStacks = computed(() =>
    editorFontFamilyStacks(this.settings.editorFontFamily()),
  );

  private get view(): EditorView | undefined {
    return this.surfaceReady ? this.surface().view : undefined;
  }

  /** Whether this pane currently has focus -- gates the global per-id requests below. */
  private get isFocusedPane(): boolean {
    return this.panes.focusedId() === this.paneId();
  }

  /** Previous `isFocusedPane` value, for the "pull the caret in on focus gain" effect. */
  private wasFocused = false;

  constructor() {
    // Load this pane's shown document into CodeMirror whenever it changes
    // (switching tabs keeps each buffer's unsaved text) or its saved
    // content changes (right after a save). Both signals are read so the
    // effect subscribes; the guard in loadActiveDoc() makes the common
    // no-op case cheap and prevents an echo when the user is typing.
    effect(() => {
      this.shownPath();
      this.shownDoc()?.savedContent;
      this.loadActiveDoc();
    });

    // New-entry requests: the quick-capture hotkey (no text) and the bottom
    // capture input (with text). Only the focused pane acts -- every open
    // pane sees the same request id. The just-mounting case is picked up in
    // ngAfterViewInit (the view may not exist yet when a request lands).
    effect(() => {
      const request = this.editor.newEntryRequest();
      if (this.view && this.isFocusedPane) {
        this.applyNewEntryRequest(request);
      }
    });

    // The note assistant's "insert into note" arrow: drop the card text in
    // at the caret (replacing any selection). Focused pane only, same as above.
    effect(() => {
      const request = this.editor.insertRequest();
      if (this.view && this.isFocusedPane) {
        this.applyInsertRequest(request);
      }
    });

    // Reveal requests from the tag-search panel: jump the caret to a line
    // once that file's buffer is actually in the view. Scoped by path, not
    // focus -- a path lives in exactly one pane, so exactly one `Editor`
    // instance's `loadedPath` will ever match.
    effect(() => {
      const request = this.editor.revealRequest();
      this.shownDoc()?.bufferContent; // re-run after the load settles
      if (this.view && this.loadedPath === request.key) {
        this.applyRevealRequest(request);
      }
    });

    // A help document or a file shown to read only takes no typing.
    effect(() => this.applyInputLock());

    // Re-judge the open document when the spelling settings change; the
    // extension itself only reacts to text edits.
    effect(() => {
      this.spellcheck.enabled();
      this.spellcheck.language();
      this.spellcheck.autoDetect();
      if (this.surfaceReady) {
        this.surface().recheckSpelling();
      }
    });

    // When this pane gains focus (F6 / the Split command / a click on
    // another pane) pull the caret into its editor -- otherwise keystrokes
    // still go to the pane you just left. Skipped on the first run and
    // while there is only one pane, so app-start focus is unchanged.
    effect(() => {
      const focused = this.isFocusedPane;
      const multiPane = this.panes.paneIds().length > 1;
      if (focused && !this.wasFocused && multiPane) {
        this.view?.focus();
      }
      this.wasFocused = focused;
    });

    // The path starts on the text column's left edge (req-728): read once
    // the surface's view exists, then whenever a part that moves the column
    // changes size -- the pane resizes, a scrollbar comes or goes (the
    // scroller's content box), line numbers are switched on or off (the
    // gutters), the readable line is turned off (the column itself) -- and
    // after a document loads or reloads into the view (`loadActiveDoc`).
    afterNextRender({
      mixedReadWrite: () => {
        this.syncPathInset();
        this.watchColumnParts();
        this.destroyRef.onDestroy(() => this.columnObserver?.disconnect());
      },
    });
  }

  /** The observer of {@link watchColumnParts}. */
  private columnObserver: ResizeObserver | null = null;

  /**
   * Observes the column's parts as they stand now. The surface builds its DOM after the first render and again when
   * a document loads into it, so the parts are looked up anew each time (D-326: the first lookup found none of
   * the gutters the toggle later changes).
   */
  private watchColumnParts(): void {
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    this.columnObserver ??= new ResizeObserver(this.syncPathInset);
    this.columnObserver.disconnect();
    for (const selector of COLUMN_PARTS) {
      const part = this.host.nativeElement.querySelector(selector);
      if (part !== null) {
        this.columnObserver.observe(part);
      }
    }
  }

  /**
   * Pushes the shown document's input lock onto the surface, with its
   * reason (D-100). Also called once the surface exists -- the effect's
   * first run precedes it. An in-app help document (ADR-0070) is
   * non-editable in every mode: its 'view' mode already holds
   * `EditorState.readOnly`, the `help` lock additionally pins
   * `EditorView.editable` so no mode swap could ever re-enable input, and
   * refuses undo. An external file its route shows read-only (SDK 1.179) is
   * locked the same way (`read-only`), as is a file that is not UTF-8.
   */
  private applyInputLock(): void {
    const path = this.shownPath();
    const reason = this.editor.isHelpDoc(path)
      ? 'help'
      : this.editor.takesNoText(path)
        ? 'read-only'
        : null;
    if (this.surfaceReady) {
      this.surface().setInputLock(reason);
    }
  }

  ngAfterViewInit(): void {
    this.surfaceReady = true;
    this.currentView = this.surface().view;
    this.leaveScreen = this.editor.addShownEditor(() => this.recordViewport());
    this.loadActiveDoc();
    this.applyInputLock();
    // A request may have arrived while this component was still mounting
    // (hotkey or capture on a not-yet-open file) -- the effect ran with no
    // view. Apply whatever is pending now.
    if (this.isFocusedPane) {
      this.applyNewEntryRequest(this.editor.newEntryRequest());
    }
    // A pane created by "Split right/down" mounts already focused: the
    // focus-gain effect above ran before this view existed, so land the
    // caret here now.
    if (this.isFocusedPane && this.panes.paneIds().length > 1) {
      this.view?.focus();
    }
  }

  /** Takes this editor off the list of `EditorService.addShownEditor`. */
  private leaveScreen: (() => void) | null = null;

  private recordViewport(): void {
    const view = this.currentView;
    if (!view || this.loadedPath === null) {
      return;
    }
    // A view that already left the document has no scroll position any more: the one recorded before it left stands.
    const before = this.editor.caretFor(this.loadedPath);
    if (!view.dom.isConnected && before?.head === view.state.selection.main.head) {
      this.editor.recordCaret(this.loadedPath, { ...before, undo: undoOf(view.state) });
      return;
    }
    this.editor.recordCaret(this.loadedPath, this.viewportMemory(view));
  }

  ngOnDestroy(): void {
    this.leaveScreen?.();
    this.cancelScrollRestore();
    if (this.insetFrame !== null) {
      cancelAnimationFrame(this.insetFrame);
      this.insetFrame = null;
    }
    // A destroyed pane (closed, docked elsewhere, app teardown) can no
    // longer capture on a tab switch -- record the shown document's
    // viewport so reopening it lands where the user left it (milestone
    // 50). The cached view reference still works even if the surface is
    // already gone; a destroyed CodeMirror view keeps a readable state.
    this.recordViewport();
  }

  /**
   * The text after an edit goes to the document CodeMirror holds. The shown path can be ahead of it: a tab switch is
   * known at once and loaded with the next render, and what is typed until then belongs to the text on the screen.
   */
  protected takeText(text: string): void {
    if (this.loadedPath !== null) {
      this.editor.updateBuffer(this.editor.keyNow(this.loadedPath), text);
    }
  }

  protected chooseMode(mode: EditorViewMode): void {
    this.editor.setViewMode(mode, this.shownPath() ?? undefined);
  }

  /** The caret's line (a signal of the surface): the toolbar's paragraph label follows the caret. */
  protected readonly currentLine = (): string | null => this.surfaceQuery()?.caretLine() ?? null;

  /** The colour at the selection, for the text-colour picker's mark. */
  protected readonly currentColour = (): TextColour | null => {
    const view = this.view;
    if (!view) {
      return null;
    }
    const { from, to } = view.state.selection.main;
    return textColourAt(view.state.doc.toString(), from, to);
  };

  /** The document takes formatting: an editable Markdown view (the toolbar and … → Formatting). */
  protected readonly formattingOn = computed(
    () => this.editor.isMarkdown(this.shownPath()) && (this.shownDoc()?.viewMode ?? 'live') !== 'view',
  );

  /**
   * The slash menu's door to the formatting strip (req-728): `/` →
   * *Formatting toolbar* cuts the typed command and turns the pin; the
   * entry's detail line says which way it turns.
   */
  protected readonly slashToolbar: SlashFormattingToolbar = {
    pinned: () => this.prefs.toolbar(),
    label: this.i18n.lookup('editor.toolbar.show_toolbar'),
    pinDetail: this.i18n.lookup('editor.slash.toolbar_pin'),
    unpinDetail: this.i18n.lookup('editor.slash.toolbar_unpin'),
    toggle: () => this.prefs.toggleToolbar(),
  };

  /**
   * Puts the meta bar's path on the text column's left edge (req-728) --
   * the observer's sink and the spec's seam. The column is centred by CSS
   * and moved by the gutters and by a scrollbar, so its edge is read from
   * the layout: the content box's left inside the bar, plus the content's
   * own padding. It is written straight to the host as `--path-inset`
   * (`editor.css`), in the observer's callback -- before the frame is
   * painted, with no turn through change detection. Without a reading (no
   * column laid out, a PlantUML diagram in its place, a headless DOM) the
   * path keeps the bar's own margin.
   */
  readonly syncPathInset = (): void => {
    const bar = this.bar()?.nativeElement;
    const content = this.host.nativeElement.querySelector<HTMLElement>('.cm-content');
    let inset = PATH_EDGE;
    if (bar !== undefined && content !== null) {
      const box = content.getBoundingClientRect();
      const padding = Number.parseFloat(getComputedStyle(content).paddingLeft);
      const edge = box.left - bar.getBoundingClientRect().left + padding;
      if (box.width > 0 && Number.isFinite(edge)) {
        inset = Math.max(PATH_EDGE, Math.round(edge * 100) / 100);
      }
    }
    if (inset !== this.pathInset) {
      this.pathInset = inset;
      this.host.nativeElement.style.setProperty('--path-inset', `${inset}px`);
    }
  };

  /** Bumped each time … opens, so {@link documentRows} asks the plugins' providers again (req-678). */
  protected readonly moreOpenings = signal(0);

  /**
   * The … menu's *Document* group (req-468): the note's own actions, then the rows plugins add to the
   * meta bar's menu (`editor-more`) and their `document` context-menu rows (*Git history…*).
   */
  protected readonly documentRows = computed<readonly ToolbarDocumentRow[]>(() => {
    this.moreOpenings(); // req-678: the plugin rows are asked again per open, as the context menu asks them
    const path = this.shownPath();
    if (path === null) {
      return [];
    }
    const t = (key: string): string => this.i18n.lookup(key);
    const isHelp = this.editor.isHelpDoc(path);
    const markdown = this.editor.isMarkdown(path);
    const rows: ToolbarDocumentRow[] = [];
    if (!isHelp && markdown) {
      rows.push({ label: t('editor.document.export_pdf'), icon: 'file-text', key: '', run: () => void this.editor.exportPdf(path) });
    }
    if (!isHelp && this.history.canShow(path)) {
      rows.push({ label: t('editor.document.history'), icon: 'history', key: '', run: () => void this.history.show(path) });
    }
    if (!isHelp) {
      rows.push({ label: t('editor.document.save_as'), icon: null, key: this.keys.hint('note.saveAs'), run: () => void this.editor.saveAs(path) });
    }
    rows.push({
      label: t('editor.line_numbers'),
      icon: null,
      key: this.keys.hint('editor.toggleLineNumbers'),
      checked: this.editor.lineNumbersFor(path),
      run: () => this.editor.toggleLineNumbersFor(path),
    });
    for (const row of isHelp ? [] : this.menuContributions.itemsFor('editor-more')) {
      rows.push({ label: row.label, icon: null, key: row.commandId === undefined ? '' : this.keys.hint(row.commandId), run: () => this.runContributedRow(row) });
    }
    const target = { surface: 'editor' as const, docPath: path, target: this.host.nativeElement, lineNumber: null, lineText: null };
    for (const item of documentMenuRows(this.contextMenu.groupedItems(target))) {
      rows.push({
        label: item.label,
        icon: (item.icon as IconName | undefined) ?? null,
        key: item.commandId === undefined ? '' : this.keys.hint(item.commandId),
        disabled: item.disabled === true,
        run: () => item.run(),
      });
    }
    return rows;
  });

  /** Runs a plugin-contributed menu row; a row naming a command runs that command. */
  private runContributedRow(row: MenuContribution): void {
    if (row.run !== undefined) {
      row.run();
    } else if (row.commandId !== undefined) {
      this.keys.run(row.commandId);
    }
  }

  /**
   * Starts a new daily entry at the end of the document, unless `request`
   * has already been handled. Computes the heading via
   * `EditorService.newDailyEntryEdit` against live CM state; a request
   * carrying `text` appends that text under the heading -- reusing an empty
   * trailing `## HH:mm` heading instead of stacking a second one. The
   * hotkey flow (no text) also moves focus into the editor; a capture
   * leaves focus where the user is typing.
   */
  private applyNewEntryRequest(request: NewEntryRequest): void {
    const view = this.view;
    // The claim is global (see EditorCommandsService) so a freshly mounted
    // editor can never re-apply a request an earlier instance consumed.
    if (!view || !this.editor.claimNewEntryRequest(request.id)) {
      return;
    }

    this.cancelScrollRestore();
    const docText = view.state.doc.toString();
    const edit = this.editor.newDailyEntryEdit(docText);
    const extra = request.text ? `${request.text.replace(/\s+$/, '')}\n` : '';

    if (edit || extra) {
      const at = edit?.at ?? docText.length;
      const heading = edit?.insert ?? (docText.endsWith('\n') || docText === '' ? '' : '\n');
      const insert = heading + extra;
      view.dispatch({
        changes: { from: at, insert },
        selection: { anchor: at + insert.length },
        scrollIntoView: true,
      });
    } else {
      const end = view.state.doc.length;
      view.dispatch({ selection: { anchor: end }, scrollIntoView: true });
    }
    if (!request.text) {
      view.focus();
    }
  }

  /**
   * Replaces the current selection (or inserts at the caret) with
   * `request.text` and moves the caret past it -- the assistant's
   * insert-into-note action. The buffer's `docChanged` handles the rest
   * (dirty state, save with Ctrl+S); nothing is written automatically.
   */
  private applyInsertRequest(request: { id: number; text: string }): void {
    const view = this.view;
    if (!view || !this.editor.claimInsertRequest(request.id)) {
      return;
    }
    const range = view.state.selection.main;
    view.dispatch({
      changes: { from: range.from, to: range.to, insert: request.text },
      selection: { anchor: range.from + request.text.length },
      scrollIntoView: true,
    });
    view.focus();
  }

  /** Leads to 1-based `line`: see `revealLine`. */
  private applyRevealRequest(request: { id: number; key: string; line: number }): void {
    const view = this.view;
    if (!view || !this.editor.claimRevealRequest(request.id)) {
      return;
    }
    // An explicit jump replaces the remembered viewport wholesale -- a
    // scroll restore scheduled by the load below must not fight it.
    this.cancelScrollRestore();
    const doc = view.state.doc;
    const lineNo = Math.min(Math.max(1, request.line), doc.lines);
    const anchor = doc.line(lineNo).from;
    revealLine(view, anchor);
    view.focus();
  }

  /** How many frames after a tab switch the restored viewport is checked once more. */
  private static readonly RESTORE_GUARD_FRAMES = 2;

  /**
   * Shows a tab's remembered viewport in the paint that shows its text
   * (D-183). The restore used to run in the animation frames AFTER the
   * state swap, so the swap itself was painted first -- the new text at
   * the previous tab's offset, or an unrendered stretch -- then the raw
   * offset, then the caret correction: the visible double draw. Now the
   * surface applies the offset and the leaving view's scroll snapshot and
   * measures in this very task. Inputs that reach the surface later in the
   * same change-detection pass (another mode, a plugin's frontmatter view)
   * can move line heights once more, so the layout is settled again after
   * the render -- still before the paint.
   *
   * The guard frames keep what the old chain's re-assert gave: focusing the
   * swapped editor can make the BROWSER scroll the caret into view a frame
   * later; whatever moved the viewport since, the remembered one wins. A
   * frame that finds it untouched does nothing. Cancelled by a reveal and
   * by the next restore, like the chain below.
   */
  private restoreViewport(memory: CaretMemory): void {
    this.cancelScrollRestore();
    const surface = this.surface();
    surface.restoreScroll(memory.scrollTop, memory.anchor);
    this.settleAfterRender();
    this.guardViewport(memory, Editor.RESTORE_GUARD_FRAMES);
  }

  /**
   * A load with nothing to restore (a first open, a reveal's target) is
   * measured in its own task as well, and again after the render: the
   * lines the viewport needs -- and a reveal's jump, dispatched later in
   * the same pass -- are in the first paint, not in the frame after it.
   */
  private settleLoad(): void {
    this.surface().settleLayout();
    this.settleAfterRender();
  }

  private settleAfterRender(): void {
    afterNextRender({ mixedReadWrite: () => this.surfaceQuery()?.settleLayout() }, { injector: this.injector });
  }

  private guardViewport(memory: CaretMemory, framesLeft: number): void {
    const dom = this.currentView?.scrollDOM;
    if (dom === undefined || framesLeft === 0) {
      return;
    }
    const settled = dom.scrollTop;
    this.scrollRestoreFrame = requestAnimationFrame(() => {
      this.scrollRestoreFrame = null;
      if (Math.abs(dom.scrollTop - settled) > 1) {
        this.surfaceQuery()?.restoreScroll(memory.scrollTop, memory.anchor);
      }
      this.guardViewport(memory, framesLeft - 1);
    });
  }

  /** The pending animation frame of the viewport guard above or of the in-place chain below. */
  private scrollRestoreFrame: number | null = null;

  /** How many frames the caret measurement may retry before giving up. */
  private static readonly RESTORE_RETRY_FRAMES = 5;

  /**
   * Restores the viewport after an IN-PLACE reload in animation-frame
   * steps (milestone 50; a tab switch goes through {@link restoreViewport}).
   * Frame 1 applies the raw scroll offset -- right after `setState`
   * the scroller still reports the previous document's metrics, and
   * CodeMirror measures the swapped document in its own rAF (registered
   * during `setState`, i.e. before this one), so the clamp runs against
   * settled geometry. Frame 2 RE-ASSERTS the raw offset: focusing the
   * freshly swapped editor makes the BROWSER scroll the caret into view,
   * and that implicit scroll can land after frame 1 -- whatever moved
   * the viewport since, the stored value wins. On top of the re-assert,
   * frame 2 optionally applies the caret-anchored correction: a fresh
   * state's height map is entirely ESTIMATED (`HeightMap.empty`), so the
   * raw pixel offset alone lands a few lines off in content space;
   * measuring the caret's rendered position on both ends cancels the
   * estimates out. The correction is a refinement, gated on being safely
   * measurable (`caretRel` captured, the caret inside `visibleRanges` --
   * `coordsAtPos` misbehaves off-render -- and a sub-viewport delta);
   * every failure degrades to the raw offset, never to a
   * scroll-to-caret. The chain is cancelled by a reveal
   * ({@link applyRevealRequest}) and by the next restore.
   */
  private scheduleScrollRestore(memory: CaretMemory): void {
    this.cancelScrollRestore();
    this.scrollRestoreFrame = requestAnimationFrame(() => this.applyScrollRestore(memory, 1));
  }

  private applyScrollRestore(memory: CaretMemory, frame: number): void {
    this.scrollRestoreFrame = null;
    const view = this.currentView;
    if (!view) {
      return;
    }
    const dom = view.scrollDOM;
    const clamp = (value: number): number =>
      Math.max(0, Math.min(value, dom.scrollHeight - dom.clientHeight));
    if (frame === 1) {
      dom.scrollTop = clamp(memory.scrollTop);
      this.scrollRestoreFrame = requestAnimationFrame(() => this.applyScrollRestore(memory, 2));
      return;
    }
    // The re-assert: undo any scroll that happened since frame 1 (the
    // browser's focus-scroll to the caret above all) and make CodeMirror
    // render around the remembered offset.
    dom.scrollTop = clamp(memory.scrollTop);
    if (memory.caretRel === undefined) {
      return; // nothing to anchor to -- the raw offset stands
    }
    const head = view.state.selection.main.head;
    const rendered = view.visibleRanges.some((range) => head >= range.from && head <= range.to);
    const coords = rendered ? this.caretCoords(view, head) : null;
    if (coords === null) {
      // Not rendered yet -- one more frame may see it; the re-asserted
      // raw offset stands meanwhile.
      if (frame < Editor.RESTORE_RETRY_FRAMES) {
        this.scrollRestoreFrame = requestAnimationFrame(() =>
          this.applyScrollRestore(memory, frame + 1),
        );
      }
      return;
    }
    const delta = coords.top - dom.getBoundingClientRect().top - memory.caretRel;
    if (Math.abs(delta) > dom.clientHeight) {
      return; // a delta that size is a bad measurement, not drift
    }
    dom.scrollTop = clamp(dom.scrollTop + delta);
  }

  /** `coordsAtPos` that never throws (a headless DOM lacks layout APIs). */
  private caretCoords(view: EditorView, pos: number): { top: number } | null {
    try {
      return view.coordsAtPos(pos);
    } catch {
      return null;
    }
  }

  private cancelScrollRestore(): void {
    if (this.scrollRestoreFrame !== null) {
      cancelAnimationFrame(this.scrollRestoreFrame);
      this.scrollRestoreFrame = null;
    }
  }

  /** The pending frame of {@link measureColumnSoon}. */
  private insetFrame: number | null = null;

  /** Reads the path's inset in the next frame: after a document loaded or reloaded into the view. */
  private measureColumnSoon(): void {
    if (this.insetFrame === null) {
      this.insetFrame = requestAnimationFrame(() => {
        this.insetFrame = null;
        this.watchColumnParts();
        this.syncPathInset();
      });
    }
  }

  /**
   * The leaving document's viewport (milestone 50): caret head, raw scroll
   * offset, the view's scroll snapshot -- what a tab switch restores from
   * ({@link restoreViewport}) -- and, when the caret is rendered, its
   * offset from the viewport top, which the in-place chain corrects by
   * ({@link applyScrollRestore}).
   */
  private viewportMemory(view: EditorView): CaretMemory {
    const head = view.state.selection.main.head;
    const scrollTop = view.scrollDOM.scrollTop;
    const anchor = this.scrollAnchor(view);
    const base: CaretMemory = { head, scrollTop, undo: undoOf(view.state), ...(anchor === undefined ? {} : { anchor }) };
    const coords = this.caretCoords(view, head);
    if (coords === null) {
      return base;
    }
    const rel = coords.top - view.scrollDOM.getBoundingClientRect().top;
    return Number.isFinite(rel) ? { ...base, caretRel: rel } : base;
  }

  /** The view's scroll snapshot; none from a view that already left the document (its scroller reads 0). */
  private scrollAnchor(view: EditorView): StateEffect<unknown> | undefined {
    if (!view.dom.isConnected) {
      return undefined;
    }
    try {
      return view.scrollSnapshot();
    } catch {
      return undefined;
    }
  }

  /**
   * Pushes this pane's shown document's buffer into CodeMirror. Called
   * whenever the shown path changes and after a save. Guarded so that the
   * echo from the surface's docChanged (buffer changes -> effect re-runs)
   * is a no-op, and so switching to a tab whose text CM already shows costs
   * nothing.
   */
  private loadActiveDoc(): void {
    const view = this.view;
    if (!view) {
      return;
    }
    const doc = this.shownDoc();
    // The embed-resolution identity travels WITH the content, not through a
    // template input: this effect runs in the same change-detection pass
    // that flipped the shown tab, and the incoming text's first decorations
    // must resolve against it (see `MarkdownSurface.setDocumentIdentity`).
    this.surface().setDocumentIdentity({
      path: doc?.path ?? null,
      vaultId: doc?.vaultId ?? null,
      assetBase: doc?.help?.assetBase ?? null,
    });
    const path = this.shownPath();
    const current = view.state.doc.toString();
    const next = doc?.bufferContent ?? '';
    // Same file, new text = an in-place reload (the save pipeline rewrote
    // the frontmatter). Keep the caret roughly where it was instead of
    // snapping to the top; a tab switch restores the remembered caret.
    const samePath = path === this.loadedPath;
    // A real tab switch inside a live pane (not the pane's first load) --
    // drives both the leave-capture below and the focus on entering.
    const leavingPath = !samePath && this.loadedPath !== null ? this.loadedPath : null;

    if (leavingPath !== null) {
      // Leaving a tab: remember whether its frontmatter was expanded and
      // its viewport (milestone 50) -- both replayed on the way back in.
      // The view still holds the leaving document's state here.
      this.frontmatterFoldByPath.set(leavingPath, this.surface().frontmatterExpanded());
      this.editor.recordCaret(leavingPath, this.viewportMemory(view));
    }

    // A tab switch's remembered viewport, applied once the incoming state is complete (below).
    let restore: CaretMemory | undefined;
    let freshState = false;

    // Another document with the very same text is still another document, also when the leaving one was closed:
    // it gets its own state, caret and undo history. A renamed one is the same document and keeps them.
    const otherDoc = leavingPath !== null && this.editor.keyNow(leavingPath) !== path;

    if (next !== current || otherDoc) {
      // The column may move without a resize here (a scrollbar comes with the longer
      // text): read the path's inset again once the view has measured its new content.
      this.measureColumnSoon();
      if (samePath) {
        // Same file, new text = an in-place reload (the save pipeline
        // rewrote the frontmatter -- every save of a frontmattered note
        // bumps `updated:`, a watcher reload, a tool's edit): a plain
        // undoable edit that keeps the caret where it was. The viewport
        // must survive it too (milestone 50): the full replace discards
        // CodeMirror's height map, and holding the numeric scroll offset
        // alone only works while the estimates hold -- with block widgets
        // they collapse, the browser clamps the scroller, and the view
        // ends up near the top. Capture the user's viewport before the
        // swap and replay it through the same restore chain a tab switch
        // uses -- unless the view is pinned to the bottom, where
        // stick-to-bottom stays the right destination (the streamed
        // search summary follows the tail).
        const prevHead = view.state.selection.main.head;
        const pinned = this.surface().followsTail(next);
        const memory = this.viewportMemory(view);
        this.surface().setContent(next, prevHead);
        if (!pinned) {
          this.scheduleScrollRestore(memory);
        }
      } else {
        // First load / tab switch: a fresh state. The load must not be an
        // undo event -- a second Ctrl+Z in a freshly opened tab used to
        // roll the load back and wipe the document. The undo history of
        // this very text and the viewport are remembered per doc key for the whole
        // app session (milestone 50) -- including a clean tab that was
        // replaced and reopened, and including a caret that never left
        // offset 0 (scroll-only browsing): whenever a memory EXISTS it is
        // restored below, in this same task (D-183); `loadDocument` skips
        // its show-the-top reset for the same reason. A pending reveal (a
        // link click's target line) is the whole jump instead: the
        // remembered viewport is not shown first.
        const memory = path !== null ? this.editor.caretFor(path) : undefined;
        const anchor = memory?.head ?? 0;
        this.cancelScrollRestore();
        this.surface().loadDocument(next, { anchor, keepScroll: memory !== undefined, undo: memory?.undo });
        freshState = true;
        if (!this.revealPendingFor(path)) {
          restore = memory ?? this.openBehindLeadingTable(view, path);
        }
      }
    }
    this.loadedPath = path;

    if (!samePath) {
      // Entering a tab: replay its remembered fold state (collapsed by default).
      this.surface().setFrontmatterExpanded(
        path !== null && this.frontmatterFoldByPath.get(path) === true,
      );
      // Land the caret IN the document: switching to a tab is an intent
      // to work there, so typing must work without a click into the
      // editor first. Only on a real switch -- a pane's first load (app
      // start, session restore, a freshly split pane) keeps the old
      // no-focus behavior -- and only in the pane that holds the focus: a
      // column of the band that shows another document because the band
      // moved (the arrows) is no intent to work there, and keystrokes stay
      // with the caret's column (D-194).
      if (leavingPath !== null && path !== null && this.isFocusedPane) {
        this.surface().focus();
      }
    }
    // Last, so the fold replay and the focus above are already in the
    // state the viewport is measured against.
    if (restore !== undefined) {
      this.restoreViewport(restore);
    } else if (freshState) {
      this.settleLoad();
    }
  }

  /**
   * A first open of a note that starts with a table puts the caret behind it, so the table shows rendered
   * (D-331), and keeps the top on screen: the viewport to restore, or `undefined` for any other document.
   * Source mode shows the text as it is and keeps the caret at the start.
   */
  private openBehindLeadingTable(view: EditorView, path: string | null): CaretMemory | undefined {
    if (!this.editor.isMarkdown(path) || this.shownDoc()?.viewMode === 'source') {
      return undefined;
    }
    const head = caretBehindLeadingTable(view.state.doc.toString());
    if (head === null) {
      return undefined;
    }
    view.dispatch({ selection: { anchor: head }, annotations: Transaction.addToHistory.of(false) });
    return { head, scrollTop: 0 };
  }

  /** A reveal waits for this document: it replaces the remembered viewport wholesale. */
  private revealPendingFor(path: string | null): boolean {
    const request = untracked(this.editor.revealRequest);
    return path !== null && request.key === path && this.editor.isRevealPending(request.id);
  }
}
