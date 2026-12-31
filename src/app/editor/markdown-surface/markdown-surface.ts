import {
  AfterViewInit,
  Component,
  ElementRef,
  ErrorHandler,
  OnDestroy,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { completionStatus } from '@codemirror/autocomplete';
import { insertNewlineAndIndent } from '@codemirror/commands';
import { markdownLanguage } from '@codemirror/lang-markdown';
import { LanguageDescription, syntaxHighlighting } from '@codemirror/language';
import { codeLanguages } from '@markdown-surface/code-languages';
import { Compartment, EditorState, Extension, Prec, type StateEffect, Transaction } from '@codemirror/state';
import { EditorView, keymap, placeholder as cmPlaceholder } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { EditorService, EditorViewMode } from '../../services/editor.service';
import { EditTargetService } from '../../services/edit-target.service';
import { ImageLightboxService } from '../../image-viewer';
import { VaultService } from '../../vault';
import { dreyEditorLook, dreyFallbackStyle, editorStructure, headingTypographyStyle } from '@markdown-surface/editor-theme';
import { reviewLaneRoom } from '@markdown-surface/review-lane';
import { reviewInlineRoom } from '@markdown-surface/review-inline';
import { editorIndentation } from '@markdown-surface/editor-indent';
import type { UndoMemory } from '../../services/caret-memory';
import { undoFrom } from './undo-memory';
import { wideTables } from '@markdown-surface/live-preview/table-width';
import { updateOrRescue } from './rescued-update';
import { MermaidActionsService } from '../mermaid-actions.service';
import { imagePaste, ImagePasteConfig, insertImageFiles } from '../image-paste';
import {
  frontmatterExpandedOf,
  frontmatterFold,
  refreshFrontmatterView,
  setFrontmatterExpanded,
} from '../frontmatter-fold';
import { markdownDialect, readOnlyExtension, surfaceModeExtensions } from '@markdown-surface/engine';
import {
  inputLockExtension,
  readingViewExtension,
  readOnlyReason,
  surfaceHistoryKeymap,
  type InputLockReason,
} from '@markdown-surface/read-only-reason';
import { extendedMarkdown } from '@markdown-surface/markdown-extensions';
import { inlineSpellcheck, requestSpellcheck, SpellcheckSource } from '../spellcheck/spellcheck';
import { linkActivation } from '@markdown-surface/link-open';
import { WikilinkService, makeWikilinkCompletionSource, wikilinkRefresh, wikilinks } from '../wikilinks';
import { pasteUrlAsMarkdownLink } from '../paste-link';
import { assetUrlToVaultPath, resolveHelpImageCandidates, resolveVaultImageCandidates } from '@markdown-surface/vault-image';
import { makeTagCompletionSource, tagPills, tagStyleRefresh } from '../tags';
import { makeWordCompletionSource } from '../word-completion';
import { makeEmojiCompletionSource } from '../emoji';
import { ToolbarAction } from '@markdown-surface/toolbar-commands';
import { dispatchToolbarAction } from '@markdown-surface/toolbar-dispatch';
import { eraseFormatting } from '@markdown-surface/erase-formatting';
import { makeSlashCommandSource, type SlashFormattingToolbar } from '../slash-commands';
import { EmojiPickerService } from '../../emoji-picker/emoji-picker.service';
import { loadEmojiRecents } from '../../emoji-picker/emoji-recents';
import { SettingsService } from '../../services/settings.service';
import { PlantUmlService } from '../../services/plantuml.service';
import { PlaceMapService } from '../../services/place-map.service';
import { EntryTemplateService } from '../../services/entry-template.service';
import { composeEntry, EMPTY_ENTRY_DRAFT } from '../../../../shared/entry-compose';
import { TagVocabularyService } from '../../tags';
import { KeybindingService } from '../../keybindings';
import { I18nService } from '../../i18n';
import { EditorExtensionRegistry, FrontmatterViewRegistry } from '../../plugin-host';
import type { EditorSurfaceContext } from '../../../../shared/plugin-api/renderer';

/** How close to the bottom (px) counts as "pinned" for `setContent`'s
 * stick-to-bottom behaviour on external in-place reloads. Same idea as the
 * assistant transcript's proximity check. */
const STICK_TO_BOTTOM_PX = 32;

/**
 * The document identity an embed-bearing surface resolves against: the
 * vault-relative path and vault id of the shown note, or a help document's
 * bundled asset base (ADR-0070). All three `null` for a surface that shows
 * no vault document (the compact composers).
 */
export interface DocIdentity {
  readonly path: string | null;
  readonly vaultId: string | null;
  readonly assetBase: string | null;
}

/** req-832: where a surface's cards of the comments and changes stand — beside the text, in it, or nowhere. */
export type ReviewRoom = 'lane' | 'inline' | 'none';

function roomExtension(room: ReviewRoom): Extension {
  return room === 'lane' ? reviewLaneRoom.of(true) : room === 'inline' ? reviewInlineRoom.of(true) : [];
}

/** How a document is loaded: the caret's place, whether the owner restores the scroll position, and the undo history it had. */
export interface LoadOptions {
  readonly anchor?: number;
  readonly keepScroll?: boolean;
  readonly undo?: UndoMemory;
}

/**
 * The one reusable CodeMirror Markdown surface: the full-page editor and the
 * entry drawer's body field are the *same* component, so Live Preview
 * behaves identically in both (ADR-0009). Owns the `EditorView`, the
 * Markdown language setup (nested fenced-code parsers via
 * `@codemirror/language-data`, HTML tag autocompletion off -- a note editor
 * doesn't want a popup on `<`), `#tag` autocomplete, and the mode
 * compartment that swaps the Live Preview extensions in and out.
 *
 * `compact` swaps the page padding for a slimmer theme. With
 * `submitOnEnter` (the default) Enter also emits `submitRequested` instead
 * of inserting a newline (Shift+Enter still breaks the line; an open
 * autocomplete popup keeps Enter) -- the drawer turns that off, because its
 * body is multi-line Markdown with its own submit button.
 *
 * Document state stays with the *owner*: the component emits `docChanged`
 * and exposes `view` / `setContent` -- it never talks to `EditorService`
 * buffers itself (a pasted image saves beside the focused document's path,
 * which is where a paste can only land anyway; rendered embeds resolve
 * against this surface's own document identity, so a background pane in a
 * split view resolves its own note, not the focused one).
 */
@Component({
  selector: 'app-markdown-surface',
  template: `<div #host class="host"></div>`,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      min-height: 0;
    }
    .host {
      flex: 1;
      min-height: 0;
    }
  `,
})
export class MarkdownSurface implements AfterViewInit, OnDestroy {
  private readonly editor = inject(EditorService);
  private readonly settings = inject(SettingsService);
  private readonly entryTemplate = inject(EntryTemplateService);
  private readonly editTarget = inject(EditTargetService);
  private readonly vault = inject(VaultService);
  private readonly lightbox = inject(ImageLightboxService);
  private readonly plantUml = inject(PlantUmlService);
  private readonly placeMaps = inject(PlaceMapService);
  private readonly wikiLinks = inject(WikilinkService);
  private readonly tagVocab = inject(TagVocabularyService);
  private readonly keys = inject(KeybindingService);
  private readonly i18n = inject(I18nService);
  private readonly emojiPicker = inject(EmojiPickerService);
  private readonly pluginExtensions = inject(EditorExtensionRegistry);
  private readonly frontmatterViews = inject(FrontmatterViewRegistry);
  private readonly host = viewChild.required<ElementRef<HTMLDivElement>>('host');

  readonly mode = input<EditorViewMode>('live');
  readonly compact = input(false);
  /**
   * Shows a line-number gutter (full-page editor only, toggled from the
   * meta bar / `Ctrl+G`). `basicSetup` already mounts the gutter DOM; this
   * just un-hides + restyles it to the v3 spec via a compartment.
   */
  readonly lineNumbers = input(false);

  /**
   * req-831, req-832: where this surface's cards of the comments and changes stand — the `Editor`'s decision by
   * the width of the document area: `lane` beside the text where the worked column has room for it, `inline` in the
   * text where it has not, `none` in a column he does not work in. The cards stand only while the note has a
   * thread; the review marks' extension reads it (`reviewLaneRoom`, `reviewInlineRoom`).
   */
  readonly reviewRoom = input<ReviewRoom>('none');
  /**
   * Folds the leading YAML frontmatter behind a pill (Live Preview and the
   * reading view; Source shows it raw, req-361). Only the
   * full-page editor turns this on; the entry drawer's body never has
   * frontmatter. Read once at construction -- it never toggles per surface.
   */
  readonly foldFrontmatter = input(false);
  /**
   * The active document's filename / path. Its extension picks the
   * CodeMirror language: `.md` / `.markdown` / `.mdx` (or `null` / no
   * extension) -> the full Markdown bundle (grammar + `#tag` autocomplete +
   * tag pills + link activation + inline spellcheck + frontmatter fold);
   * anything else -> that language's grammar alone, so a `.cpp` / `.json` /
   * `.ts` file gets real syntax highlighting and none of the Markdown-only
   * chrome (`#include` must not become a `#tag` pill). Swapped live through
   * a compartment -- one surface serves every tab. Only the full-page
   * editor sets it; the compact composers leave it `null` (always Markdown).
   */
  readonly languageFilename = input<string | null>(null);
  /**
   * The shown document's vault id (ADR-0051), for vault-scoped features
   * (wikilink resolve/completion). `null` = the active vault.
   */
  readonly docVaultId = input<string | null>(null);
  readonly placeholder = input('');
  /**
   * Turns on image paste / drop: a pasted or dropped image is saved into
   * the vault's per-note `attachments/` folder and an `![](…)` link is
   * inserted at the caret. Read once at construction. The
   * full-page editor and the "Add entry" drawer set it; the note
   * assistant composer (a prompt box, not a document) does not.
   */
  readonly imageCapture = input(false);
  /**
   * Makes the surface non-editable (the note assistant composer while no
   * note is open). Programmatic `setContent` still works -- this only
   * blocks user input, like a disabled field.
   */
  readonly readOnly = input(false);
  /**
   * Turns on the inline spellchecker (red wavy underline + click popup)
   * for this surface. `null` -- the default -- leaves the extension out
   * entirely, so the full-page editor pays nothing for it. Read once at
   * construction: the source object is stable, only its answers change.
   */
  readonly spellcheck = input<SpellcheckSource | null>(null);
  /**
   * Compact mode only: whether Enter submits (the old capture bar) or
   * inserts a newline. The entry drawer's body field is compact *and*
   * multi-line -- it is Markdown prose with its own submit button -- so it
   * turns this off.
   */
  readonly submitOnEnter = input(true);
  /**
   * When set, a `Ctrl`/`Cmd`-click on a Markdown link calls this with the
   * raw target. Read once at construction. The full-page editor wires it to
   * open web links externally / vault links in a tab; the entry drawer
   * leaves it unset.
   */
  readonly onLinkActivate = input<(href: string) => void>();
  /**
   * When set, a `Ctrl`/`Cmd`-click on a `[[wikilink]]` calls this with the
   * target and the `#heading` anchor (or null). Read once at construction.
   * The full-page editor resolves + opens (creating a missing note); the
   * entry drawer only follows existing notes. Unset surfaces still render
   * and complete the links -- they just don't activate on click.
   */
  readonly onWikilinkActivate = input<(target: string, anchor: string | null) => void>();
  /**
   * `/` → *Formatting toolbar* (req-728): the surface's strip follows the
   * editor's preference, so the slash menu offers to pin or release it.
   * Only the pane editor sets it -- a composer has no strip, and the
   * toolbar a plugin asks for from `createMarkdownView` (SDK 1.84) is
   * always drawn.
   */
  readonly formattingToolbar = input<SlashFormattingToolbar | null>(null);

  /** The document text after every edit. */
  readonly docChanged = output<string>();
  /** Compact mode only: Enter was pressed; payload is the current text. */
  readonly submitRequested = output<string>();
  /** Compact mode only: Ctrl/Cmd+Space was pressed (chat Input/Ask toggle). */
  readonly modeToggleRequested = output<void>();

  private _view?: EditorView;
  private readonly errors = inject(ErrorHandler);

  /** View -> its surface, for callers that only hold a CodeMirror view. */
  private static readonly byView = new WeakMap<EditorView, MarkdownSurface>();

  /**
   * The surface a CodeMirror view belongs to, or `undefined` for a view
   * no `MarkdownSurface` built (a plugin composer). The editor context
   * menu's formatting strip resolves the right-clicked view this way to
   * reach what only the surface can do -- saving picked images.
   */
  static forView(view: EditorView): MarkdownSurface | undefined {
    return MarkdownSurface.byView.get(view);
  }

  private readonly mermaidActions = inject(MermaidActionsService);
  private readonly modeCompartment = new Compartment();
  private readonly placeholderCompartment = new Compartment();
  private readonly readOnlyCompartment = new Compartment();
  /**
   * The owner's input lock (`inputLockExtension`): unlike `readOnlyCompartment`
   * it leaves `EditorState.readOnly` out but for a read-only file, so
   * `setContent` keeps flowing and stays in the undo history.
   */
  private readonly inputLockCompartment = new Compartment();
  private readonly lineNumberCompartment = new Compartment();
  /** req-831, req-832: where the cards of the comments and changes stand (`reviewRoom`). */
  private readonly laneRoomCompartment = new Compartment();
  /** Holds the plugins' contributed extensions (ADR-0044); reconfigured on registry change. */
  private readonly pluginCompartment = new Compartment();
  private readonly spellcheckCompartment = new Compartment();
  /** Holds the language grammar (+ Markdown chrome) for the active tab; see `languageFilename`. */
  private readonly languageCompartment = new Compartment();
  /** Guards against an out-of-order language `load()` resolving after a newer tab. */
  private langToken = 0;
  /** The language currently in the compartment (`'markdown'` | `'plain'` | `'lang:<name>'`). */
  private currentLangKey = 'markdown';
  /** Last frontmatter fold state the owner asked for; re-asserted after a code -> Markdown swap. */
  private desiredFrontmatterExpanded = false;

  /**
   * What document the view currently shows, for embed resolution (the
   * vault-relative path, its vault id, a help document's asset base). Set
   * synchronously by the owner next to the content it loads
   * ({@link setDocumentIdentity}) -- deliberately not an input: the owner's
   * load effect runs in the same change-detection pass that flips the shown
   * tab, so an input still held the PREVIOUS document while the new
   * content's first decorations built (every embed's first candidate 404ed
   * until a later rebuild healed the widget). It also must never be
   * `EditorService.openPath` -- that facade follows the FOCUSED pane, so a
   * rebuild in a background pane (a focus switch recreates the embed
   * widgets) would resolve its note-relative embeds against the wrong note.
   */
  private readonly shownDocIdentity = signal<DocIdentity>({
    path: null,
    vaultId: null,
    assetBase: null,
  });

  /**
   * Mirror of the fold extension's `StateField<boolean>` (see
   * `frontmatter-fold.ts`): CodeMirror owns the state, this signal only
   * reflects it so the owner can read it (e.g. to remember it per tab). Set
   * it through `setFrontmatterExpanded()`, not directly.
   */
  /** The text of the caret's line, kept current on every selection or text change (the toolbar's paragraph label, req-468). */
  readonly caretLine = signal('');
  private readonly _frontmatterExpanded = signal(false);
  readonly frontmatterExpanded = this._frontmatterExpanded.asReadonly();

  /** The CodeMirror view; defined after `ngAfterViewInit`. */
  get view(): EditorView | undefined {
    return this._view;
  }

  /**
   * A toolbar button: reduce the action to one change + selection (pure,
   * `toolbar-commands.ts`) and dispatch it, then hand focus back to the
   * editor so typing continues where the toolbar left the caret. Called by
   * the owning `Editor`, whose meta bar hosts the buttons (milestone 43).
   */
  applyToolbarAction(action: ToolbarAction): void {
    if (this._view) {
      dispatchToolbarAction(this._view, action);
    }
  }

  /**
   * The formatting eraser (M72, ADR-0070): with the caret, peel ONE
   * layer -- the outermost inline wrap at the position; with a
   * selection, wipe every wrap the selection overlaps. Entry points:
   * the toolbar's eraser button, `/clear`, the context-menu row and
   * `Mod+\` (all funnel into `erase-formatting.ts`).
   */
  eraseFormattingAtSelection(): void {
    const view = this._view;
    if (!view) {
      return;
    }
    eraseFormatting(view);
  }

  /**
   * The toolbar's smile button (ADR-0070): opens the `:emoji:` picker over
   * the current selection -- the same insert path the context menu's
   * "Emoji…" row and the `/emoji` slash command use.
   */
  openEmojiPicker(): void {
    const view = this._view;
    if (!view) {
      return;
    }
    const { from, to } = view.state.selection.main;
    this.emojiPicker.open({ view, from, to });
  }

  /**
   * Images picked through the toolbar's file input take the exact path a
   * pasted image takes (`image-paste.ts`): saved into the vault's
   * per-note `attachments/`, placeholder swapped for the real link.
   */
  async insertToolbarImages(files: File[]): Promise<void> {
    const view = this._view;
    if (!view || view.state.readOnly || !this.imageCapture()) {
      return;
    }
    await insertImageFiles(view, files, this.imagePasteConfig());
  }

  constructor() {
    effect(() => {
      const mode = this.mode();
      this._view?.dispatch({
        effects: this.modeCompartment.reconfigure(this.modeExtensions(mode)),
      });
    });
    effect(() => {
      const text = this.placeholder();
      this._view?.dispatch({
        effects: this.placeholderCompartment.reconfigure(text ? cmPlaceholder(text) : []),
      });
    });
    effect(() => {
      // 'view' forces read-only whatever the input says (the read-only
      // surface is what makes plain clicks open links -- see link-open.ts).
      const next = this.readOnlyExtensions();
      this._view?.dispatch({
        effects: this.readOnlyCompartment.reconfigure(next),
      });
    });
    effect(() => {
      // The reading view and a read-only surface carry no spellcheck; Live
      // Preview and Source keep the user's setting (req-359).
      this.mode();
      this.readOnly();
      this.spellcheck();
      this.applySpellcheck();
    });
    effect(() => {
      const on = this.lineNumbers();
      this._view?.dispatch({
        effects: this.lineNumberCompartment.reconfigure(on ? gutterTheme : []),
      });
    });
    effect(() => {
      const room = this.reviewRoom();
      this._view?.dispatch({
        effects: this.laneRoomCompartment.reconfigure(roomExtension(room)),
      });
    });
    effect(() => {
      void this.applyLanguage(this.languageFilename());
    });
    // Plugin-contributed extensions (ADR-0044): reconfigure whenever the
    // registry's set changes. A factory is evaluated per reconfigure with
    // this surface's context.
    effect(() => {
      void this.pluginExtensions.revision();
      this._view?.dispatch({
        effects: this.pluginCompartment.reconfigure(this.collectPluginExtensions()),
      });
    });
    // A plugin's frontmatter view came or went (SDK 1.34): the fold looks
    // its view up again.
    // So does a new document: its text can land before the path input
    // names it, so the lookup that ran with the text saw the old path.
    effect(() => {
      void this.frontmatterViews.revision();
      void this.languageFilename();
      void this.docVaultId();
      this._view?.dispatch({ effects: refreshFrontmatterView.of(null) });
    });
    // Tag prefix colors changed (Settings → Tags): nudge the pill plugin to
    // re-resolve its colors now, not at the next scroll/edit.
    effect(() => {
      this.tagVocab.stylesRevision();
      this._view?.dispatch({ effects: tagStyleRefresh.of(null) });
    });
    // A note was created, renamed or deleted, or a plugin came or went: a link on screen may lead elsewhere now.
    effect(() => {
      this.wikiLinks.revision();
      this._view?.dispatch({ effects: wikilinkRefresh.of(null) });
    });
  }

  /**
   * Evaluates the registered plugin extension factories for this surface.
   * `compact` surfaces are composer slots; the full-page editor is the
   * document slot. `path`/`filename` read the ACTIVE file at call time
   * (both from `languageFilename`, which carries the tab's path-like name).
   */
  private collectPluginExtensions(): Extension {
    return this.pluginExtensions.extensionsFor(this.surfaceSlot(), this.surfaceContext()) as Extension[];
  }

  private surfaceSlot(): 'document' | 'composer' {
    return this.compact() ? 'composer' : 'document';
  }

  /** What plugins learn about this surface; every reader runs at call time. */
  private surfaceContext(): EditorSurfaceContext {
    const filename = (): string | null => this.languageFilename();
    return {
      slot: this.surfaceSlot(),
      path: filename,
      filename,
      vaultId: () => this.docVaultId() ?? this.vault.activeVaultId(),
    };
  }

  /**
   * The mode's and the `readOnly` input's share of the read-only state, by
   * reason (D-100): a switched-off surface refuses undo, the reading view
   * replays the history its own controls wrote.
   */
  private readOnlyExtensions(): Extension {
    if (this.readOnly()) {
      return [readOnlyExtension, readOnlyReason.of('disabled')];
    }
    return this.mode() === 'view' ? readingViewExtension : [];
  }

  /** Spellcheck runs in the editing modes of a Markdown tab only (req-359). */
  private spellcheckExtension(): Extension {
    const source = this.spellcheck();
    const reading = this.mode() === 'view' || this.readOnly();
    return source && !reading && this.currentLangKey === 'markdown' ? inlineSpellcheck({ source }) : [];
  }

  private applySpellcheck(): void {
    const view = this._view;
    if (view) {
      const next = untracked(() => this.spellcheckExtension());
      view.dispatch({ effects: this.spellcheckCompartment.reconfigure(next) });
    }
  }

  /**
   * The Markdown language plus every Markdown-only surface feature: `#tag`
   * autocomplete, the `#tag` pills / link activation (both work in source
   * mode too), inline spellcheck and the frontmatter fold. This is what the
   * language compartment holds for a `.md` tab and for every compact
   * composer; a code tab gets `LanguageDescription.load()`'s grammar
   * instead and none of this.
   */
  private markdownBundle(): Extension {
    return [
      // The extended dialect (milestone 71) -- the shared engine's, so the
      // phone client parses exactly what this editor does (milestone 133).
      markdownDialect(),
      // `#tag` completion + pills are BASE editor features (milestone 33 —
      // moved out of the Tags plugin, which stays the data owner): colored
      // pills, Ctrl/Cmd-click -> the topic's page, `topic.open` with
      // `{ tag }`, completion from the tag vocabulary service.
      tagPills({
        colorFor: (tag) => this.tagVocab.styleFor(tag).color,
        // After the event: the press goes on to this pane, which takes the focus back from the new tab.
        onActivate: (tag) => void setTimeout(() => this.keys.run('topic.open', { tag })),
      }),
      markdownLanguage.data.of({
        autocomplete: makeTagCompletionSource({
          getTags: () => this.tagVocab.entries(),
          colorFor: (tag) => this.tagVocab.styleFor(tag).color,
          descriptionFor: (tag) => this.tagVocab.styleFor(tag).description,
        }),
      }),
      this.onLinkActivate() ? linkActivation(this.onLinkActivate()!) : [],
      // `[[wikilinks]]` (req-20): styled + clickable in both modes (this is
      // the language compartment; only the bracket concealing is
      // Live-Preview-only, via the conceal layer). `languageFilename()`
      // carries the tab's path for sibling-first resolution and is `null`
      // in the composers; `docVaultId()` scopes resolution to the shown
      // doc's vault (ADR-0051).
      wikilinks({
        resolve: (target) =>
          this.wikiLinks.inspect(target, this.docVaultId(), this.languageFilename()),
        onActivate: this.onWikilinkActivate(),
      }),
      markdownLanguage.data.of({
        autocomplete: makeWikilinkCompletionSource(() =>
          this.wikiLinks.noteNames(this.docVaultId(), this.languageFilename()),
        ),
      }),
      // Word completion (milestone 40): repeat the document's own words in
      // prose/heading/table contexts. Not on the Enter-submits composers --
      // there the popup would swallow Enter (accept) that must submit.
      !(this.compact() && this.submitOnEnter())
        ? markdownLanguage.data.of({
            autocomplete: makeWordCompletionSource(),
          })
        : [],
      // `:shortcode:` completion (M72, ADR-0070): the typing twin of the
      // picker, ranked by recently picked names. Same Enter-submits gate.
      !(this.compact() && this.submitOnEnter())
        ? markdownLanguage.data.of({
            autocomplete: makeEmojiCompletionSource({
              getRecents: () => {
                try {
                  return loadEmojiRecents(globalThis.localStorage);
                } catch {
                  return [];
                }
              },
            }),
          })
        : [],
      // The `/` selection dialog: the toolbar's block commands as
      // completions. Same Enter-submits gate as the word completion.
      !(this.compact() && this.submitOnEnter())
        ? markdownLanguage.data.of({
            autocomplete: makeSlashCommandSource({
              // The Entry block: `<templates>/entry.md`, else Classic
              // (req-527) with an empty draft -- a heading with the time.
              entryText: () =>
                composeEntry(EMPTY_ENTRY_DRAFT, this.entryTemplate.pattern()) + '\n',
              // `/emoji` opens the picker instead of inserting text.
              openEmojiPicker: (view, from, to) => this.emojiPicker.open({ view, from, to }),
              // `/clear` strokes the eraser after the command text is gone.
              clearFormatting: (view) => eraseFormatting(view),
              // `/` → *Formatting toolbar* (req-728), where the strip is the editor's preference's.
              formattingToolbar: this.formattingToolbar() ?? undefined,
            }),
          })
        : [],
      // Paste a bare URL onto an empty caret -> `[url](url)` (lang-markdown's
      // own pasteURLAsLink only handles the wrap-a-selection case).
      pasteUrlAsMarkdownLink(),
      this.foldFrontmatter()
        ? frontmatterFold({
            view: () =>
              untracked(() => {
                const context = this.surfaceContext();
                const contrib = this.frontmatterViews.find(context);
                return contrib === null
                  ? null
                  : { contrib, path: context.path(), vaultId: context.vaultId() };
              }),
          })
        : [],
    ];
  }

  /**
   * Swaps the language compartment to match `name`'s extension. `.md` /
   * `.markdown` / `.mdx` / `null` -> `markdownBundle()`; a filename CM knows
   * -> its grammar (lazy `import()`, token-guarded like `applyTheme`);
   * anything else -> plain text. `currentLangKey` skips a no-op reconfigure,
   * so switching between two Markdown tabs never tears down the frontmatter
   * fold's `StateField`.
   */
  private async applyLanguage(name: string | null): Promise<void> {
    const view = this._view;
    if (!view) {
      return;
    }
    const isMarkdown = !name || /\.(md|markdown|mdx)$/i.test(name);
    if (isMarkdown) {
      if (this.currentLangKey === 'markdown') {
        return;
      }
      this.currentLangKey = 'markdown';
      this.langToken++;
      view.dispatch({ effects: this.languageCompartment.reconfigure(this.markdownBundle()) });
      this.applySpellcheck();
      // The fold `StateField` is brand new (`create: () => false`); if the
      // owner already replayed an expanded tab before this ran, re-apply it.
      if (this.desiredFrontmatterExpanded && this.foldFrontmatter()) {
        view.dispatch({ effects: setFrontmatterExpanded.of(true) });
      }
      return;
    }

    const desc = LanguageDescription.matchFilename(codeLanguages, name);
    const key = desc ? `lang:${desc.name}` : 'plain';
    if (this.currentLangKey === key) {
      return;
    }
    this.currentLangKey = key;
    this.applySpellcheck();
    const token = ++this.langToken;
    if (!desc) {
      view.dispatch({ effects: this.languageCompartment.reconfigure([]) });
      return;
    }
    try {
      const support = await desc.load();
      if (token === this.langToken) {
        this._view?.dispatch({ effects: this.languageCompartment.reconfigure(support) });
      }
    } catch {
      if (token === this.langToken) {
        this._view?.dispatch({ effects: this.languageCompartment.reconfigure([]) });
      }
    }
  }

  ngAfterViewInit(): void {
    this._view = new EditorView({
      parent: this.host().nativeElement,
      state: EditorState.create({
        doc: '',
        extensions: this.buildExtensions(null),
      }),
      dispatchTransactions: (transactions, view) =>
        updateOrRescue(view, transactions, {
          extensions: (previous) => this.buildExtensions(previous),
          edited: (text) => this.docChanged.emit(text),
          failed: (error) => this.errors.handleError(error),
        }),
    });
    MarkdownSurface.byView.set(this._view, this);
    // The compartment is seeded with the Markdown bundle; if this surface
    // opened straight onto a code file, swap the grammar now rather than
    // waiting for the first `languageFilename` change.
    void this.applyLanguage(this.languageFilename());
  }

  /**
   * The surface's full extension list. `previous === null` seeds every
   * compartment from the current inputs (initial construction); otherwise
   * each compartment carries over exactly what the previous state held
   * (`Compartment.get`), so a fresh state built by `loadDocument` re-styles
   * the incoming document identically before any effect re-runs. The
   * language compartment rides the seed too: `currentLangKey` describes
   * what the compartment holds, and `applyLanguage()` reconfigures when the
   * next document's grammar differs.
   */
  private buildExtensions(previous: EditorState | null): Extension[] {
    const seed = (compartment: Compartment, initial: Extension): Extension =>
      previous === null ? initial : (compartment.get(previous) ?? initial);
    return [
      // The dark fallback palette (T-0051, plan decision 3): BEFORE
      // `basicSetup`, because the fallback slot keeps only the FIRST
      // registered fallback style — after it, `basicSetup`'s light
      // `defaultHighlightStyle` would own the slot and its light
      // colors would glare wherever no main style is active. Outside
      // the theme compartment, so no theme swap can drop it.
      syntaxHighlighting(dreyFallbackStyle, { fallback: true }),
      // Above basicSetup so Enter wins over insertNewline -- but an
      // active completion popup keeps its Enter (accept).
      this.compact() && this.submitOnEnter() ? Prec.highest(keymap.of(this.submitKeymap())) : [],
      // Tab = insert a tab / indent the selection (bug-9); above
      // basicSetup, which ships no Tab binding at all -- unbound, the
      // key fell through to the browser's focus navigation.
      editorIndentation,
      // Undo and redo by the read-only reason (D-100): above basicSetup's
      // history keys, so the reading view replays its history and the
      // locks refuse it.
      surfaceHistoryKeymap,
      basicSetup,
      // Which tables are shown wider: outside the mode compartment, so a mode switch keeps them.
      wideTables,
      // The language grammar + (for Markdown) the `#tag` autocomplete /
      // pills / link activation / spellcheck / frontmatter fold. Seeded
      // with the Markdown bundle; `applyLanguage()` swaps in a code
      // grammar (and drops the Markdown chrome) for a non-`.md` tab.
      this.languageCompartment.of(seed(this.languageCompartment, this.markdownBundle())),
      // Plugin-contributed extensions (ADR-0044), in their own
      // compartment so a (de)registration reconfigures without touching
      // the language state.
      this.pluginCompartment.of(seed(this.pluginCompartment, this.collectPluginExtensions())),
      // Inline spellcheck (req-359): its own compartment, so the reading
      // view and a Markdown-to-code switch drop it without a language reset.
      this.spellcheckCompartment.of(seed(this.spellcheckCompartment, this.spellcheckExtension())),
      // Track this surface as the Edit/Selection menu's target while it
      // holds focus (see `EditTargetService` -- "last focused", so a
      // menu-bar click doesn't drop it).
      EditorView.domEventHandlers({
        focus: () => {
          if (this._view) {
            this.editTarget.register(this._view);
          }
          return false;
        },
      }),
      EditorView.updateListener.of((update) => {
        if (update.docChanged || update.selectionSet) {
          this.caretLine.set(update.state.doc.lineAt(update.state.selection.main.head).text);
          this.editTarget.selectionChanged(update.view); // req-490: plugins hear `selection-changed`
        }
        if (update.docChanged) {
          this.docChanged.emit(update.state.doc.toString());
          // A checkbox CLICK is an explicit "done" gesture — same
          // semantics as the Tasks panel's row toggle (which always
          // saved): persist immediately, or the vault-scope task list
          // (a disk index) never adopts the change until an unrelated
          // save. `input.toggleTask` without the suffix is the
          // Mod+Enter editing command and stays buffer-only.
          if (
            update.transactions.some(
              (tr) => tr.annotation(Transaction.userEvent) === 'input.toggleTask.click',
            )
          ) {
            const path = this.languageFilename();
            if (path !== null && path !== '') {
              // Deferred: an ipcRenderer.invoke kicked off from inside
              // the CM update stack never sees its promise settle --
              // the save continues outside the transaction.
              setTimeout(() => void this.editor.save({ path }), 0);
            }
          }
        }
        const expanded = frontmatterExpandedOf(update.state);
        if (expanded !== this._frontmatterExpanded()) {
          this._frontmatterExpanded.set(expanded);
        }
      }),
      // The editor look: token-driven, so Dark and Light (req-500) swap
      // with the stylesheet's tokens and need no theme compartment.
      dreyEditorLook,
      // Layout skeleton (height, scroll, content padding, hidden
      // gutter). After the look so it wins on equal specificity; `gutterTheme` / `compactTheme` (Prec.high) still
      // override where they need to.
      editorStructure,
      // Per-level heading typography, also outside the theme
      // compartment (a published theme flattens h1-h6 to one style or
      // drops them entirely -- the beta feedback). `Prec.high` is
      // load-bearing, same quirk as `compactTheme` below: it must beat
      // the theme compartment's own heading rules at equal
      // specificity. Typography only -- the theme keeps supplying the
      // heading colours.
      Prec.high(syntaxHighlighting(headingTypographyStyle)),
      // Long lines wrap at the editor's width instead of scrolling the
      // content sideways -- the full-page editor now fills the whole
      // area (no centred column), so a horizontal scrollbar there would
      // just be noise.
      EditorView.lineWrapping,
      // Compact surfaces (entry drawer, note assistant composer) also
      // get a slimmer theme.
      //
      // `Prec.high` is load-bearing: `compactTheme` restyles `.cm-content`
      // (drops the full-page 40px top padding), but at equal precedence
      // CodeMirror lets the style module declared *earlier* -- the theme
      // compartment above -- win the cascade, so the compact field would
      // otherwise open with its first line pushed 40px down.
      this.compact() ? Prec.high(compactTheme) : [],
      this.imageCapture() ? imagePaste(this.imagePasteConfig()) : [],
      this.placeholderCompartment.of(
        seed(
          this.placeholderCompartment,
          this.placeholder() ? cmPlaceholder(this.placeholder()) : [],
        ),
      ),
      this.readOnlyCompartment.of(
        seed(this.readOnlyCompartment, this.readOnlyExtensions()),
      ),
      this.inputLockCompartment.of(seed(this.inputLockCompartment, [])),
      this.lineNumberCompartment.of(
        seed(this.lineNumberCompartment, this.lineNumbers() ? gutterTheme : []),
      ),
      this.laneRoomCompartment.of(seed(this.laneRoomCompartment, roomExtension(this.reviewRoom()))),
      this.modeCompartment.of(seed(this.modeCompartment, this.modeExtensions(this.mode()))),
    ];
  }

  ngOnDestroy(): void {
    if (this._view) {
      this.editTarget.unregister(this._view);
      this._view.destroy();
    }
  }

  /**
   * Replaces the whole document with a FRESH editor state: the text becomes
   * the state's own doc instead of being dispatched in, so the load is not
   * an undo event. A dispatched load sits at the bottom of the history
   * instead -- undoing past the first real edit rolled the LOAD back and
   * wiped the document (and an undo across a tab switch could resurrect the
   * *previous* tab's content). `undo` gives the state the history this very
   * text had where it stood before; without it the stack is empty.
   *
   * This is the path for a FIRST load, every TAB SWITCH and a tab that moved
   * to another area. An in-place reload of the same document (save pipeline,
   * watcher, a programmatic edit) must stay undoable -- use `setContent` there.
   */
  loadDocument(text: string, { anchor = 0, keepScroll = false, undo }: LoadOptions = {}): void {
    const view = this._view;
    if (!view) {
      return;
    }
    const resolvedAnchor = Math.min(anchor, text.length);
    view.setState(
      EditorState.create({
        doc: text,
        extensions: [this.buildExtensions(view.state), undoFrom(undo, text)],
        selection: { anchor: resolvedAnchor },
      }),
    );
    // A fresh open at the top must *show* the top -- unless the owner is
    // about to restore a remembered viewport (`keepScroll`, milestone 50)
    // with `restoreScroll`, including the case of a caret that never left
    // offset 0.
    if (resolvedAnchor === 0 && !keepScroll) {
      view.scrollDOM.scrollTop = 0;
    }
  }

  /**
   * Puts a freshly loaded document where it was left, before anything is
   * painted (D-183). The raw offset is written first; `anchor` -- the
   * leaving view's `EditorView.scrollSnapshot()` -- then names the line at
   * the top edge, and CodeMirror renders around it and scrolls to it while
   * it measures. `settleLayout` makes that measurement happen here instead
   * of in the next animation frame, so text, decorations and position reach
   * the screen together. Without layout (a hidden or headless surface) the
   * raw offset stands.
   */
  restoreScroll(scrollTop: number, anchor?: StateEffect<unknown>): void {
    const view = this._view;
    if (!view) {
      return;
    }
    view.scrollDOM.scrollTop = scrollTop;
    if (anchor !== undefined) {
      view.dispatch({ effects: anchor });
    }
    this.settleLayout();
  }

  /**
   * Runs CodeMirror's pending layout measurement now. A state swap or a
   * dispatch only SCHEDULES it for the next animation frame; until it runs
   * the scroller can show lines that are not rendered yet, or rendered
   * lines at the previous document's offset. A layout read is the public
   * way to flush it (`lineBlockAtHeight` reads the measured layout and
   * touches no DOM itself); with nothing pending it costs nothing.
   */
  settleLayout(): void {
    try {
      this._view?.lineBlockAtHeight(0);
    } catch {
      // Inside an update of its own: that update measures when it ends.
    }
  }

  /**
   * True when the scroller sits at (or within {@link STICK_TO_BOTTOM_PX}
   * of) the document's end -- the stick-to-bottom zone. `setContent` then
   * follows the growing tail; the owner skips a viewport restore for the
   * same reason (a pinned view's destination is the bottom, not the
   * offset it had before the replace).
   */
  pinnedToBottom(): boolean {
    const dom = this._view?.scrollDOM;
    return (
      dom !== undefined &&
      dom.clientHeight > 0 &&
      dom.scrollHeight - dom.scrollTop - dom.clientHeight <= STICK_TO_BOTTOM_PX
    );
  }

  /**
   * Whether the view follows the end of the document when `next` replaces its text. A text that fits the window is at
   * its bottom and at its top at once: it follows only what grows at the end (a stream), and a rewrite leaves it at the top.
   */
  followsTail(next: string): boolean {
    const view = this._view;
    return view !== undefined && this.pinnedToBottom() && (view.scrollDOM.scrollTop > 0 || next.startsWith(view.state.doc.toString()));
  }

  /**
   * Replaces the whole document as a single UNDOABLE edit, keeping the
   * caret at `anchor` (owner-driven in-place reloads: the save pipeline's
   * frontmatter rewrite, a watcher reload, each buffer push of a tool --
   * ADR-0049 keeps every push one undo step). A fresh open / tab switch
   * must use `loadDocument` instead.
   */
  setContent(text: string, anchor = 0): void {
    const view = this._view;
    if (!view) {
      return;
    }
    const resolvedAnchor = Math.min(anchor, text.length);
    // Stick-to-bottom for external in-place reloads (the streamed search
    // summary, a tool's edit): follow the growing tail while the user is
    // pinned at the bottom, leave their position alone otherwise. Measured
    // BEFORE the swap -- CodeMirror keeps the previous scroll offset across
    // a full document replace, so a pinned view would drift off the bottom
    // as the content grows. This dispatch carries no `scrollIntoView`, so
    // CodeMirror does not re-scroll to the selection afterwards.
    const pinned = this.followsTail(text);
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: text },
      selection: { anchor: resolvedAnchor },
    });
    if (pinned) {
      view.scrollDOM.scrollTop = view.scrollDOM.scrollHeight;
    }
  }

  /**
   * Replaces the text by editing only what differs: the common head and
   * tail stay untouched, so the user's selection and caret survive (they
   * map through the change) and a poll that mostly re-delivers the same
   * text does not reset them. `setContent` replaces the whole document
   * and moves the caret to `anchor` — right for a reload, wrong for a
   * viewer someone is selecting text in (a log refreshed every 2 s).
   * Follows the growing tail while the view is pinned to the bottom.
   */
  patchContent(text: string): void {
    const view = this._view;
    if (!view) {
      return;
    }
    const old = view.state.doc.toString();
    if (old === text) {
      return;
    }
    let head = 0;
    const shortest = Math.min(old.length, text.length);
    while (head < shortest && old.charCodeAt(head) === text.charCodeAt(head)) {
      head++;
    }
    let tail = 0;
    while (
      tail < shortest - head &&
      old.charCodeAt(old.length - 1 - tail) === text.charCodeAt(text.length - 1 - tail)
    ) {
      tail++;
    }
    const pinned = this.pinnedToBottom();
    view.dispatch({
      changes: { from: head, to: old.length - tail, insert: text.slice(head, text.length - tail) },
    });
    if (pinned) {
      view.scrollDOM.scrollTop = view.scrollDOM.scrollHeight;
    }
  }

  getContent(): string {
    return this._view?.state.doc.toString() ?? '';
  }

  /**
   * An owner's input lock, by its reason (D-100): a help document
   * (ADR-0070), a file shown to read only, or a surface switched off.
   * Only the `editable` facet flips and the reason is recorded —
   * programmatic `setContent` keeps flowing and each push stays one undo
   * step, while the user's undo and redo are refused (`read-only-reason.ts`).
   */
  setInputLock(reason: InputLockReason | null): void {
    this._view?.dispatch({
      effects: this.inputLockCompartment.reconfigure(reason === null ? [] : inputLockExtension(reason)),
    });
  }

  /** Switches user input on or off like a disabled field (a plugin's read-only Markdown view). */
  setEditable(editable: boolean): void {
    this.setInputLock(editable ? null : 'disabled');
  }

  focus(): void {
    this._view?.focus();
  }

  /**
   * Re-runs the spellcheck without a text change. The owner calls this when
   * its own precondition for checking has flipped (the entry drawer: a topic
   * or chip was added), since the extension cannot observe that itself.
   */
  recheckSpelling(): void {
    const view = this._view;
    if (view && this.spellcheck()) {
      requestSpellcheck(view);
    }
  }

  /**
   * Points embed resolution at the document the owner is about to show.
   * MUST reach the surface before the content does (`loadDocument` /
   * `setContent`): the incoming text's first decoration build reads it
   * synchronously.
   */
  setDocumentIdentity(identity: DocIdentity): void {
    this.shownDocIdentity.set(identity);
  }

  /**
   * Expand or fold the frontmatter (only meaningful with `foldFrontmatter`).
   * The owner calls this on tab switch to replay the tab's remembered state;
   * the pill and chevron flip it from inside CodeMirror.
   *
   * The value is also stashed: switching *from* a code tab back to Markdown
   * re-adds the fold `StateField` a beat after the owner replays the state
   * (the language compartment reconfigures in this component's own effect,
   * which runs after the owner's), so `applyLanguage` re-asserts it.
   */
  setFrontmatterExpanded(expanded: boolean): void {
    this.desiredFrontmatterExpanded = expanded;
    const view = this._view;
    if (view && frontmatterExpandedOf(view.state) !== expanded) {
      view.dispatch({ effects: setFrontmatterExpanded.of(expanded) });
    }
  }

  /**
   * The `image-paste` config shared by the paste/drop extension and the
   * formatting toolbar's image button: vault-scoped asset saves around the
   * open document.
   */
  private imagePasteConfig(): ImagePasteConfig {
    return {
      save: (bytes, ext) =>
        this.vault.saveAsset(
          bytes,
          ext,
          this.editor.openPath() ?? '',
          this.editor.openVaultId() ?? this.vault.activeVaultId(),
        ),
      // PDFs keep their file name in attachments/.
      saveNamed: (bytes, fileName) =>
        this.vault.saveNamedAsset(
          bytes,
          fileName,
          this.editor.openPath() ?? '',
          this.editor.openVaultId() ?? this.vault.activeVaultId(),
        ),
      notePath: () => this.editor.openPath(),
      // A Files-panel drop is a link, never the contents (req-598).
      noteVaultId: () => this.editor.openVaultId() ?? this.vault.activeVaultId(),
      noteLink: (path, vaultId) =>
        this.wikiLinks.linkTo(path, vaultId ?? this.editor.openVaultId() ?? this.vault.activeVaultId(), this.editor.openPath()),
      crossVaultMessage: this.i18n.lookup('editor.drop.cross_vault'),
      saveFromUrl: (url) =>
        this.vault.saveAssetFromUrl(
          url,
          this.editor.openPath() ?? '',
          this.editor.openVaultId() ?? this.vault.activeVaultId(),
        ),
      // `Alt`-drop links a document where it lives (ADR-0066).
      pathForFile: (file) =>
        typeof window.dreyApi?.pathForFile === 'function' ? window.dreyApi.pathForFile(file) : '',
      settleLeft: (placeholder, link) => this.editor.replaceInBuffers(placeholder, link),
      onError: (message) => this.editor.error.set(message),
    };
  }

  private modeExtensions(mode: EditorViewMode): Extension {
    const live = {
      resolveImage: (url: string) => {
        // An in-app help document (ADR-0070) resolves against its bundled
        // asset base, not the vault.
        const identity = this.shownDocIdentity();
        if (identity.assetBase !== null) {
          return resolveHelpImageCandidates(identity.assetBase, url);
        }
        return resolveVaultImageCandidates(identity.path, url, identity.vaultId);
      },
      onOpenImage: (src: string) => this.lightbox.open(src),
      onZoomDiagram: (dataUrl: string) => this.lightbox.open(dataUrl),
      mermaidButtons: () => (this.compact() ? [] : this.mermaidActions.buttonsFor(this.shownDocIdentity)),
      plantUml: this.plantUml.surface,
      placeMap: (frontmatter: string) => this.placeMaps.forNote(this.shownDocIdentity(), frontmatter),
      tableCellLabel: this.i18n.lookup('editor.table.edit_cell'),
      tableWidthMessages: {
        wider: this.i18n.lookup('editor.table.show_wider'),
        textWidth: this.i18n.lookup('editor.table.text_width'),
        fits: this.i18n.lookup('editor.table.already_fits'),
        noRoom: this.i18n.lookup('editor.table.no_room'),
      },
      tableFormulaMessages: {
        unknown_column: this.i18n.lookup('editor.table.formula_unknown_column'),
        parse_error: this.i18n.lookup('editor.table.formula_parse_error'),
        division_by_zero: this.i18n.lookup('editor.table.formula_division_by_zero'),
        cycle: this.i18n.lookup('editor.table.formula_cycle'),
      },
      // The PDF embed's lens opens the file as a full PDF tab.
      onOpenPdf: (src: string) => {
        const target = assetUrlToVaultPath(src);
        if (target) {
          void this.editor.openFile(target.path, target.vaultId ?? undefined);
        }
      },
    };
    return surfaceModeExtensions(mode, live);
  }

  private submitKeymap() {
    return [
      {
        key: 'Enter',
        run: (view: EditorView): boolean => {
          if (completionStatus(view.state) === 'active') {
            return false;
          }
          this.submitRequested.emit(view.state.doc.toString());
          return true;
        },
      },
      { key: 'Shift-Enter', run: insertNewlineAndIndent },
      {
        // Wins over `@codemirror/autocomplete`'s Mod-Space (start completion)
        // in the compact bar only -- here it toggles chat Input/Ask.
        key: 'Mod-Space',
        run: (): boolean => {
          this.modeToggleRequested.emit();
          return true;
        },
      },
    ];
  }
}


/**
 * Shows the line-number column and restyles it to the v3 spec: 46px column,
 * Plex Mono 10.5, right-aligned. Mounted in a compartment gated on the meta
 * bar's "Lines" toggle; `editorStructure` hides `.cm-lineNumbers` by
 * default, this re-shows it. `Prec.high` so it beats `editorStructure` on
 * equal specificity. No extra `lineNumbers()` extension -- `basicSetup`
 * already provides one. (The fold-chevron column is always-on in
 * `editorStructure`, independent of this toggle.)
 */
const gutterTheme: Extension = Prec.high(
  EditorView.theme({
    '.cm-gutters': {
      backgroundColor: 'transparent',
      borderRight: 'none',
      color: 'var(--gutter)',
    },
    '.cm-lineNumbers': { display: 'flex !important' },
    '.cm-lineNumbers .cm-gutterElement': {
      minWidth: '46px',
      padding: '0 14px 0 6px',
      fontFamily: 'var(--font-mono)',
      fontSize: 'var(--fs-text)',
      // CodeMirror sizes each gutter row to its line's measured pixel
      // height but does NOT copy the content's line-height, so the number
      // glyph would inherit the unitless `1.6` from `.cm-scroller` and
      // re-multiply it against this 11px font -- a short inline box that
      // floats near the top of a ~25px body row (worse on a heading line).
      // Pin it to the body line-box height and top-align the digits so they
      // sit level with the first visual row of any line (heading, wrapped).
      lineHeight: 'calc(var(--content-size, 15px) * 1.6 * var(--drey-editor-scale, 1))',
      display: 'flex',
      alignItems: 'flex-start',
      justifyContent: 'flex-end',
      color: 'var(--gutter)',
      userSelect: 'none',
    },
    '.cm-activeLineGutter': { backgroundColor: 'transparent' },
  }),
);

/**
 * Compact field look: no page padding. Fills its container so the editable
 * area grows with whatever height the owner gives it (the entry drawer caps
 * it); long content scrolls inside `.cm-scroller`.
 */
const compactTheme = EditorView.theme({
  '&': {
    height: '100%',
    backgroundColor: 'transparent',
  },
  '.cm-scroller': {
    fontSize: 'var(--fs-text)',
    lineHeight: '1.5',
  },
  '.cm-content': {
    maxWidth: 'none',
    margin: '0',
    padding: '5px 0 2px',
  },
  '.cm-placeholder': {
    color: 'var(--text-6)',
  },
  // No gutter at all on a compact surface (entry drawer, assistant
  // composer): `basicSetup` mounts line-number + fold gutters and
  // `editorStructure` now makes the fold column always-on, but a one-line
  // composer has nothing to number or fold.
  '.cm-gutters': { display: 'none' },
});
