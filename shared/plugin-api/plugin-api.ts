/**
 * The renderer-side plugin API: what a plugin's `renderer` entry receives
 * from `activate(api)`.
 *
 * Constraints on this file:
 * - it is DOM-typed (HTMLElement / DataTransfer): plugins contribute UI as
 *   plain DOM, not Angular (ADR-0044 rule 2). The main process must never
 *   import this file — `electron/tsconfig.json` compiles `shared/` without
 *   the DOM lib and explicitly excludes it, so an accidental main-side
 *   import is a compile error, not silent leakage;
 * - async/callback only, no framework types: a plugin takes no Angular
 *   version dependency, and a future out-of-process host stays possible;
 * - `CodeMirrorModules` hands out the HOST's `@codemirror/*` module
 *   instances (ADR-0044 rule 1): plugins must never import `@codemirror/*`
 *   at runtime — a second copy composes wrong, silently. `import type` for
 *   CM types is fine.
 *
 * A registration under an id that is taken is refused and logged; the
 * earlier one stays, and the returned function does nothing.
 */
import type { DocumentText } from '../comment-documents';
import type { CommentListHandle, CommentListSpec, CommentsHere } from './comment-lists';
import type { ChatMessage, LlmCapabilities, LlmDebugEntry, ManifestView } from '../llm';
import type { AppSettings } from './app-settings';
import type { BudgetChange, BudgetsView, SpendReport } from '../budget';
import type { ChangedPageView, ChangeReportCallbacks, ChangeReportView, DecisionCardCallbacks, DecisionCardView, PlanCardView, QuestionAnswer, QuestionCardCallbacks, QuestionCardView } from '../cards';
import type { DictationOutcome } from './dictation';
import type { ElementNotesApi } from './element-note';
/* eslint-disable drey/module-barrel -- the SDK names types only; through the barrel they would lead to Drey's inside (scripts/packages/guards.mjs) */
import type { ContextProvider } from '../conversation/context';
import type { ComposerContext, SlashSource } from '../conversation/composer';
import type { ComposerChip, ComposerSelection, MentionItem, MentionSource } from '../conversation/composer-chips';
import type { ChatNoteTurn } from '../conversation/chat-note/types';
import type { ModelAsk, ModelAskOptions, ModelChatPlace, ModelRunningTurn, ModelTurn, ModelTurnParts } from '../conversation/model-conversation';
import type { TurnAttachment } from '../conversation/attachments';
import type { ConversationModels, ConversationRef, ConversationResponder, ModelChoice, TurnHandle, TurnRequest, TurnResult, TurnSink } from '../conversation/responder';
import type { ConversationMeta } from '../conversation/conversation';

export type { ConversationModels, ModelChoice, ModelOption } from '../conversation/responder';
/* eslint-enable drey/module-barrel */
import type {
  FilesContextMenuItem,
  FilesContextMenuTarget,
  SectionSearchScope,
  VaultOpOptions,
} from './main-plugin-api';
import type {
  SectionSearchPage,
  SectionSearchPageRequest,
  HitMark,
  TagSearchHit,
  TagSearchQuery,
} from './search-types';
import type { TagEntry } from './search-types';
import type { VaultFileEntry, VaultStatus } from './vault-types';
import type { TranscriptHandle, TranscriptOptions, TranscriptTool } from './transcript';
import type { BoardCard, BoardHandle, BoardOptions } from './board';
import type { TerminalSeam } from './terminal';
import type { ViewProposalsApi } from './view-proposal';
import type { WorkspaceStateReports } from './workspace-states';
import type { BranchTitleSource, FilesRootItem, RepositoryRef } from './files-root';
import type { PluginManifest } from './manifest';
import type { SkillView } from './skills';
import type { PluginI18nApi, Unsubscribe } from './main-plugin-api';

// The Files-seam shapes live in main-plugin-api.ts (DOM-free, so a
// plugin's shared ground can import them on both sides); re-exported
// here so a plugin renderer imports everything from one surface.
export type {
  FilesContextMenuItem,
  FilesContextMenuTarget,
} from './main-plugin-api';

/** The text selection in the focused editor surface, as offsets into the buffer. */
export interface PluginSelection {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}

/** One open document (open tab), text or contributed kind. */
export interface OpenDocumentInfo {
  /** Vault-relative path, or the synthetic key of a contributed doc (`browser://…`). */
  readonly path: string;
  /**
   * The doc's vault id (ADR-0051); null for non-vault docs (a
   * contributed kind like `browser://…`, or a never-located scratch tab).
   */
  readonly vaultId: string | null;
  readonly name: string;
  readonly kind: string;
  readonly dirty: boolean;
  /** Live editor buffer, LF. */
  readonly buffer: string;
  /** Content as last saved / loaded from disk, LF. */
  readonly saved: string;
  /**
   * SDK 1.179 (req-999): a file outside every vault its route shows read-only (a ticket's
   * changed file). Absent = false. A conversation's note and selection chips do not follow it.
   */
  readonly readOnly?: boolean;
  /** SDK 1.226: the file is not UTF-8 text, so nothing may change it (`setBuffer` answers false). Absent = false. */
  readonly otherEncoding?: boolean;
  /** SDK 1.253: the vault file a contributed tab shows (`addDoc`'s `file`). Absent: it names none, or the document is text. */
  readonly file?: { readonly vaultId: string; readonly path: string };
}

/** Which open tab a bare path means (SDK 1.195). */
export interface OpenTabOptions {
  /**
   * The vault of the tab: a tab of this path in another vault is never taken. `null` = a tab that
   * belongs to no vault. Absent: the active vault's tab, else the only open tab with that path --
   * two vaults may hold the same path, so name the vault wherever it is known.
   */
  readonly vaultId?: string | null;
}

/** The open tab a new one lands beside. */
export interface BesideOptions {
  /**
   * An open tab's path identity (a vault-relative path or a contributed key like `thread://ticket`): its pane takes
   * the focus before the landing is decided, so a plain open lands in that pane and `split` opens the fresh pane off
   * it. An anchor that is not open changes nothing: the focused pane decides.
   */
  readonly beside?: string;
  /** The vault of the tab `beside` names, as `vaultId` in {@link OpenTabOptions}. */
  readonly besideVaultId?: string | null;
}

/** The active (focused-pane) document, plus its selection. */
export interface ActiveDocument extends OpenDocumentInfo {
  /** The selected text; null when nothing is selected, as in the event `selection-changed`. */
  readonly selection: PluginSelection | null;
  /** Where the caret stands, as an offset into the buffer; null when no editor surface has it. */
  readonly caret: number | null;
}

/**
 * The focus document (SDK 1.126, req-749; SDK 1.129, req-763): the document a conversation is about -- the
 * middle document of the document area's band, whichever column has the caret. It carries a `selection` only
 * while the caret is in it too: the selection belongs to the surface the user edits in.
 */
export type FocusDocument = ActiveDocument;

/**
 * Document events. `buffer-changed` is debounced (~150 ms) by the host —
 * per-keystroke callbacks would make every plugin a perf hazard.
 */
export type DocumentChangeEvent =
  /** `path` is the BARE vault-relative path (the `OpenDocumentInfo.path`
   * identity), with the owning vault in `vaultId` — not the internal
   * `vaultId::path` doc key. */
  | { type: 'active-changed'; path: string | null; vaultId: string | null }
  | { type: 'buffer-changed'; path: string; vaultId: string | null; content: string }
  | { type: 'dirty-changed'; path: string; vaultId: string | null; dirty: boolean }
  | { type: 'docs-changed' }
  /**
   * The focused editor surface's selection changed (SDK 1.86, req-490), debounced like
   * `buffer-changed`. `selection` is null when the surface has none (an empty range counts
   * as none) or no editor surface is the edit target any more.
   */
  | { type: 'selection-changed'; selection: PluginSelection | null }
  /**
   * The focus document changed (SDK 1.126, req-749; SDK 1.129, req-763): another document stands in the
   * middle of the band.
   */
  | { type: 'focus-changed'; path: string | null; vaultId: string | null };

/** What `ui.confirm` asks (SDK 1.102). */
export interface PluginConfirmRequest {
  readonly title?: string;
  readonly message: string;
  readonly confirmLabel?: string;
  readonly cancelLabel?: string;
  readonly danger?: boolean;
}

/** A proposed rewrite, routed through the shared confirmation dialog. */
export interface RewriteRequest {
  readonly path: string;
  /** The vault of the open tab, as in {@link OpenTabOptions}. */
  readonly vaultId?: string | null;
  readonly before: string;
  readonly after: string;
  /** Dialog header, e.g. "Meeting log". */
  readonly title: string;
  /** One-line description shown under the title. */
  readonly summary?: string;
  /** `'document'` renders the aligned side-by-side diff, `'localized'` the line diff. */
  readonly previewStyle: 'localized' | 'document';
}

/**
 * What became of a rewrite: the tab holds it; the owner declined; or he agreed and no tab took it (closed meanwhile, its
 * text is another by now, or it takes no text), so nothing changed and the text is still the plugin's to keep.
 */
export type RewriteOutcome = 'written' | 'declined' | 'not-written';

/** Where a widget docks. Same three sides the shell has. */
export type PluginDockSide = 'left' | 'right' | 'bottom';

/** What a widget's header-status callback may read. */
export interface PluginStatusContext {
  /**
   * True while the panel is closed -- only its icon shows in the dock's
   * strip, where the status value becomes part of the icon's tooltip.
   * (Until SDK 1.19 a closed panel was "collapsed to its header"; the name
   * stayed.)
   */
  readonly collapsed: boolean;
}

/**
 * A dock panel contribution. `id` is dock-state identity
 * (`localStorage['drey.dock']` + `widgets.disabled` key on it) — a plugin
 * replacing a built-in widget MUST reuse the built-in's id or every user's
 * layout resets (ADR-0044 rule 5).
 */
export interface PluginWidgetContrib {
  readonly id: string;
  /** Header label (the shell styles it; sentence case). */
  readonly title: string;
  /**
   * The panel's glyph in its dock's icon strip (SDK 1.19) -- a name from the
   * host's vendored set, the same vocabulary as `ui.icon`. Absent or
   * unknown, the strip shows the title's first letter.
   */
  readonly icon?: string;
  readonly defaultDock: PluginDockSide;
  readonly defaultOpen: boolean;
  readonly defaultFlex: number;
  /**
   * SDK 1.60: the panel's place in its default dock on a fresh layout and
   * after `View → Reset layout` -- lower first, the built-in panels use
   * steps of ten (Calendar 10, Files 20). Absent: after
   * every ordered panel, in registration order. Never moves a panel in a
   * layout the user already has.
   */
  readonly order?: number;
  /** Body fills the frame instead of scrolling (no second scrollbar). */
  readonly flush?: boolean;
  /** Header status value (dimmed, right after the title) — recomputed on shell change detection. */
  status?(context: PluginStatusContext): string | null;
  /**
   * SDK 1.67: `true` while something in the panel needs a look -- the host
   * draws the orange LED on the panel's strip icon, **only while the panel
   * is closed** (an open panel shows its own marks). Re-read on the same
   * tick as `status` (`ui.refreshStatus()` after a change); the host
   * attaches no meaning to it.
   */
  attention?(): boolean;
  /**
   * Builds the panel's own control row into the shared header (right-aligned,
   * shown on hover or focus, e.g. a refresh button). The element is styled by
   * the shell; return cleanup.
   */
  headerActions?(el: HTMLElement): () => void;
  /**
   * SDK 1.54: the plugin draws the panel's title. The host mounts the
   * element's content INSIDE the 28 px title position and keeps the rest of
   * the header its own: the fold chevron, the drag by the header, the
   * right-click menu, the `status` after the title and the hover / active
   * controls. The content must fit the title's height and may not take the
   * header's drag: the host lets a press on a `button` inside it stay a
   * click, any other press still drags the panel. `title` stays required
   * (tooltip, strip label, the panel menu). Return cleanup.
   */
  headerTitle?(el: HTMLElement): () => void;
  /**
   * SDK 1.226: `true` when what the panel shows belongs to the open workspace. The header then names it after the
   * title, with the host's own switcher: the button, the menu and the questions are those of *Files*, also while the
   * panel stands as a tab. The host draws it and switches; the plugin is not asked and not told, because the window
   * starts over on the next workspace. A long name is shortened, and the header's controls keep their place. Absent or
   * false: the header is the title alone.
   */
  readonly workspaceSwitcher?: boolean;
  /**
   * SDK 1.54: earlier widget ids this panel replaces (`['search', 'tasks']`
   * for a merged panel). A stored layout (any view) that names one gets the
   * panel at that place with that open / fold / size state, once; when
   * several are named the first in the dock list wins the place.
   */
  readonly aliases?: readonly string[];
  /**
   * SDK 1.151 (req-853): the panel can stand on the band as a tab -- a column
   * of its own beside the documents. Only then its header menu offers *Open as
   * a tab*; the tab's header offers *Back to the dock* and *Close*. The panel
   * is open in one place at a time: while it stands as a tab its dock draws it
   * closed, and its strip icon brings the tab forward. Its body is mounted ONCE
   * and the element moves between the dock and the tab: `mount` is not called
   * again for a move, and its cleanup runs only when the panel is
   * unregistered. The body must lay out at any width, from a dock's 280 px to
   * a reading column. Absent or false: the panel stays in the docks.
   */
  readonly tabView?: boolean;
  /**
   * SDK 1.151 (req-853): the tab's name while the panel stands as a tab (the
   * Assistant: the conversation on screen); `null` or absent names it by
   * `title`. Re-read on the status tick -- call `ui.refreshStatus()` after
   * the name changed.
   */
  tabTitle?(): string | null;
  /** Build the panel body; return cleanup (called on unregister). */
  mount(el: HTMLElement): () => void;
}

/** Where a panel looks (SDK 1.226): the open note, the folder in front with Notes, or the whole workspace. */
export type FindScope = 'file' | 'vault' | 'all';

/** What the head of a panel that finds things holds (`ui.createFindHeader`): the field's content and the scope. */
export interface FindQuery {
  readonly tags: readonly string[];
  readonly text: string;
  readonly scope: FindScope;
}

/** What changed a query (SDK 1.226); `submit` is Enter, with the query as it was. */
export type FindChange = 'text' | 'tags' | 'scope' | 'clear' | 'submit';

/** Options of `ui.createFindHeader` (SDK 1.226). */
export interface FindHeaderOptions {
  /** The glyph at the left end of the field, a name of `ui.icon`: `search`, `filter`. */
  readonly icon: string;
  /** Accessible label of the field. */
  readonly label: string;
  readonly query: FindQuery;
  /** Every change the owner makes, at once. The panel keeps the query and answers with `show`. */
  onChange(query: FindQuery, cause: FindChange): void;
}

/** The head of a panel that finds things (SDK 1.226). */
export interface FindHeaderHandle {
  /** The field with Clear, and under it the row *Note, Folder, Workspace*. Put it at the top of the panel. */
  readonly element: HTMLElement;
  /** The right end of that row, empty: the panel's own switches (`icon-btn`) go here. */
  readonly actions: HTMLElement;
  /**
   * Draws a query without firing `onChange`. `withNotes`: *Folder* covers the notes folder too, and its tooltip says so.
   * `failed`: the field is outlined, because its text cannot be used.
   */
  show(query: FindQuery, state?: { readonly withNotes?: boolean; readonly failed?: boolean }): void;
  /** Focuses the field with its text selected. */
  focus(): void;
  /**
   * Gives the list under the head its keys. It becomes one Tab stop: rows are the buttons marked `data-find-row` (a fold
   * head also carries `aria-expanded` and stands in a `.find-group`), and further controls of a row are marked
   * `data-find-part` and share a `[data-find-line]` with it. Up and Down go from row to row, Left and Right fold and reach
   * the parts, Escape returns to the field. The list may be redrawn at any time.
   */
  attachList(list: HTMLElement): void;
  /** Reads `text` out politely, one second after the last call. */
  announce(text: string): void;
  dispose(): void;
}

/** One row of a panel's `⋯` menu (`ui.openPanelMenu`, SDK 1.226). */
export type PanelMenuRow =
  | FindMenuEntry
  | { readonly kind: 'item'; readonly label: string; readonly title?: string; readonly disabled?: boolean; run(): void };

/** One menu row a find mode contributes (SDK 1.54). */
export type FindMenuEntry =
  | { readonly kind: 'check'; readonly label: string; readonly checked: boolean; run(): void }
  | { readonly kind: 'label'; readonly label: string }
  | { readonly kind: 'separator' };

/**
 * @deprecated since SDK 1.226: Search is a panel without modes, so no mode is drawn. A list of your own is a dock panel
 * (`ui.registerWidget`) with `ui.createFindHeader` at its top.
 */
export interface FindModeContrib {
  readonly id: string;
  /** The word in the panel title (sentence case). */
  readonly label: string;
  /** Left to right among the modes; lower first. */
  readonly order: number;
  /** The header's status value for this mode, `null` = none. */
  status(query: FindQuery): string | null;
  /** The mode's rows of the panel's ⋯ menu, after the shared "Look in" group. */
  menu(query: FindQuery): readonly FindMenuEntry[];
  /**
   * Mounts the mode's list into `listHost` and returns an updater the panel
   * calls with every new query, plus the cleanup.
   */
  mount(listHost: HTMLElement, query: FindQuery): FindModeHandle;
}

/** @deprecated since SDK 1.226, with `FindModeContrib`. */
export interface FindModeHandle {
  /** The query changed (the mode re-renders). */
  update(query: FindQuery): void;
  /** The mode's own data changed: the panel re-reads `status` and `menu`. */
  onChange(listener: () => void): Unsubscribe;
  /** The mode is hidden or the panel unmounts. */
  dispose(): void;
}

/**
 * A Settings category contributed by a plugin. Its edits save immediately
 * (rule 3). The host draws the page header -- `label` as the title,
 * `description` below it -- so `mount` builds only the fields.
 */
export interface PluginSettingsPageContrib {
  readonly id: string;
  /** Category-list label and page title. */
  readonly label: string;
  /** Category-list sub-label. */
  readonly hint: string;
  /** One sentence under the page title (SDK 1.20). */
  readonly description?: string;
  /**
   * Parts of a long page (SDK 1.46). The Settings screen lists them as
   * expandable entries under the category; a click scrolls the page to the
   * element `mount` marked `data-settings-section="<id>"`, and the entry of
   * the section in view is highlighted while the page scrolls. The page
   * stays ONE scrolling column -- the host owns the width.
   */
  readonly sections?: readonly PluginSettingsSection[];
  /**
   * The page's searchable settings (SDK 1.46): the Settings search matches
   * `label`, `description` and `key` across all pages and opens the page at
   * the setting (the element marked `data-setting-key="<key>"`, else the
   * `section`, else the first element with this exact `label`).
   */
  readonly entries?: readonly PluginSettingsEntry[];
  /**
   * SDK 1.87 (req-491): where the page shows. `'page'` (the default) is an
   * entry of its own in the Plugins group; `'plugins'` is for a plugin with a
   * setting or two -- no page of its own, its `mount` fills a section of
   * Settings → Panels and plugins under the plugin's `label` (the host draws
   * that head; `description` and `sections` are not shown). Its `entries`
   * stay searchable and its id still opens there.
   */
  readonly placement?: 'page' | 'plugins';
  mount(el: HTMLElement): () => void;
}

/** A card of a Settings page (SDK 1.87, req-491): `api.ui.settings.card`. */
export interface SettingsCardOptions {
  /** The section head above the card; none for a page's only card. */
  readonly title?: string;
  /** Marks the group as a section of the page (`data-settings-section`, see `sections`). */
  readonly section?: string;
}

/** One row of a card: the name, one quiet line of description, the control on the right. */
export interface SettingsRowOptions {
  readonly label: string;
  /** One line, only where the label does not say what happens (req-491). */
  readonly description?: string;
  /** The search key (`data-setting-key`, see `PluginSettingsEntry.key`). */
  readonly key?: string;
  /** A dependent option, indented under the row above it. */
  readonly sub?: boolean;
  /** The label in the status red (a dangerous switch). */
  readonly danger?: boolean;
}

export interface SettingsToggleOptions {
  readonly value: boolean;
  readonly disabled?: boolean;
  onChange(value: boolean): void;
}

export interface SettingsSelectOptions {
  readonly value: string;
  readonly options: readonly { readonly value: string; readonly label: string }[];
  readonly disabled?: boolean;
  onChange(value: string): void;
}

/** A text field; `onChange` fires when the field is left or on Enter. */
export interface SettingsTextOptions {
  readonly value: string;
  readonly type?: 'text' | 'password' | 'url';
  /** Code-like values (a path, a command) in the mono face. */
  readonly mono?: boolean;
  /** 320 px instead of 240. */
  readonly wide?: boolean;
  readonly disabled?: boolean;
  onChange(value: string): void;
}

export interface SettingsNumberOptions {
  readonly value: number;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly disabled?: boolean;
  onChange(value: number): void;
}

export interface SettingsButtonOptions {
  readonly label: string;
  /** `secondary` (the fill, default), `primary` (the accent; one per page). */
  readonly kind?: 'secondary' | 'primary';
  readonly danger?: boolean;
  readonly disabled?: boolean;
  onClick(): void;
}

/** A row's handle: one call per control, in the order they show. */
export interface SettingsRowHandle {
  readonly element: HTMLElement;
  toggle(options: SettingsToggleOptions): HTMLInputElement;
  select(options: SettingsSelectOptions): HTMLSelectElement;
  text(options: SettingsTextOptions): HTMLInputElement;
  number(options: SettingsNumberOptions): HTMLInputElement;
  button(options: SettingsButtonOptions): HTMLButtonElement;
  /** A plain value (a status, a version) in the control column. */
  value(text: string): HTMLElement;
  /** Any element in the control column (a swatch picker, a badge). */
  custom(el: HTMLElement): void;
  /** Replaces the description line; `''` removes it. */
  setDescription(text: string): void;
}

/** A card's handle: `element` is the group (head + card) to append. */
export interface SettingsCardHandle {
  readonly element: HTMLElement;
  /** The card itself. */
  readonly card: HTMLElement;
  row(options: SettingsRowOptions): SettingsRowHandle;
  /** Free content across the card's width, where a page truly needs it (a list editor). */
  block(el: HTMLElement): void;
  /** A button at the right of the section head (e.g. *Install…*). */
  headButton(options: SettingsButtonOptions): HTMLButtonElement;
}

/** The Settings builder (SDK 1.87, req-491): base and plugin pages draw the same card and row. */
export interface SettingsUi {
  card(options?: SettingsCardOptions): SettingsCardHandle;
}

/**
 * A card a plugin adds to Settings → Workspace for the active workspace (SDK 1.100, req-600):
 * what the plugin keeps per workspace sits beside the workspace's own cards, before *Workspace
 * file*, and goes with the plugin when it is disabled. The base attaches no meaning to it.
 */
export interface WorkspaceSettingsCardContrib {
  readonly id: string;
  /** The card's entry in the page's section list. */
  readonly label: string;
  /** Searchable rows: the Settings search opens Settings → Workspace at them. */
  readonly entries?: readonly PluginSettingsEntry[];
  /**
   * Builds the card into `el` (one `api.ui.settings.card`, its `section` = `id`) for the workspace
   * whose page is open, active or not (req-602); returns the cleanup. Mounted again when the workspace's main folder or `docs:` changes.
   */
  mount(el: HTMLElement, workspace: WorkspaceSettingsContext): () => void;
}

/** A workspace as a contributed card sees it (SDK 1.100, req-600; any workspace since req-602). */
export interface WorkspaceSettingsContext {
  readonly id: string;
  /** The main folder on this device, absolute. */
  readonly mainFolder: string;
  /** The main folder's vault id, for `vault.*` calls. */
  readonly mainVaultId: string;
  /** The definition's `docs:` folder when it lies in the main folder (`docs: main:<folder>`), else ''. */
  readonly docsFolder: string;
  /** Writes `docs: main:<folder>` into the definition; '' removes the key. */
  setDocsFolder(folder: string): Promise<void>;
  /** Shows a file or folder of the main folder in the system's file manager. */
  reveal(relativePath: string): Promise<void>;
}

/**
 * SDK 1.141 (req-847): one row of the *Default prompts* card in Settings → Assistant — a prompt whose
 * shipped default the owner can add to or replace, or a persona copy he edited. The host draws the card;
 * the plugin that owns the text says where it comes from, how it is opened and, when Drey's default moved
 * on since he replaced it, what *Show difference* compares.
 */
export interface DefaultPromptRow {
  /** Unique within its source. */
  readonly key: string;
  readonly label: string;
  /** Where the text comes from, one line (*Drey's default, your addition*). */
  readonly source: string;
  /** `prompt` = a shipped default; `profile` = an edited persona copy, under *Profiles you edited*. */
  readonly kind: 'prompt' | 'profile';
  /** Present only when Drey's default changed since the owner replaced it: the comparison *Show difference* opens. */
  readonly difference?: DiffRequest;
  /** Opens the file the row reads. */
  open(): void;
}

/** SDK 1.141 (req-847): a plugin's rows of the *Default prompts* card, read each time the card is drawn. */
export interface DefaultPromptSource {
  readonly id: string;
  rows(): Promise<readonly DefaultPromptRow[]>;
}

/** One section of a plugin settings page (SDK 1.46). */
export interface PluginSettingsSection {
  readonly id: string;
  readonly label: string;
}

/** One searchable setting of a plugin settings page (SDK 1.46). */
export interface PluginSettingsEntry {
  readonly key: string;
  readonly label: string;
  readonly description?: string;
  readonly section?: string;
}

/**
 * A contributed document kind — a tab that is not a text or image file
 * (the browser tab is the built-in example). `serialize`/`restore` back the
 * session history; `mount` builds the pane body. Recreate tabs from a
 * snapshot with `documents.addDoc(kind, path, name)` inside `restore`.
 */
export interface PluginDocKindContrib {
  readonly kind: string;
  /** Session-snapshot data for one open doc of this kind, or null for stateless kinds. */
  serialize(path: string): unknown;
  /** Recreate one doc of this kind from its snapshot data. */
  restore(path: string, data: unknown): void;
  /** Build the pane body; return cleanup (called when the tab unmounts). */
  mount(el: HTMLElement, path: string): () => void;
  /** Tab-strip favicon (any img-able URL), or null for the fallback glyph. */
  favicon?(path: string): string | null;
  /** Tab-strip fallback glyph — an icon name from the host's vendored set. */
  icon?: string;
  /**
   * SDK 1.246: the glyph of one tab, in place of its favicon and the kind's `icon`, while a program does something
   * there; `label` is its tooltip. Null: the tab looks as always.
   */
  tabSign?(path: string): { readonly icon: string; readonly label: string; readonly tone: 'working' | 'needs-you' | 'quiet' } | null;
  /**
   * The id of a view preset (`ui.registerView`) this kind
   * belongs to. Adding a tab of this kind switches to that view first, so
   * the tab opens there; `stayInView` on `documents.addDoc` opts out. Ignored
   * while a session is restored, and when no such view exists.
   */
  homeView?: string;
  /** Status-bar text for the active doc of this kind, or null. */
  statusText?(path: string): string | null;
  /** The doc's pane gained/lost focus (e.g. to gate a find-in-page chord). */
  onFocused?(path: string, focused: boolean): void;
  /**
   * SDK 1.202: for a kind that saves by itself. Writes what still waits of every open tab, before the window closes or
   * starts over, and resolves how many tabs still hold unsaved changes; the owner is then asked. The tabs stay usable.
   */
  flush?(): Promise<number>;
  /**
   * SDK 1.253: for a kind that saves by itself. A tool is about to change this file: write what waits of it, and answer
   * whether the file holds everything the tabs show. False keeps the tool from writing; so does a throw.
   */
  settle?(file: { readonly vaultId: string; readonly path: string }): Promise<boolean>;
}

/**
 * Where a newly opened tab lands (SDK 1.35): beside the document it was opened
 * from. Both values mean the same: with an area to the right of that document's
 * (ADR-0156) the tab enters there; else it enters the band right after the
 * caret's document, which stays the active one when two columns or more are in
 * view, the new tab being its neighbour with the caret; with one column the new
 * tab becomes the active one. Absent, it enters there as the active one. An
 * already-open tab reveals, in another area where it stands -- from two columns on it moves to stand right after
 * the caret's document (SDK 1.158, req-890); a focused dock band opens it there
 * plainly.
 */
export type DocSplit = 'right' | 'down';

/**
 * Takes over the opening of vault files by name suffix (SDK 1.16,
 * ADR-0064), ahead of the base text / image / PDF routing. `open` is
 * expected to add a tab of the plugin's own doc kind
 * (`documents.addDoc`); when it throws, the base routing applies.
 */
export interface FileOpenerContrib {
  /**
   * Lower-case name suffixes including the dot (`.drawio`, `.drawio.svg`).
   * The longest matching suffix across all openers wins.
   */
  readonly extensions: readonly string[];
  /**
   * SDK 1.97 (req-585): narrows the opener to some files of its suffixes — false leaves the file to the
   * next opener and the base routing, without a failure. Must be cheap and pure. Absent = every file
   * with a matching suffix.
   */
  matches?(path: string, vaultId: string | null): boolean;
  /** `vaultId` is the file's vault (ADR-0051), null when none is known. */
  open(path: string, vaultId: string | null): void;
}

/** What a plugin opens for a link target it claims (SDK 1.200). */
export interface LinkTargetClaim {
  /** The hover text of the link. */
  readonly title: string;
  /**
   * False: the name is this plugin's, but there is nothing to open now. The link is drawn like a missing one, a
   * click still calls `open`, which says why, and no note is created. Absent = it is there.
   */
  readonly found?: boolean;
  /** `anchor` is the link's `#heading` without the `#`, or null. A rejection is shown to the user. */
  open(anchor: string | null): void | Promise<void>;
}

/**
 * Says what a `[[name]]` opens that is no note of a vault, e.g. a ticket's
 * id (SDK 1.200). A note or file of that name always wins; no note is
 * created for a claimed name.
 */
export interface LinkTargetContrib {
  /** Null for a name that is not this plugin's. Cheap and pure: asked for every unresolved link drawn. */
  claim(target: string): LinkTargetClaim | null;
}

/** How a wikilink is drawn (SDK 1.200): whether a click opens something that exists, and the hover text. */
export interface LinkHint {
  readonly found: boolean;
  readonly title: string;
}

/**
 * The first layout of a view preset (SDK 1.39): which panels sit in which
 * dock. Panel ids are dock widget ids (`ui.registerWidget`, or a core
 * panel's). Unknown ids are skipped; a panel named nowhere stays in its
 * default dock, closed. Only used the first time the view is shown --
 * afterwards the user's own arrangement is what is saved.
 */
export interface ViewPresetLayout {
  /**
   * SDK 1.212: the view stands on the frame of Notes: the same panels in the same two strips at the same widths, so
   * no panel moves when the owner switches between them; `left`, `right`, `leftW` and `rightW` are not read. A panel
   * the frame does not name stands after the frame's in its default dock, by its `order`; the ones `open` names first.
   * `open` names what is open, the plugin's own panels too. A panel in the bottom dock waits there folded, unless
   * `folded` is given: then only the docks it names are folded at first (`[]`: none).
   */
  readonly frame?: true;
  readonly left?: readonly string[];
  readonly right?: readonly string[];
  readonly bottom?: readonly string[];
  /** Listed panels shown open; the others show only their dock-strip icon. Default: all listed. */
  readonly open?: readonly string[];
  /** Side docks folded away at first. */
  readonly folded?: readonly ('left' | 'right')[];
  /**
   * The bottom dock's first height in px (SDK 1.51), clamped like a user's
   * resize. Absent: the default height. Like the rest of the layout, only
   * used the first time the view is shown.
   */
  readonly bottomH?: number;
  /** The side docks' first widths in px (SDK 1.82), clamped like a user's drag; absent: the default width. */
  readonly leftW?: number;
  readonly rightW?: number;
  /** Listed panels that show only their header at first (SDK 1.82); the others are expanded. */
  readonly collapsed?: readonly string[];
  /**
   * Tabs the view opens for itself (SDK 1.50): each is a contributed doc
   * kind and the path/key the kind's `restore` opens. Applied every time
   * the view is switched to, for each tab that is not open in the view
   * (so a closed tab comes back on the next visit, as the view's own
   * layout -- board 7h: a view owns its tabs).
   */
  readonly openTabs?: readonly { readonly kind: string; readonly path: string }[];
}

/**
 * A button on a message card of a conversation target (SDK 1.41). `tone`
 * only orders the look: `primary` is the filled one; `link` (SDK 1.139,
 * req-819) a quiet link in the accent after the buttons.
 */
export interface ConversationCardAction {
  readonly id: string;
  readonly label: string;
  readonly tone?: 'primary' | 'quiet' | 'link';
  /**
   * SDK 1.146 (req-850): the button shows another card of the thread instead of calling `act` — the Assistant scrolls
   * to the card with this id and focuses it. *Show the new card* on a replaced card's line.
   */
  readonly reveal?: string;
}

/** One line of a card's list (SDK 1.55); `dot` draws a small status dot before the text. */
export interface ConversationCardRow {
  readonly text: string;
  readonly dot?: 'attention' | 'negative';
}

/**
 * One line of a card the owner decides by itself (SDK 1.94, req-550: the standing memory card): its text, a
 * quieter line under it, and icon-only buttons at its end. A click calls `act(card.id, action.id, line.id)`.
 */
export interface ConversationCardLine {
  readonly id: string;
  readonly text: string;
  readonly sub?: string;
  /** Icon-only buttons; `label` is their `title` and accessible name. */
  readonly actions: readonly { readonly id: string; readonly label: string; readonly icon: 'check' | 'x' }[];
}

/**
 * One run of text in a card's tracked-change preview (SDK 1.107, req-653): unchanged text, or text a change
 * inserts (`ins`, drawn underlined) or deletes (`del`, drawn struck) — the look of ADR-0124's tracked changes.
 */
export interface ConversationCardTrackedPart {
  readonly text: string;
  readonly change?: 'ins' | 'del';
}

/** One line of a tracked block (SDK 1.146, req-850): a changed line as its runs, or a line of unchanged context. */
export interface ConversationCardTrackedRow {
  readonly parts: readonly ConversationCardTrackedPart[];
  readonly context?: boolean;
}

/**
 * One block of a card's tracked-change preview (SDK 1.146, req-850): the changed lines of a section with their context,
 * `heading` the section's name drawn above them, `gap` a quiet line drawn before the block (*… 84 unchanged lines …*).
 * The target words both.
 */
export interface ConversationCardTrackedBlock {
  readonly heading?: string;
  readonly gap?: string;
  readonly rows: readonly ConversationCardTrackedRow[];
}

/**
 * A card under a conversation message (SDK 1.41): a proposal with buttons
 * (`kind: 'card'`), or an answer card whose `choices` the Assistant shows
 * above the composer and sends back as the next message (`kind: 'choices'`).
 * Content-agnostic -- the host and the Assistant only draw it.
 */
export interface ConversationCard {
  readonly id: string;
  readonly kind: 'card' | 'choices';
  /** The card's body; may be empty when the card has a `title` and rows instead. */
  readonly text: string;
  /** A quiet line above the `title` (SDK 1.109, req-670): what kind of card it is, e.g. "Create and start". */
  readonly kicker?: string;
  /** A bold heading above the body (SDK 1.55). */
  readonly title?: string;
  /** A status dot before the `title` (SDK 1.55): peach `attention`, red `negative`. */
  readonly dot?: 'attention' | 'negative';
  /** An icon before the `title` (SDK 1.107, req-653): a name of the app's icon set (`file-text`, `rocket`, `message-square`); an unknown name draws none. */
  readonly icon?: string;
  /** A small quiet tag (SDK 1.107, req-653): the kind of change Pia proposes; drawn under the body since SDK 1.146 (req-850). */
  readonly tag?: string;
  /**
   * A tracked-change preview under the body (SDK 1.107, req-653): one row per changed line, each a run of parts;
   * drawn on the content surface with inserted text underlined and deleted text struck (ADR-0124's look).
   */
  readonly tracked?: readonly (readonly ConversationCardTrackedPart[])[];
  /**
   * The tracked-change preview as blocks (SDK 1.146, req-850): only the changed lines with a little context, each
   * block under its heading. Drawn in place of `tracked` in an area that scrolls once it is half the panel's height.
   */
  readonly trackedBlocks?: readonly ConversationCardTrackedBlock[];
  /**
   * The card's body opens something (SDK 1.146, req-850): a click on the card outside its buttons, links and fields
   * calls `act(card.id, 'open')`; the text is the card's `title` and accessible name for that click. A decided `line`
   * card with it opens the same way.
   */
  readonly open?: string;
  /** A quiet line under the body (SDK 1.109, req-670): who works on it, e.g. "Ben → You". */
  readonly who?: string;
  /** A short list of lines under the body (SDK 1.55). */
  readonly rows?: readonly ConversationCardRow[];
  /**
   * Lines folded under a quiet toggle, closed by default (SDK 1.109, req-670): the facts a card keeps but does not
   * lead with. `label` is the toggle's text; drawn after `rows`, which stay visible.
   */
  readonly details?: { readonly label: string; readonly rows: readonly ConversationCardRow[] };
  /**
   * A card that is only its buttons (SDK 1.109, req-670): drawn without the card surface, under the cards before it —
   * *Confirm all (n)* under the cards of one reply.
   */
  readonly bare?: boolean;
  /**
   * A decided card as one quiet line (SDK 1.143, req-848): `icon` (default `check`), then `title` in the quiet ink — no
   * surface, no text, no buttons. *Allowed: read concepts/chestnut.md, for this conversation*.
   */
  readonly line?: boolean;
  /** Lines decided one by one, each with its own icon buttons, under the rows (SDK 1.94). */
  readonly lines?: readonly ConversationCardLine[];
  /** Small framed figures in one row under the body (SDK 1.56): `spent 21 %`, `resumes 00:00`. */
  readonly chips?: readonly string[];
  /** A quiet line at the card's bottom, under the buttons (SDK 1.55): who or when. */
  readonly meta?: string;
  /** Free small line under the text (a state, an outcome). */
  readonly note?: string;
  /**
   * req-315 (SDK 1.62): the before/after of a prompt patch, as the engine
   * reads a diff — `@@ line N` groups, `- old` / `+ new` lines. Drawn as a
   * mono block between the body and the buttons; present only on the
   * Mission Control card that changes a persona's instructions.
   */
  readonly diff?: string;
  /** Buttons of a `card`; empty once it is decided. */
  readonly actions?: readonly ConversationCardAction[];
  /**
   * An answer written on the card (SDK 1.65): a text field and a send button under the body. What the owner types goes
   * to `act(card.id, 'reply', text)` — never into the composer — so the answer is addressed to this card and no other.
   * `field` is the field's accessible name, `send` the button's label (the target words both). Drawn only while the
   * card is open: the target leaves `reply` off once it is answered. The tickets plugin's worker-question card uses it.
   */
  readonly reply?: { readonly field: string; readonly send: string };
  /** Options of a `choices` card; a pick is sent as the owner's next message. */
  readonly choices?: readonly { readonly label: string; readonly recommended?: boolean }[];
  /**
   * SDK 1.157 (req-899): the card is a question to the owner — the host draws the one
   * question card (`ui.createQuestionCard`) in place of the card's other fields, with its own Send. His answer goes to
   * `act(card.id, 'answer', JSON.stringify(answer))` (a `QuestionAnswer`); the target answers with the view's `answered`
   * set once it took the answer, and the card turns into its answered form.
   */
  readonly question?: QuestionCardView;
  /**
   * SDK 1.167 (req-942): the card is drawn by the renderer it names, registered by a plugin
   * (`api.conversations.registerCardRenderer`); `text` is what the host draws where no renderer of that id is registered.
   */
  readonly render?: ConversationCardRender;
  /**
   * SDK 1.254: whether the card waits for the user's answer. Of a card a renderer draws the host cannot see it: such a
   * card asks unless it says `false`, and a conversation by voice waits beside it until his next message.
   */
  readonly asks?: boolean;
}

/**
 * The turn's manifest as the usage line's hover record shows it (SDK 1.95, req-546, board
 * `companion/boards/turn-manifest.html`): what rode the turn's prompt. The target aggregates
 * its own manifest into this view; the host only draws it. SDK 1.145 (D-210): `local` — the model ran on
 * this computer; only then does a turn without a price read *none (local)*.
 */
export type ConversationTurnManifest = ManifestView;

/**
 * The tokens one turn of a target's thread cost, as its provider reported them (SDK 1.95,
 * req-546): the quiet usage line under the reply, with the turn's manifest where the target
 * wrote one. Absent where the provider reported nothing — never zeros.
 */
export interface ConversationUsage {
  readonly input: number;
  readonly output: number;
  /** Served from / written to the provider's prompt cache; present when the numbers are known. */
  readonly cacheRead?: number;
  readonly cacheWrite?: number;
  /** How many requests the turn took. */
  readonly rounds?: number;
  /** The model the turn ran on. */
  readonly model?: string;
  /** The turn's manifest (req-540): the local debug record; absent on turns without one. */
  readonly manifest?: ConversationTurnManifest;
}

/** One message of a conversation target's thread (SDK 1.41). */
export interface ConversationMessage {
  readonly id: string;
  readonly role: 'user' | 'agent';
  /** When it was said, ISO 8601 (SDK 1.91, req-528): the Assistant draws a day label where a new day starts. */
  readonly at?: string;
  /** Plain Markdown text. */
  readonly text: string;
  /** SDK 1.275: `text` is no Markdown and is drawn as it stands: no link, picture or formatting in it. */
  readonly plain?: true;
  /** SDK 1.246: the chat read one of the owner's own web tabs, so every link in its thread is drawn with its whole address. */
  readonly fullAddresses?: boolean;
  /** Who speaks when it is not the target itself (a relay's persona). */
  readonly author?: string;
  /** SDK 1.278: the profile that answers, where it is not the default one: its name stands above the answer. */
  readonly by?: string;
  /** A chip under the author, e.g. "via Mission Control". */
  readonly via?: string;
  /** Folded reasoning, shown dim. */
  readonly thought?: string;
  /**
   * A quiet line of progress (SDK 1.66), for the in-flight message only — e.g. "Writing · 120 words" while an answer is
   * being written but not yet streamed as text. Already worded by the target. The Assistant draws it dim, one line, after the
   * Thinking block and before the text; it is not part of any finished message.
   */
  readonly progress?: string;
  readonly cards?: readonly ConversationCard[];
  /** A failure that is not a message: title and detail lines (the error card). */
  readonly error?: { readonly title: string; readonly lines: readonly string[] };
  /**
   * The turn's tokens (SDK 1.95, req-546, board 7aj): the Assistant draws the quiet usage line
   * under the reply, its hover record carrying the manifest where there is one. Only the target's
   * own replies carry it.
   */
  readonly usage?: ConversationUsage;
  /**
   * SDK 1.117 (req-686): the message is a build's line — the Assistant draws the hand-over provider's card for
   * `ref` in its place, and the line as written when no provider draws one.
   */
  readonly handOver?: { readonly ref: string; readonly note?: string };
  /**
   * A plain line (SDK 1.64): `time` is the stamp the target already formatted. The Assistant draws the message's
   * `text` dim, one line, the time before it, without a card, an author or buttons. The tickets plugin's Mission
   * Control thread carries the workers' events this way.
   */
  readonly line?: {
    readonly time: string;
    /**
     * What the line opens (SDK 1.108, D-153): the Assistant draws it as a control with `label` as its tooltip, and a
     * click calls `act(id, 'open')`. Absent, the line opens nothing and does not look clickable.
     */
    readonly open?: { readonly id: string; readonly label: string };
    /**
     * SDK 1.123 (req-693): the line is a tool call of a session the target streams (a ticket's run) — drawn as the
     * transcript's own quiet tool row: its name, what it was called on, its outcome, running or failed. Absent, the
     * line's `text` is read as an engine event (verb, ticket, meta).
     */
    readonly tool?: TranscriptTool;
    /**
     * SDK 1.128 (D-173): the line is the set-up of a session the target streams (where it runs, its slot, pool and
     * route, how the process was launched) — no tool call. A run of them folds apart from the tool calls, under the
     * host's own label, its `text` drawn as a quiet line that wraps.
     */
    readonly setup?: true;
  };
  /**
   * SDK 1.166 (req-941): images the owner's message carries — drawn under his words, a vault image opening in its tab
   * on a click. Only a `user` message carries them.
   */
  readonly images?: readonly ConversationImage[];
  /**
   * SDK 1.239 (ADR-0166): what earlier work learned, as the answer to this message was given it, in the wording that was
   * sent: one quiet line under his words that opens to them. An empty list says that from here on there are none. Only a
   * `user` message carries them.
   */
  readonly given?: readonly { readonly text: string; readonly from: string }[];
  /**
   * SDK 1.166 (req-941): the message's own buttons, icon-only under it (replay, retry, insert); a click calls the
   * target's `actOnMessage(message.id, action.id)` — never `act`, which is a card's — and a target without it gets
   * none drawn. The id `copy` is the host's: it copies the message's text, no call. Absent: a reply keeps the host's
   * Copy, the owner's message has none. The message being written (`live`) has none.
   */
  readonly actions?: readonly ConversationMessageAction[];
  /**
   * SDK 1.166 (req-941): the turn's own steps before its text (a tool call each, `running` while it runs), already worded
   * by the target — drawn as the transcript's folded steps, with the thinking in the turn's one quiet line.
   */
  readonly steps?: ConversationSteps;
  /** SDK 1.250 (ADR-0181): the names of the skills whose text the model had for this answer, told in the turn's quiet line. */
  readonly skills?: readonly string[];
  /** SDK 1.250: the same skills with their files, on the message that has the answer's Details: a row there opens each. */
  readonly skillFiles?: readonly { readonly name: string; readonly vaultId: string; readonly path: string; readonly draft?: true }[];
  /** SDK 1.166 (req-941): how long the thinking took, ms — drawn after its label. */
  readonly thinkingMs?: number;
  /** SDK 1.166 (req-941): how long the answer took, ms — drawn in the reply's hover tail, after the model. */
  readonly durationMs?: number;
  /**
   * SDK 1.168 (req-943): the model that answered, first in the reply's hover tail (*glm-5.3-flash · 20 s*) where the
   * message carries no `usage` (whose record names it).
   */
  readonly model?: string;
  /**
   * SDK 1.168 (req-943): the message is still being written — drawn as the live one (no buttons, the thinking and the
   * answer streaming) while it keeps the id it will have once it lands, so what the reader unfolded stays unfolded.
   * The id `live` (SDK 1.63) still means the same.
   */
  readonly streaming?: true;
}

/**
 * An image of a message (SDK 1.166, req-941): a vault file (`path`, vault-relative, in `vaultId` or the active vault) or
 * a `src`. A `src` is drawn only as a `data:image/…` or `blob:` URL — never a remote or `file:` one, since a message may
 * carry a model's words; a `path` that leaves the vault (`..`, absolute) is neither drawn nor opened.
 */
export interface ConversationImage {
  readonly path?: string;
  readonly vaultId?: string;
  readonly src?: string;
  readonly alt: string;
  /** Tooltip; typically the vault path. */
  readonly title?: string;
}

/** A button of a message (SDK 1.166, req-941): icon-only, `label` its tooltip and accessible name. */
export interface ConversationMessageAction {
  readonly id: string;
  readonly label: string;
  /** An icon of the host's set (as for `ui.icon`). */
  readonly icon?: string;
  /** Off as the target built it. */
  readonly disabled?: boolean;
  /**
   * What the host must have for the button to work, judged by the host as it draws (a state the target never hears
   * of): `open-note` — a note open in the editor (the Assistant's *Insert*). Not met, the button rests.
   */
  readonly needs?: ConversationActionNeed;
}

/** A condition of a message's button the host judges (SDK 1.166, req-941); more may be added, as a minor. */
export type ConversationActionNeed = 'open-note';

/** A turn's own steps (SDK 1.166, req-941), worded by the target. */
export interface ConversationSteps {
  /** The fold's summary (`2 reads · 1 edit`). */
  readonly label: string;
  /** A warning after the label (`1 failed`). */
  readonly alert?: string;
  /** How long the steps ran, ms. */
  readonly ms?: number;
  readonly tools: readonly TranscriptTool[];
  /**
   * SDK 1.167 (req-942): the steps in their order, a step a tool call or a card a renderer draws (the Assistant's task
   * block); drawn in place of `tools` when present. A target that hands `entries` still names its calls in `tools`.
   */
  readonly entries?: readonly ConversationStepEntry[];
}

/**
 * Card renderers (SDK 1.167, req-942, ADR-0133): a card of a conversation the plugin that registered its
 * renderer draws — the base transcript holds the place, the plugin its look. The card's `text` is the fallback where
 * no plugin draws it (the plugin is off, or the renderer is unknown).
 */
/** The renderer a card names and what it hands it (`ConversationCard.render`). */
export interface ConversationCardRender {
  /** The renderer's id, `<plugin id>.<name>` — a plugin registers renderers in its own namespace only. */
  readonly renderer: string;
  /** The renderer's own data; the host only hands it on. */
  readonly data: unknown;
}

/** What a renderer may ask of the host that draws its card. */
export interface ConversationCardContext {
  /** The card's button, as the host runs a card's own (`ConversationTarget.act(card.id, actionId, value)`). */
  act(actionId: string, value?: string): Promise<void>;
  /** A turn of this conversation is running: a renderer's button that would start one rests. */
  busy(): boolean;
  /** Draws the thread again — after the renderer's own state changed (a tick, a choice). */
  rerender(): void;
}

/** The responder's own cards of one answer, by where they stand; the base draws everything else of the turn. */
export interface ModelTurnCards {
  /** Opens the turn, before the thinking and the steps. */
  readonly before?: readonly ConversationCard[];
  /** In place of a tool call's row among the steps, by the call's index in `turn.tool`. */
  readonly steps?: Readonly<Record<number, ConversationCard>>;
  /** Between the steps and the answer: what the turn wrote (the note's `written` entries); the steps never list those calls. */
  readonly written?: readonly ConversationCard[];
  /** Under the answer, above its buttons. */
  readonly under?: readonly ConversationCard[];
  /** SDK 1.248: the responder's own buttons beside *Copy*, *Retry* and *Insert*; a click is its target's `actOnMessage`. */
  readonly actions?: readonly ConversationMessageAction[];
}

/** What the responder brings. All are called for this conversation's own turns only. */
export interface ModelConversationSpec {
  /** The plugin's own responder (`registerResponder`). */
  readonly responder: string;
  /**
   * What the message carries beside its words; `notice` says what was left out. A rejection, or parts without `vaults`, is
   * the error line and nothing goes out. Stop does not wait for it: what it resolves with then is dropped.
   */
  prepare(ask: ModelAsk): Promise<{ readonly parts: ModelTurnParts; readonly notice?: string; /** SDK 1.278: `ConversationMessage.by` of the answer while it is written. */ readonly by?: string }>;
  /** The turn is in the chat note and on screen; `notice` replaces the one of `prepare`. A rejection is the error line; the turn stays sent. */
  landed?(result: TurnResult): Promise<{ readonly notice?: string } | void>;
  /**
   * The responder's cards of an answer, for the turns of this conversation's open chat only. Asked each time the note
   * was read, never while a turn streams, and drawn from at once: a promise is not waited for. Where it throws or
   * returns no cards the turn stands without them — its words, steps and usage line are the base's.
   */
  cards?(turn: ModelTurn): ModelTurnCards;
  /**
   * SDK 1.246: the responder's cards of the turn that runs, below its words so far: what it waits for the owner with.
   * Asked at every change of the stream and drawn from at once. The host runs no action of a card while a turn runs, so
   * such a card has a renderer whose buttons go to the plugin's own main side.
   */
  liveCards?(turn: ModelRunningTurn): readonly ConversationCard[];
}

/**
 * A conversation over the base's chat notes (SDK 1.175, req-962, ADR-0133): the base keeps which chat is open,
 * its note as read, the running turn with its stream, the notice and the error line, Stop and the restart, and makes
 * the messages; the responder says what a message carries (`prepare`), what its result means (`landed`) and which
 * cards of its own stand in an answer (`cards`).
 */
export interface ModelConversation {
  /** This instance's id; two may show one chat. */
  readonly id: string;
  /** The open chat's id; null = the next message begins a new one. */
  chat(): string | null;
  /** Which new chat is open, null on a chat note (`ConversationThread.newChat`). */
  newChatToken(): string | null;
  /**
   * The open chat's turns as the messages a target hands the host (`ConversationThread.messages`): the owner's words,
   * the answer with its steps and usage line, the responder's `cards`. The same list until the note is read again.
   */
  messages(): readonly ConversationMessage[];
  /** The running turn's messages (`ConversationTarget.live`), under the ids they land with. */
  live(): readonly ConversationMessage[];
  /** Every chat note, newest first, and whether the last listing failed. */
  chats(): readonly ConversationMeta[];
  chatsFailed(): boolean;
  refreshChats(): Promise<void>;
  /** A turn is prepared or runs. */
  asking(): boolean;
  /** When the running turn started (ms); null while none runs or it is still prepared. */
  since(): number | null;
  notice(): string | null;
  error(): string | null;
  /** Sets the notice or the error line; `{}` clears both. */
  say(line: { readonly notice?: string; readonly error?: string }): void;
  /** Opens a chat, also over a `place` still listing; nothing while a turn runs. A read overtaken by another open is dropped. */
  open(chat: string): Promise<void>;
  /** A new chat bound to nothing; nothing while a turn runs. */
  startNew(): void;
  /**
   * The newest chat of `place`, or a new one when it has none; `chat`: that chat instead, null = a new one. Nothing
   * while a turn runs, when the chats cannot be listed, or once a later call came.
   */
  place(place: ModelChatPlace, chat?: string | null): Promise<void>;
  /**
   * Sends a message into the open chat. False: nothing of it is in the chat note — not taken, refused, stopped or
   * failed; the notice or the error line says why, and the words are the caller's to keep. True: the turn is written;
   * what failed after that (the note not read, `landed` rejected) stands in the error line, and it is never sent again.
   */
  ask(text: string, options?: ModelAskOptions): Promise<boolean>;
  /** Stop: the turn that is prepared or runs. */
  stop(): void;
  /**
   * Cuts the open chat from a message of the owner on and returns that message: the one `messageId` names, or the
   * one the named answer replied to. Null when nothing was cut: a message of another chat, or a turn runs.
   */
  rewind(messageId: string): Promise<ChatNoteTurn | null>;
  /** Called after every change. */
  subscribe(listener: () => void): () => void;
  /** Stops a running turn and lets go; with its plugin at the latest. */
  dispose(): void;
}

/** What a renderer drew (SDK 1.167): the card's node, and what lets go of it. */
export interface ConversationCardDrawn {
  readonly node: HTMLElement;
  /**
   * Called once the node leaves the thread: drawn anew as another node, removed, the thread taken down, or the renderer
   * unregistered (its plugin disabled). Not called when a redraw hands back the same node. Release listeners and timers.
   */
  destroy?(): void;
}

/** A plugin's renderer of cards (`api.conversations.registerCardRenderer`). */
export interface ConversationCardRenderer {
  /** `<plugin id>.<name>`; a taken id or one outside the plugin's namespace is refused and logged. */
  readonly id: string;
  /**
   * The targets whose cards this renderer draws beyond its own plugin's (`ConversationTarget.id`). A card of any other
   * target that names it stands as its text: no target can have another plugin's renderer draw data it made up.
   */
  readonly targets?: readonly string[];
  /**
   * The card's node; called again whenever its version changes. Check `card.render.data` before you trust it — throw
   * (the card then stands as its text) where it is not the shape you draw.
   */
  draw(card: ConversationCard, context: ConversationCardContext): ConversationCardDrawn;
  /**
   * What the node depends on beyond the card (its own state): the host draws the card anew when the card or this
   * changes. Absent: the card alone.
   */
  version?(card: ConversationCard): string;
}

/** One of a turn's steps (`ConversationSteps.entries`): a tool call as the host draws it, or a card a renderer draws. */
export type ConversationStepEntry = { readonly tool: TranscriptTool } | { readonly card: ConversationCard };

/** A conversation target's current thread (SDK 1.41). */
export interface ConversationThread {
  /** Stable id of the thread (a session file, a persona); null for a fresh, unsent one. */
  readonly id: string | null;
  /**
   * SDK 1.174: beside `id: null`, the target's own token for this new chat. The host names it in the turn
   * (`TurnRequest.conversation.newChat`), so a message never lands in a new chat begun after it.
   */
  readonly newChat?: string;
  /**
   * SDK 1.199 (D-293): beside `id: null`, the chat to show could not be read, so this is no new chat. The host keeps the
   * chat it knew and writes nothing typed meanwhile to disk. A failed read of a known chat rather keeps that chat's `id`.
   */
  readonly unread?: boolean;
  /**
   * SDK 1.199 (D-293): beside `id: null`, what this new chat is bound to (a document's key), as the target names it. The
   * words a new chat left unsent come back in the next one bound to the same; absent, in the next one bound to nothing.
   */
  readonly boundTo?: string;
  readonly title: string;
  readonly messages: readonly ConversationMessage[];
  /** One quiet line under the thread (what this thread is, when that is not obvious). */
  readonly notice?: string;
  /**
   * SDK 1.168 (req-943): what went wrong with the last turn, in the error ink after the notice — the shape of a message's
   * `error` (its title, then its detail lines); the target's `dismissNotice` takes it away with the notice.
   */
  readonly error?: { readonly title: string; readonly lines: readonly string[] };
  /** SDK 1.168 (review of req-943): the line of a thread without messages, in the target's words; absent, the host's. */
  readonly empty?: string;
  /**
   * SDK 1.128 (D-173): a session the thread streams is at work and has not asked anything — the Assistant draws the
   * transcript's working line (the accent dot) with these words at the thread's end, as while its own send runs.
   * Already worded by the target; absent or empty = no such line.
   */
  readonly working?: string;
  /**
   * SDK 1.130 (D-180): beside `working`, the session's last sign of life (ISO) — the Assistant says how long the
   * session has been quiet once that is a minute (`Working · nothing for 4 minutes`) and counts it on while the line
   * stands. Absent = the target's words as they are.
   */
  readonly workingSince?: string;
  /**
   * What the target reads along with this thread, as short labels (SDK 1.43)
   * -- a note it has loaded by itself. The Assistant shows them as chips
   * above the composer.
   */
  readonly attached?: readonly string[];
  /**
   * SDK 1.146 (req-850): the card the owner's next message refers to — *Revise* on a card. The Assistant draws it as a
   * removable chip above the composer (`label`) and puts the focus in the composer when it appears; the target sends
   * the reference with the message itself. The chip's × calls `act(id, 'drop-reference')`.
   */
  readonly reference?: {
    readonly id: string;
    readonly label: string;
    readonly drop: string;
    /** SDK 1.187: a deliberately addressed target may mark the chip and composer frame with the muted accent. */
    readonly emphasis?: 'accent';
  };
}

/** One earlier thread of a target, for the history list (SDK 1.41). */
export interface ConversationThreadMeta {
  readonly id: string;
  readonly title: string;
  /** ISO stamp of the last change. */
  readonly updatedAt: string;
  /** Open cards that wait for a decision. */
  readonly pending?: number;
  /**
   * SDK 1.123 (req-693): the topic this chat is on (`ConversationTarget.topic()` of it — a ticket's chat). A list row
   * that carries it turns the target to it; absent, the chat opens on the topic it is read with.
   */
  readonly topic?: string;
  /** SDK 1.174 (req-945): what the list row says after the stamp; empty = nothing. Absent: the target's label. */
  readonly about?: string;
  /**
   * SDK 1.174: a head this row stands under, before the others (the Assistant's: the open document its chat is about);
   * the rest then follows under *Other chats*. Absent: the row stands in the one list, by its last change.
   */
  readonly group?: string;
}

/**
 * One topic of a target's chats (SDK 1.76, req-396): the target keeps one chat
 * per topic and the Assistant lists the topics of the current speaker under
 * its name. The host attaches no meaning to the id.
 */
export interface ConversationTopic {
  readonly id: string;
  readonly label: string;
  /** Hover text; absent = the label. */
  readonly description?: string;
  /** Something on this topic waits for the owner — a dot beside it. */
  readonly needsAttention?: boolean;
}


/** One message of a comment thread, as the Comments panel hands it over (SDK 1.78, ADR-0113). */
export interface CommentMessageInfo {
  readonly author: string;
  /** RFC 3339. */
  readonly timestamp: string;
  /** Plain text. */
  readonly text: string;
}

/** One place of a change in several places (SDK 1.142, req-830). */
export interface CommentPlaceInfo {
  /** The passage the place replaces; for an insertion the passage it goes after. */
  readonly quote: string;
  readonly proposed: string;
  readonly insertAfter: boolean;
}

/** One open comment thread of a note (SDK 1.78). */
export interface CommentThreadInfo {
  /** The thread's id — what the comment tools name as `thread`. */
  readonly id: string;
  /** The passage the thread is about; empty for a comment on the whole note. */
  readonly quote: string;
  /** 1-based line of the passage in the open buffer; null when detached or note-level. */
  readonly line: number | null;
  /** The passage is gone from the note. */
  readonly detached: boolean;
  /** The root first, then the replies, in order. */
  readonly messages: readonly CommentMessageInfo[];
  /**
   * Present when the thread is one of the Assistant's suggestions (req-404): what it proposes for the passage —
   * its first place. `places` (SDK 1.142, req-830) lists every place of a change in several places, the first
   * included; absent for a change in one place.
   */
  readonly suggestion?: { readonly proposed: string; readonly insertAfter: boolean; readonly places?: readonly CommentPlaceInfo[] };
}

/** A change of the Assistant's the owner rejected (SDK 1.106, req-654): what it proposed for which passage. */
export interface RejectedChangeInfo {
  readonly quote: string;
  readonly proposed: string;
  readonly insertAfter: boolean;
}

/**
 * The owner's comments sent to be answered (SDK 1.144, req-849): the note and the threads his unsent messages stand in.
 */
export interface CommentReviseRequest {
  readonly vaultId: string;
  /** Vault-relative path of the note (it is the active tab). */
  readonly path: string;
  /** The threads he sent — each ends with his messages that were not answered yet. */
  readonly threads: readonly CommentThreadInfo[];
  /**
   * SDK 1.144 (req-849): the owner pressed *Send to Pia* — every thread in `threads` waits for an answer in it, in
   * one turn; and the changes he rejected since the last send, so they are not proposed again.
   */
  readonly send: { readonly threadIds: readonly string[]; readonly rejected: readonly RejectedChangeInfo[] };
}

/**
 * An answer under way (SDK 1.120, req-699). `done` never rejects: it resolves to the answer's own words and
 * who signs them — which the base writes into the thread when the answer did not arrive there by itself (a
 * model without tools) — or to null when there is no answer (a failure, a cancel). `cancel` stops it.
 */
export interface CommentAnswer {
  readonly done: Promise<{ readonly text: string; readonly author: string } | null>;
  cancel(): void;
}

/**
 * A plugin's proposed text for an open note (SDK 1.78, req-404): it becomes a change that waits — since SDK 1.142
 * (req-830) one change whose places are the runs of changed words. Resolves to how many places were written.
 */
export interface CommentSuggestRequest {
  /** The note's vault; null for the active one. */
  readonly vaultId: string | null;
  readonly path: string;
  /** The whole note as the plugin proposes it. */
  readonly after: string;
  /** Who suggests it; default "Assistant". */
  readonly author?: string;
  /** The change's reason, shown on its card (SDK 1.142); empty for none. */
  readonly why?: string;
}

/**
 * SDK 1.193 (D-284): why `comments.suggest` wrote nothing although the text differs: the change would act on an open
 * change of another author (`author`) or on an open suggestion this app did not write (`foreign`), or the note cannot
 * take one (`unavailable`): it is no saved Markdown note of a vault, or its comments file cannot be read.
 */
export interface CommentSuggestRefusal {
  readonly reason: 'author' | 'foreign' | 'unavailable';
  /** Who signed what stands there; empty when the file does not say. */
  readonly author: string;
  /** The passage the change would have acted on, as it stands in the note. */
  readonly passage: string;
  /** The refusal in the owner's words, from the base's catalog: a plugin shows it as it is. */
  readonly words: string;
}

/** SDK 1.193 (D-284): what `comments.suggest` did. */
export interface CommentSuggestResult {
  /** How many places the new change has; 0 when none was written. */
  readonly places: number;
  /** Set when the store refused the change: nothing was written. Null otherwise (also for no difference). */
  readonly refused: CommentSuggestRefusal | null;
}

/**
 * Answers a reply of the owner in a comment thread — the Assistant checks it and answers in the thread; its
 * changes to the text are tracked changes. Returns the answer under way (SDK 1.120), or nothing when it
 * does not take the request (the model is switched off): the base then shows nothing.
 */
export type CommentReviser = (request: CommentReviseRequest) => CommentAnswer | void;

/**
 * A review profile (SDK 1.127, req-698, concept D8 / D11): what one fresh review pass of a document checks.
 * `label` names it in the picker and signs its comments; `instructions` are the pass's hand-over — what to
 * look for, in English, as the model reads it.
 */
export interface ReviewProfile {
  readonly id: string;
  readonly label: string;
  readonly instructions: string;
}

/** Where review profiles come from (SDK 1.127): read each time the owner opens the pick. */
export type ReviewProfileSource = () => readonly ReviewProfile[] | Promise<readonly ReviewProfile[]>;

/**
 * Somebody the Assistant can talk to besides its own model (SDK 1.41,
 * `conversations.registerTargets`). The Assistant draws the switcher, the
 * thread, the cards and the composer; the plugin that registers the target
 * owns what answers. The host attaches no meaning to the content.
 */
export interface ConversationTarget {
  /** Stable id, namespaced (`mycorp.helper`). */
  readonly id: string;
  readonly label: string;
  /** Targets with the same `group` fold into one switcher segment with a menu of their labels. */
  readonly group?: string;
  /** Hover text of the segment. */
  readonly description?: string;
  /** An icon name of the host's set (as for `ui.icon`) for the switcher; absent = a generic one (SDK 1.43). */
  readonly icon?: string;
  /**
   * SDK 1.181 (review of D-312): the plugins, besides yours, that may `startTurn` on this target in one of its existing
   * conversations; the base declines every other plugin's (`TurnResult.declined`). Its own host and a new conversation
   * are always taken. Absent = none; no wildcard.
   */
  readonly guests?: readonly string[];
  /** The current thread (the newest one on first call). */
  thread(): Promise<ConversationThread>;
  /**
   * One owner message; resolves with the thread after the answer. A failure of a message you took is an `error` message.
   * It rejects, with the reason, only when the message was not taken (since SDK 1.199: it stands in no chat): the host
   * says the reason and puts the words back into the draft of the chat they were sent in. `options.conversation` (SDK
   * 1.199) is that chat, named when the owner pressed Enter: your thread's `id`, or `id: null` with the `newChat` it
   * carried. He may have opened another one since, so check it before you take the message, and reject when it is not
   * the chat you would send in.
   * `options.context` (SDK 1.43) is reference text gathered for this message (the open document, the selection, a
   * plugin's chip): the target may hand it to its model as read-only background; it is never the owner's words and
   * not part of the thread. `options.vaults` (SDK 1.92, req-540; SDK 1.185 every vault of the workspace in front,
   * `turnVaults`) is the turn's scope as vault ids: a target whose model reads notes reads only these. Absent: an
   * older host, and the target keeps its own scope. `options.readPrivate` (SDK 1.189, ADR-0141): an attachment main
   * admitted into `context` came from a *Private* folder (only for a target whose plugin's reader may read Private,
   * `registerTargetReader`) — the target binds its conversation to connections allowed to read Private.
   * `options.typed` (SDK 1.274): what of the words he typed or dictated himself, as `TurnRequest.typed` says it.
   */
  send(text: string, options?: { readonly conversation?: ConversationRef; readonly context?: string; readonly vaults?: readonly string[]; readonly signal?: AbortSignal; readonly readPrivate?: true; readonly typed?: true | string }): Promise<ConversationThread>;
  /**
   * SDK 1.230: whether the model of the next turn reads files itself, with a `vault_read` over the vaults `send` is
   * given. The base then names a long attached text file (its path, as that tool takes it, and its size) in
   * `options.context` and leaves its text out. A text up to 6,000 characters rides along, up to 10,000 for all of them
   * in their order; a file with changes that are not saved yet, and a tab that was never saved, always keep theirs.
   * Asked at every send. Absent or false: every text rides, as for a model without tools.
   */
  readsFiles?(): boolean;
  /**
   * SDK 1.160 (req-878, ADR-0133): `send` honours `options.signal` — the owner's Stop aborts it, and the target ends
   * the answer as soon as it can and resolves with the thread. The composer offers Stop only for such a target.
   */
  readonly stops?: boolean;
  /**
   * A button on a card; `text` (SDK 1.65) is what the owner wrote on a card's `reply` field (`actionId` is then `reply`),
   * or (SDK 1.94) the id of the card line whose icon button was clicked.
   */
  act(cardId: string, actionId: string, text?: string): Promise<ConversationThread>;
  /** Starts a fresh thread. */
  newThread(): Promise<ConversationThread>;
  /**
   * SDK 1.166 (req-941): one of a message's own buttons (`ConversationMessage.actions`) was clicked; resolves with the
   * thread after it. A card's buttons go to `act`. Absent: a message's buttons are not drawn.
   */
  actOnMessage?(messageId: string, actionId: string): Promise<ConversationThread>;
  /**
   * SDK 1.166 (req-941): the thread's `notice` can be dismissed — the host draws it as a notice a click takes away and
   * calls this; it resolves with the thread without it. Absent: the notice stays a quiet line.
   */
  dismissNotice?(): Promise<ConversationThread>;
  /** Earlier threads, newest first; absent = the target keeps one. */
  history?(): Promise<readonly ConversationThreadMeta[]>;
  /** Opens one earlier thread. */
  open?(id: string): Promise<ConversationThread>;
  /**
   * SDK 1.123 (req-693): every chat of the target, across its topics, newest first — what the Assistant's one chat
   * list holds beside its own chats. Absent = the target's chats stand in no list but its own history's.
   */
  chats?(): Promise<readonly ConversationThreadMeta[]>;
  /**
   * SDK 1.123 (req-693): the composer's placeholder while this target is the one talked to, already worded by the
   * target (`Message the worker…` while a session of the ticket runs). Absent or empty = the host's *Message {label}…*.
   */
  readonly placeholder?: string;
  /**
   * The thread changed without a call from the Assistant (SDK 1.43) -- the
   * note the target follows changed, or an answer arrived by another way.
   * The Assistant reads `thread()` again. Returns the unsubscribe.
   */
  onThreadChange?(listener: () => void): Unsubscribe;
  /**
   * The answer being written while `send` is on its way (SDK 1.63): a target
   * that streams returns the message so far — its `thought` and `text` fill
   * — or null while nothing has arrived. The Assistant draws it after the
   * thread and the owner's pending words, and drops it when `send` resolves
   * with the thread that holds the finished answer.
   *
   * SDK 1.133 (req-778): a list is the turn so far in order — its step lines (messages with `line.tool`, one per
   * tool call, running until it ends) and then the message being written. The Assistant draws the step lines as it
   * draws a thread's: one row, or the fold *N tool calls*. A single message stays valid and is drawn as before.
   */
  live?(): ConversationMessage | readonly ConversationMessage[] | null;
  /** The live answer changed (SDK 1.63): the Assistant reads `live()` again. Returns the unsubscribe. */
  onLiveChange?(listener: () => void): Unsubscribe;
  /**
   * SDK 1.67: the target said something the owner has not looked at yet --
   * the mark the Assistant draws as a LED on the target's switcher segment
   * and, with the panel closed, on its dock icon. The target decides what
   * counts (an answer or a card, not a plain line) and keeps what is seen;
   * the host attaches no meaning to it.
   */
  needsAttention?(): boolean;
  /**
   * SDK 1.67: the owner is looking at this target's thread -- the Assistant
   * shows it as the active one. The target takes what it said so far as
   * seen; `needsAttention()` then answers false until it says more.
   */
  seen?(): void;
  /** `needsAttention()` has a different answer (SDK 1.67). Returns the unsubscribe. */
  onAttentionChange?(listener: () => void): Unsubscribe;
  /**
   * A strip the target draws itself, pinned above the thread (SDK 1.72, req-364 — Mission Control's
   * "Running now"): while this target is the active one the Assistant hands it an element between the
   * panel head and the messages, and calls the returned cleanup when it leaves (another target, the
   * chat list, the panel closed). Plain DOM; the target keeps the element current and leaves it empty
   * when it has nothing to show. Absent = no strip.
   */
  pinned?(host: HTMLElement): Unsubscribe;
  /**
   * SDK 1.76 (req-396): the topics this target keeps a chat on, the current one included; absent = one chat.
   * Read again on `onThreadChange` and `onAttentionChange`.
   */
  topics?(): readonly ConversationTopic[];
  /** SDK 1.76: the id of the topic the thread is on now; absent or null = the target has no topics. */
  topic?(): string | null;
  /** SDK 1.76: turns to one topic's chat and resolves with its thread. An id the target does not know starts that topic. */
  setTopic?(id: string): Promise<ConversationThread>;
  /**
   * SDK 1.97 (req-585): this target keeps the day's chats on this topic. On the day's work — a tab no
   * plugin claims that is no note (the daily note, a view, an image), or a claim without a topic — the
   * Assistant turns this target to it, on its newest chat. The first target that sets it holds the day;
   * absent everywhere, the day's chats are the Assistant's own chat notes.
   */
  readonly dayTopic?: string;
  /**
   * SDK 1.77 (req-400): the composer's model picker for the chat on screen (the current topic's);
   * absent or null = the composer shows no model button for this target. Read again on `onThreadChange`
   * and after every call that resolves with a thread.
   */
  models?(): ConversationModels | null;
  /** SDK 1.77: picks a model for the chat on screen only (an option's id; null = back to the default). Rejects with the reason it was refused. */
  setModel?(id: string | null): Promise<void>;
  /** SDK 1.150 (req-873): picks the effort (an option's id of `models().effort`; null = the default). Rejects with the reason it was refused. */
  setEffort?(id: string | null): Promise<void>;
  /**
   * SDK 1.134 (req-784): the commands the chat on screen offers now. The composer's `/` lists them beside the prompts,
   * under their own head; a command that does not apply is left out, never listed disabled. Read when the menu opens.
   * Absent or empty = the menu lists the prompts only.
   */
  commands?(): readonly ConversationCommand[];
  /**
   * SDK 1.134: runs one of `commands()` on the chat on screen and resolves with its thread. The composer inserts no
   * text: the `/word` that chose it goes. Never rejects: a failure is an `error` message, as for `send`.
   */
  runCommand?(id: string): Promise<ConversationThread>;
  /**
   * SDK 1.172 (req-945): what this conversation keeps of the base composer while it is on screen — its note and
   * selection chips, what the owner attached, staging on paste and drop, the attach menu's own rows and the queue.
   * Absent: the composer keeps the attachments itself and shows none of the rest (Pia's).
   */
  readonly composer?: ConversationComposer;
  /**
   * SDK 1.174 (req-945 B2): takes the whole turn instead of `send` — the words, the conversation, the note and the
   * selection by path and vault, the attachments by path, the turn's vaults — and runs it on its responder in
   * main (`startTurn` of its `responder`), where the base's parse and its attachment gate judge every part as for any
   * desk turn. The turn goes to the conversation it names (`conversation`: the id, or a new chat's `newChat` token) or
   * is rejected — never to the chat that happens to be open. The base drops every text but the owner's words and the selection, and every block but the selection's; main
   * reads the files. Resolves with the thread
   * after the answer; rejects when the turn was not taken (it failed, or Stop ended it) — the composer then gives the
   * words back, and the thread says why. `signal` is Stop. Its `send` is not called by the base host.
   */
  sendTurn?(turn: TurnRequest, signal: AbortSignal): Promise<ConversationThread>;
  /**
   * SDK 1.174: the named responder this conversation's turns run on (the Assistant's `assistant`): its model menu and
   * its plugin's chips stand in the composer. A target with one is a general chat: the host starts on it while no
   * target keeps the day, and *New chat* waits for its turn to end.
   */
  readonly responder?: string;
  /**
   * SDK 1.174: a turn this conversation runs now, however it began (a *Retry*, an answered question, an opening sent by
   * a command) — since when (ms since the epoch, null while not known), and its Stop; null = none. Told by
   * `onThreadChange`. `live()` then holds the owner's words too. While it runs the owner stays in the chat; not with
   * `elsewhere` (SDK 1.276): the turn is another program's in the chat on screen, and he may go to the next one.
   */
  running?(): { readonly since: number | null; readonly elsewhere?: true; stop(): void } | null;
  /** SDK 1.174: the panel head while this conversation is on screen; absent = the day's words or the label. */
  head?(): string;
  /** SDK 1.174: the name of the panel's tab; null = the panel's title. Absent = the label. */
  tabTitle?(): string | null;
  /**
   * SDK 1.174: words the conversation puts into its composer (a replayed question, an opening that could not go out) —
   * the host writes them there, ready to send, before what he has typed, or keeps them as a draft while the panel is
   * not on screen. `chat`: the chat they belong to; with another one on screen they wait in that chat's draft.
   */
  onWords?(listener: (words: string, chat?: string) => void): Unsubscribe;
  /**
   * SDK 1.174: this conversation lets a plugin offer the composer parts it keeps none of itself
   * (`conversations.registerComposerParts`: the Assistant's note chip, files and `@` over Pia's day). Absent: none.
   */
  readonly guestParts?: boolean;
}

/** SDK 1.174: which conversation a strip stands over (`conversations.registerStrip`). */
export interface ConversationScreen {
  /** The target on screen; null = none. */
  targetId(): string | null;
  /** Another conversation, or another chat of it, is on screen. Since SDK 1.234 also: `answer()` changed. */
  onChange(listener: () => void): Unsubscribe;
  /**
   * SDK 1.234: what was said since this chat came on screen, to read along while it is written; null = nothing yet.
   * What stood there before is not in it. The chat may have read a *Private* folder and does not say so here: keep the
   * words on this computer.
   */
  answer(): ScreenAnswer | null;
  /** SDK 1.254: a spoken conversation in this chat. Only a strip of the place `composer` has it. */
  readonly talk?: ScreenTalk;
}

/**
 * SDK 1.254: what the chat on screen does. `question`: a card waits for the user's answer. `approval`: a dialog waits for
 * him. `choosing`: he has a menu of the field open, or what it led to, such as the system's file dialog. None of them can
 * be answered over `ScreenTalk`.
 */
export type ScreenState = 'idle' | 'working' | 'question' | 'approval' | 'choosing';

/**
 * SDK 1.254: a plugin holds a conversation in the message field: it says when the microphone goes on and when the message
 * goes out. The host writes the words (`registerDictation`), sends what stands in the field, and draws all of it; the
 * plugin never sees the field.
 */
export interface ScreenTalk {
  /** `ConversationScreen.onChange` tells of a change. */
  state(): ScreenState;
  /** Why the microphone of the field did not open the last time, as a sentence; null: it did, or nobody asked. */
  refused(): string | null;
  /** Begins a conversation. One that runs in this chat is over. Without a press of the user's just before it is over at once. */
  begin(on: TalkListener): Talk;
}

/** SDK 1.254: the plugin's side of a conversation that runs. After `over` its calls do nothing. */
export interface Talk {
  /** On: as if the user pressed the microphone. Off: what is still on its way is written down, and nothing is sent. */
  listen(on: boolean): void;
  /** Sends what stands in the field, as Enter does: with the microphone on, once its last word stands there. */
  send(): void;
  show(look: TalkLook): void;
  /** The conversation is over. The microphone goes off, the words stay in the field. */
  end(): void;
}

/** SDK 1.254: what the field shows of a conversation. */
export interface TalkLook {
  /** In the empty field while the microphone is off; null: its own words. */
  readonly words: string | null;
  /** How far the ring around Send is closed, 0 to 1. */
  readonly ring: number;
}

/** SDK 1.254: what the user does in a conversation. */
export interface TalkListener {
  /** He pressed the microphone while it was off. */
  pressed(): void;
  /** He typed or clicked into his text. The microphone is off. */
  typing(): void;
  /** He sends while the microphone is on: the message goes with the last word. */
  sending(): void;
  /** A message went out, or waits behind the answer that is being written. */
  sent(): void;
  /** He ended it (Esc, the microphone), another chat is on screen, the chat was closed, or the microphone did not open. */
  over(): void;
}

/** SDK 1.234: the answer on screen, its words alone: no thinking, no steps, no cards, nothing the user wrote. */
export interface ScreenAnswer {
  /** Another number is another answer: the next turn, or another chat. */
  readonly no: number;
  /** Markdown, growing while the answer is written. */
  readonly text: string;
  /** `left`: the user went on (Stop, or his next message), so nobody waits for the rest. */
  readonly state: 'writing' | 'done' | 'left';
}

/**
 * SDK 1.234: where a strip stands. `thread` (default): a line of its own above the conversation. `composer`: in the
 * tool row of the composer, beside the microphone, for one icon button.
 */
export type ConversationStripPlace = 'thread' | 'composer';

/**
 * SDK 1.251: a plugin that writes down what is said, behind the microphone of the message field
 * (`conversations.registerDictation`). The host draws the states and writes the words where the caret stood; the plugin
 * never sees the field. It opens the microphone itself, which the window may only between `start` and the end of the run.
 */
export interface DictationSource {
  /** Whether it can be asked now. While it cannot, the microphone starts the system's voice typing, as without a plugin. */
  ready(): boolean;
  /** `ready()` changed. */
  onChange(listener: () => void): Unsubscribe;
  /** A run begins, and is over with `ended`. `finish`: the microphone goes off at once, the last words may still come. */
  start(listener: DictationListener): { finish(): void };
}

/** SDK 1.251: what the plugin tells of one run. Before the first `state` it gets ready and the microphone is off. */
export interface DictationListener {
  /** `listening`: the microphone is on. `unheard`: on, and there was sound but no word. `closing`: off by itself, the last words may still come. */
  state(state: 'listening' | 'unheard' | 'closing'): void;
  /** How loud it is, 0 to 1. */
  level(level: number): void;
  /** Every word of the run so far. */
  words(text: string): void;
  ended(end: DictationEnd): void;
}

/** SDK 1.251: `broken`: it ended by itself, the words told are all there are. `refused`: it never listened; `reason` is a sentence for the user. */
export type DictationEnd = { readonly kind: 'finished' | 'broken' } | { readonly kind: 'refused'; readonly reason: string };

/**
 * SDK 1.174: a line a plugin draws above whichever conversation is on screen (the Assistant's door to the open
 * document's chats), in an element of its own; the host takes it away while the chat list is open. The returned
 * function takes it down.
 */
export type ConversationStrip = (host: HTMLElement, screen: ConversationScreen) => Unsubscribe;

/** SDK 1.174: the composer parts a plugin offers conversations that take guests; null = none for this one. */
export type ComposerPartsProvider = (target: ConversationTarget) => ConversationComposer | null;

/**
 * SDK 1.172 (req-945, B1): the composer's parts a conversation keeps itself, drawn and sent by the base composer,
 * behind the chip and attachment seams (req-938). The base draws
 * the chips from it, hands it what was pasted or dropped, opens its attach rows, and sends
 * `note` and `attachments()` with the words; the conversation clears what rode once its turn took it.
 */
export interface ConversationComposer {
  /** The open note the note chip names, or null (no note chip). */
  note(): string | null;
  dropNote(): void;
  /** Why main left the note out of the last turn (a catalog sentence), or null: the note chip says so. */
  noteRefused?(): string | null;
  /**
   * The open note's selection that rides the next message, or null (no selection chip). `file` (SDK 1.174): the file it
   * lies in and its vault; a turn taken whole (`sendTurn`) names it, and main judges it as that file. SDK 1.184:
   * `unsaved` marks a tab that was never saved — main refuses a target's selection of no known vault without it.
   */
  selection(): (ComposerSelection & { readonly file?: { readonly path: string; readonly vaultId?: string; readonly unsaved?: true } }) | null;
  /** SDK 1.174: the vault of `note()`, for a turn taken whole; absent or null = an unsaved tab or a file of no vault. */
  noteVault?(): string | null;
  dropSelection(): void;
  /** SDK 1.250: chips of the conversation's own before the note's, each with the words of its × and what that does. */
  leads?(): readonly { readonly label: string; readonly dropTitle: string; drop(): void }[];
  /** What the owner attached here (files, unsaved tabs, images), as the chips draw it and the send carries it. */
  attachments(): readonly TurnAttachment[];
  attach(attachment: TurnAttachment): void;
  detach(attachment: TurnAttachment): void;
  /** Files pasted or dropped onto the composer; absent: the composer takes none (the text pastes as text). */
  stage?(files: readonly File[]): void;
  /** The attach menu's own rows, before the plugins' section; each row's `run` gets where the menu stood. */
  attachSections?(): readonly ComposerAttachSection[];
  /** D-151: a message went out here — told as the send begins (the Assistant's placer). */
  sent?(): void;
  /**
   * SDK 1.174: the turn took the message that carried `attachments` — the conversation clears what it does not keep for
   * the next one. The base clears nothing here itself (the Assistant's chat keeps its files and selection).
   */
  taken?(attachments: readonly TurnAttachment[]): void;
  /** SDK 1.174: context providers to gather with each message beside the chips', and what they read of this draft. */
  reference?(): { readonly on: readonly string[]; readonly options?: Readonly<Record<string, unknown>> };
  /** SDK 1.174: rows of the `@` completion beside the registered sources' (a guest's, where its source does not stand). */
  mentions?(query: string): Promise<readonly MentionItem[]>;
  /** SDK 1.174: the owner came to the composer (pointer or focus) — a moment to read again what only Settings changes. */
  visited?(): void;
  /** SDK 1.275: other words stand in the message field. `typed`: he wrote or dictated them just now. */
  draft?(text: string, typed: boolean): void;
  /** Told when its chips changed; the composer draws them again. */
  onChange?(listener: () => void): Unsubscribe;
}

/** SDK 1.172: a group of the attach menu's rows under one quiet head. */
export interface ComposerAttachSection {
  readonly id: string;
  readonly label: string;
  readonly entries: readonly {
    readonly id: string;
    /** A name of the host's icon set. */
    readonly icon: string;
    readonly label: string;
    readonly detail?: string;
    readonly shortcut?: string;
    /**
     * `anchor`: the attach button; `above`: the composer box a list it opens stands over. SDK 1.254: what opens something
     * for the user to choose from answers a promise that ends with his choice.
     */
    run(place: { readonly anchor: HTMLElement; readonly above: HTMLElement }): unknown;
  }[];
}

/** SDK 1.134 (req-784): one command a conversation target offers in the composer's `/`. */
export interface ConversationCommand {
  /** Stable within the target. */
  readonly id: string;
  /** The row's name, already worded by the target (from its catalog). */
  readonly label: string;
  /** The row's quiet detail; absent = none. */
  readonly description?: string;
}

/**
 * What a plugin hands `conversations.registerTargets` (SDK 1.41): the
 * targets it offers right now and a way to hear when that list changes
 * (a persona added, a service going away).
 */
export interface ConversationTargetProvider {
  targets(): readonly ConversationTarget[];
  /** Fires when `targets()` has a different answer. Returns the unsubscribe. */
  onChange(listener: () => void): Unsubscribe;
}

/** One menu row. Either run a registered command or pass a closure. */
export interface MenuContribution {
  /**
   * `file`/`edit`/`selection`/`view` are the titlebar menus;
   * `editor-more` is the per-pane editor meta-bar `⋯` menu, where the
   * rows render in its Document group after "Line numbers", on every
   * document except a help tab (the templates plugin's *Template…*,
   * req-629).
   */
  readonly menu: 'file' | 'edit' | 'selection' | 'view' | 'editor-more';
  readonly label: string;
  readonly hint?: string;
  readonly commandId?: string;
  run?(): void;
}

/** SDK 1.253: a ```mermaid block of a document in the editor, as it is when a button at it is asked or used. */
export interface MermaidBlock {
  /** The text between the fence lines. */
  readonly source: string;
  /** What Mermaid says is wrong with it; null when it is drawn. */
  readonly mistake: string | null;
  /** False in a document that cannot be changed now. */
  readonly isEditable: boolean;
  /** The heading the block stands under. */
  readonly heading: string | null;
  /** Null for a document that is no file of a vault: a tab never saved, a file from elsewhere. */
  readonly note: { readonly path: string; readonly vaultId: string } | null;
  /** A file outside every vault. */
  readonly isOutside: boolean;
  /**
   * Puts `markdown` where the whole block stands, as one step the owner can undo. Also later: false when the block was
   * changed meanwhile or its document is closed, and nothing happened.
   */
  replace(markdown: string): boolean;
}

/** SDK 1.253: a button at a drawn Mermaid block, after *View source* and *Open full view*. */
export interface MermaidAction {
  /** An icon name from the host's vendored set. */
  readonly icon: string;
  readonly title: string;
  /** Why it cannot be used here, as its title; the button is then greyed. Null when it can. Asked often: cheap. */
  refusal(block: MermaidBlock): string | null;
  run(block: MermaidBlock): Promise<void>;
}

/**
 * One icon button in the editor's formatting bar (SDK 1.16), shown after
 * the built-in buttons. Either run a registered command or pass a closure.
 */
export interface ToolbarButtonContrib {
  /** An icon name from the host's vendored set (as for `ui.icon`). */
  readonly icon: string;
  /** Tooltip and accessible name -- the bar is icon-only. */
  readonly title: string;
  readonly commandId?: string;
  run?(): void;
  /**
   * Where the button lives (SDK 1.22). `'insert'` (the default) is a row
   * in the bar's Insert menu, labelled by `title`; `'bar'` is an icon of
   * its own at the bar's leading edge.
   */
  readonly placement?: 'bar' | 'insert';
  /**
   * A popover under the button instead of `run` / `commandId` (SDK 1.22,
   * `placement: 'bar'` only): the host owns the box and its anchoring,
   * the plugin mounts plain DOM into `mount` and returns a teardown.
   * `close()` dismisses the popover (and the context menu the bar may
   * sit in).
   */
  popover?(mount: HTMLElement, close: () => void): () => void;
}

/**
 * One row in the renderer-owned editor context menu. No `menu`
 * field — this is not a titlebar menu; items are appended after the
 * built-in clipboard/template rows.
 */
export interface ContextMenuItem {
  readonly label: string;
  /** Grayed out, unclickable — for "this exists, but not right now". */
  readonly disabled?: boolean;
  /** An icon of the host's set (as for `ui.icon`) before the label (SDK 1.83, req-440). */
  readonly icon?: string;
  /** A registered command whose current shortcut the row shows at its end (SDK 1.83). */
  readonly commandId?: string;
  /**
   * `selection` (SDK 1.83, req-440): an action on the selected text — the group right after
   * Cut / Copy / Paste / Select all, shown only while the right-clicked editor has a selection
   * (*Comment*). `document` (SDK 1.85, req-468): an action on the
   * whole note, not on what was clicked (*Git history…*) — it is a row of the editor's … menu →
   * *Document*, never of the context menu. Absent: an action on the clicked element (an image's
   * *Recognize text*) at the context menu's end.
   */
  readonly group?: 'selection' | 'document';
  run(): void;
}

/**
 * What the editor context menu was opened on (where the click landed).
 * `image` is the `kind: 'image'` tab surface; `editor` is any CodeMirror
 * surface — `docPath` is null unless the surface IS an open pane text
 * document (the entry drawer's and plugin composers' editors pass null, so
 * document-scoped rows stay away from non-document surfaces).
 */
export type EditorContextMenuTarget =
  | {
      readonly surface: 'editor';
      /**
       * The clicked pane's document, else null. It names that tab exactly, its vault included, so it
       * may be more than a vault-relative path: `documents.get(docPath)` answers `path` and `vaultId`.
       */
      readonly docPath: string | null;
      /** The DOM node the click landed on (e.g. an `<img>` inside a widget). */
      readonly target: Element;
      /** 1-based line number at the click, when the position maps. */
      readonly lineNumber: number | null;
      /** That line's text (LF, no break) — raw source even under a widget. */
      readonly lineText: string | null;
    }
  | {
      readonly surface: 'image';
      /** Vault-relative path of the image the tab shows. */
      readonly imagePath: string;
      /** SDK 1.196: the vault the image lies in; absent when the tab names none (the active vault). */
      readonly vaultId?: string;
    };

/** Which editor surfaces an extension applies to. */
export type EditorExtensionSlot = 'document' | 'composer' | 'both';

/** Where the surface is (document editor vs compact composer) and what it is editing. */
export interface EditorSurfaceContext {
  readonly slot: Exclude<EditorExtensionSlot, 'both'>;
  /** Active vault-relative path, or null (composer surfaces may be pathless). */
  readonly path: () => string | null;
  readonly filename: () => string | null;
  /**
   * The shown document's vault id (SDK 1.34) — the active vault's when the
   * document names none; null while no vault is open.
   */
  readonly vaultId: () => string | null;
}

/** What a frontmatter view draws from (`editor.registerFrontmatterView`, SDK 1.34). */
export interface FrontmatterViewInput {
  /** The editor the view sits in: rewrite the frontmatter through its transactions. */
  readonly view: import('@codemirror/view').EditorView;
  /** The raw frontmatter block, both `---` fences included. */
  readonly frontmatter: string;
  /** The document's vault-relative path and vault, as `matches` saw them. */
  readonly path: string | null;
  readonly vaultId: string | null;
  /** Shows the base's editable YAML instead (the escape hatch); its header folds back to this view. */
  expandRaw(): void;
}

/**
 * A plugin's presentation of a document's frontmatter (SDK 1.34): where
 * `matches` holds, the base's folded `▸ Frontmatter` pill gives way to the
 * element `render` returns — a block at the top of the document, drawn
 * again whenever the frontmatter text changes. The element owns its own
 * events (inputs and buttons work inside it). The expanded YAML stays the
 * base's. First match wins; order = registration.
 */
export interface FrontmatterViewContrib {
  matches(context: EditorSurfaceContext): boolean;
  render(input: FrontmatterViewInput): HTMLElement;
}

/**
 * The host's CodeMirror module instances. Type-only imports
 * (`import type { EditorView } from '@codemirror/view'`) are fine and
 * encouraged; VALUE imports are forbidden — see the file header.
 */
export interface CodeMirrorModules {
  readonly state: typeof import('@codemirror/state');
  readonly view: typeof import('@codemirror/view');
  readonly autocomplete: typeof import('@codemirror/autocomplete');
  readonly language: typeof import('@codemirror/language');
  readonly langMarkdown: typeof import('@codemirror/lang-markdown');
}

/** A command: registered with the shell's keybinding service, listed for menus. */
export interface PluginCommand {
  readonly id: string;
  readonly label: string;
  /**
   * The DEFAULT chord, e.g. `Mod+Shift+K` (`Mod` = Ctrl/Cmd). The user may
   * replace or remove it in Settings → Keyboard shortcuts, keyed
   * by `id`. Conflicts between defaults: first registration wins.
   */
  readonly keybinding?: string;
  /**
   * A system-wide command (SDK 1.37): its chord is registered with the
   * OS (`globalShortcut`) instead of the in-window keymap, so it fires
   * while any app is focused — Drey comes to the front and the command
   * runs. Rebindable in Settings → Keyboard shortcuts like any command.
   */
  readonly global?: boolean;
  /**
   * SDK 1.177: run by id only (`commands.run`) — never listed in the palette, the shortcuts page or the help, and
   * never bound to a chord (its `keybinding` is ignored). The Terminal's `terminal.takeRun` is one.
   */
  readonly hidden?: boolean;
  /**
   * `payload` carries optional context from the invoker (SDK 1.9 — e.g.
   * base tag pills run the Search panel's `search.open` with `{ tag }`);
   * keyboard invocations pass none.
   */
  run(payload?: unknown): void;
}

/**
 * Where a drawn picker opens (SDK 1.85, req-471), in viewport pixels: its
 * top-left sits just below `top`. `above` is the top edge of the control
 * that opened it; when there is no room below, the picker flips above it.
 */
export interface PickerAnchor {
  readonly left: number;
  readonly top: number;
  readonly above?: number;
}

/** Options of `ui.pickDate` (SDK 1.85). */
export interface DatePickerOptions {
  readonly anchor: PickerAnchor;
  /** The current date, `YYYY-MM-DD`; null opens on today with nothing chosen. */
  readonly value: string | null;
  /** A day was chosen (`YYYY-MM-DD`), or *Clear* was pressed (null). */
  onCommit(value: string | null): void;
  /** Closed without a choice (Escape or a press outside). */
  onCancel?(): void;
}

/** Options of `ui.pickColor` (SDK 1.85). */
export interface ColorPickerOptions {
  readonly anchor: PickerAnchor;
  /** The current colour, `#rrggbb`. */
  readonly value: string;
  /** Every change while the picker is open, for a live preview. */
  onInput?(hex: string): void;
  /** The picker closed on Enter or a press outside: the colour it shows. */
  onCommit(hex: string): void;
  /** Escape: the colour goes back to `value` (`onInput` hears it first). */
  onCancel?(): void;
}

/** Options for `ui.createTagField` (SDK 1.9). */
export interface TagFieldOptions {
  /** Initial (already normalized) chip values. */
  readonly values?: readonly string[];
  /** Fires with the normalized (lower-cased, de-duplicated) values on every change. */
  readonly onChange: (values: string[]) => void;
  /** Input placeholder; default `+ tag`. */
  readonly placeholder?: string;
  /** Accessible label for the input; default `Tags`. */
  readonly ariaLabel?: string;
  /** Vocabulary completion dropdown; default true. `false` = plain chip field. */
  readonly completions?: boolean;
  /**
   * Free-text mode (SDK 1.10): the input holds a free-text query and a
   * typed `#name` word lifts out into a chip, so one field carries both a
   * tag filter and a text filter. `onInput` gets the remaining text,
   * `onSubmit` fires on Enter.
   */
  readonly freeText?: {
    readonly value?: string;
    onInput(text: string): void;
    onSubmit?(): void;
  };
}

/** Handle to a mounted tag field (see `ui.createTagField`). */
export interface TagFieldHandle {
  /** The field root — append it into your panel DOM. */
  readonly element: HTMLElement;
  /** Focuses the field's input (also opens the completion dropdown when applicable). */
  focus(): void;
  /** Replaces the chips without firing `onChange`. */
  setValues(values: readonly string[]): void;
  /** Free-text mode: replaces the input text without firing `onInput`. */
  setText(text: string): void;
  /** Detaches the field and releases listeners; call when the panel unmounts. */
  dispose(): void;
}

/** One run of highlighted code (`ui.highlightCode`, SDK 1.31). */
export interface HighlightedSpan {
  readonly text: string;
  /** The host highlight style's class for this run; `''` = unstyled text. */
  readonly className: string;
}

/** One operating-system notification (`ui.notify`, SDK 1.34). */
export interface NotifyRequest {
  readonly title: string;
  readonly body?: string;
  /** Replaces an earlier notification with the same tag instead of stacking. */
  readonly tag?: string;
  /** SDK 1.229: the system plays no sound for it. */
  readonly silent?: boolean;
  /** Runs after the window came to the front on a click. */
  readonly onClick?: () => void;
}

/** The button of a state or a toast (SDK 1.80, req-413). */
export interface StateActionSpec {
  readonly label: string;
  /** An icon name from the host's vendored set (as for `ui.icon`), shown before the label. */
  readonly icon?: string;
  readonly run: () => void;
}

/** One empty, loading or failed state (`ui.state`, SDK 1.80). */
export interface StateSpec {
  readonly kind: 'empty' | 'loading' | 'failed';
  /** The line, already translated. Loading shows none on screen; the text is the placeholders' accessible name. Loading is drawn only after 400 ms, so a load that resolves sooner never flashes it (req-451). */
  readonly text?: string;
  /** Empty: where there is an action; failed: *Retry*. Loading has none. */
  readonly action?: StateActionSpec;
}

/** One toast (`ui.toast`, SDK 1.80): a finished step that leaves nothing to decide. */
export interface ToastRequest {
  readonly text: string;
  /** One button — *Undo* where the step can be undone. It runs once and closes the toast. */
  readonly action?: { readonly label: string; readonly run: () => void };
  /**
   * SDK 1.147 (D-211): `error` — a step that was refused or failed: the host draws an alert in the
   * error ink instead of the success check, announces it as an alert and keeps it up longer.
   * Absent = `done`, the finished step.
   */
  readonly kind?: 'done' | 'error';
  /** SDK 1.251: a quiet icon instead of the check, for something that ended by itself and is no success. */
  readonly icon?: string;
}

/**
 * One entry in the status bar (`ui.createStatusItem`, SDK 1.38). Content-
 * agnostic: a short text, an optional icon and tooltip, an optional click
 * action and a priority -- the host attaches no meaning to any of them.
 */
export interface StatusItemSpec {
  /** The visible text. An item with neither text nor icon is not shown. */
  readonly text: string;
  /** An icon name from the host's vendored set (as for `ui.icon`). */
  readonly icon?: string;
  readonly tooltip?: string;
  /** A registered command id run on click; without one the item is plain text. */
  readonly commandId?: string;
  /** Ordering among all plugin items, left to right; higher is further left. Default 0. */
  readonly priority?: number;
  /**
   * A small coloured dot before the text (SDK 1.46): `attention` is the
   * warm orange (something needs the user), `positive` green (a thing is
   * on). Absent = no dot. The host attaches no meaning to either.
   */
  readonly dot?: 'attention' | 'positive';
  /**
   * A usage ring before the text (SDK 1.119, req-719): `percent` is the used share 0–100 (null = an empty,
   * dashed ring — nothing is measured), `tone` colours it and the text (`quiet`, `warn`, `bad`). The host draws
   * it from `shared/usage-ring.ts`, hides the text below 600 px and leaves the ring alone; the item's `tooltip`
   * is then its accessible name. Absent = no ring.
   */
  readonly ring?: { readonly percent: number | null; readonly tone: 'quiet' | 'warn' | 'bad' };
  /**
   * Pips before the text (SDK 1.148, req-862): `total` small squares in a row, the first `used` filled — "2 of 3"
   * sessions at work. Capped at 12 pips; the host attaches no meaning. Absent = no pips.
   */
  readonly pips?: { readonly used: number; readonly total: number };
  /**
   * The item opens a popup (SDK 1.49): `false` closed, `true` open, drawn
   * highlighted the full height of the bar. Absent = the item opens nothing.
   */
  readonly expanded?: boolean;
}

/**
 * What a rail item opens (SDK 1.88): one of the plugin's tabs (a
 * registered doc kind and the tab's key — opened or focused; the item is active
 * while that tab is the focused tab), a view preset (switched to; active while
 * it is the active view), or a command (run; never drawn active). An item that
 * opens a view is the rail's switcher, drawn in the group above its foot
 * (req-741); the others are actions at the top.
 */
export type RailItemTarget =
  | { readonly kind: 'tab'; readonly docKind: string; readonly path: string }
  | { readonly kind: 'view'; readonly viewId: string }
  | { readonly kind: 'command'; readonly commandId: string };

/** An item on the left rail (SDK 1.88): what a plugin hangs in. */
export interface RailItemSpec {
  /** Unique within the plugin; what the owner's order and hidden set remember. */
  readonly id: string;
  /**
   * An icon name from the host's vendored set (as for `ui.icon`). A switcher
   * (an item that opens a view) is drawn on `kanban` when this names none the
   * host's set has (req-741); any other item on the host's neutral fallback.
   */
  readonly icon: string;
  /** Tooltip and accessible name, from the plugin's catalog. */
  readonly label: string;
  /** Lower first; ties by registration order. The owner's own order wins. */
  readonly order?: number;
  readonly opens: RailItemTarget;
  /** A command whose chord the tooltip shows (for a tab or view item that has one). */
  readonly shortcutCommandId?: string;
}

/** What `ui.registerRailItem` returns. */
export interface RailItemHandle {
  /** The orange attention dot (Needs you). */
  setBadge(on: boolean): void;
  /** Removes the item; the host removes it with the plugin too. */
  dispose(): void;
}

/**
 * One region of a plugin view on the frame (SDK 1.124, req-745): a side dock's
 * width or the bottom dock's height in px, and the panels of its strip in
 * order -- registered widget ids (`ui.registerWidget`) or a core panel's. The
 * strip lists exactly these panels; no other panel joins it.
 */
export interface ViewRegion {
  readonly size: number;
  readonly panels: readonly string[];
}

/**
 * A tab a plugin view's document area shows first (SDK 1.124): a vault file,
 * opened the way a click in Files opens it; a plugin document, by its kind and
 * the key the kind's `restore` takes (as `ViewPresetLayout.openTabs`); or a diff --
 * reserved: no diff document exists yet, so the form opens nothing.
 */
export type ViewTab =
  | { readonly file: string }
  | { readonly kind: string; readonly path: string }
  | { readonly diff: { readonly repo: string; readonly ref: string } };

/** One column of a plugin view's document area (SDK 1.124): at least one tab, and its share of the area in twelfths (equal when absent). */
export interface ViewColumn {
  readonly tabs: readonly ViewTab[];
  readonly width?: number;
}

/**
 * The layout of a plugin view on the frame (SDK 1.124): the description the
 * host's layout resolver takes. The host draws the docks, the strips and the
 * document area; the plugin only names them. A region left out has no dock in
 * this view, and its toggle in the title bar is disabled. A description the
 * host does not understand -- an unknown key, a size under the region's least
 * (180 px for a side dock, 100 for the bottom), a panel that is not
 * registered -- is refused whole: the view is laid out as the frame is, and
 * the refusal costs a log line.
 */
export interface ViewFrameLayout {
  readonly left?: ViewRegion;
  readonly right?: ViewRegion;
  readonly bottom?: ViewRegion;
  /** The panels shown open; the others of the strips show only their icon. Absent: every named panel is open. */
  readonly open?: readonly string[];
  /** Open panels that show only their header at first. */
  readonly collapsed?: readonly string[];
  /** The regions folded away at first. */
  readonly folded?: readonly ('left' | 'right' | 'bottom')[];
  /** The columns the document area shows first. A tab that cannot be opened is skipped with a log line, and its column is not made. */
  readonly documents?: readonly ViewColumn[];
}

/** The size of the space a whole-space view draws in, in px, as the host measures it (SDK 1.124). */
export interface ViewSpaceSize {
  readonly width: number;
  readonly height: number;
}

/** What a whole-space view's `mount` may hand back (SDK 1.124): told every new size while it shows, disposed with the view. */
export interface ViewSpaceMount {
  resize?(size: ViewSpaceSize): void;
  dispose(): void;
}

/** What every plugin view declares (SDK 1.124). */
interface ViewSpecBase {
  /** Stable, unique across every view; namespace it (`mycorp.review`). A taken id is refused with a log line. */
  readonly id: string;
  /** The view's tab in the title bar and its switcher's tooltip, from the plugin's catalog. */
  readonly label: string;
  /** An icon name from the host's set (as for `ui.icon`), on the tab and the switcher; `kanban` when the set has none by that name. */
  readonly icon?: string;
  /** Lower first, among the plugin views and on the rail; ties by registration order. */
  readonly order?: number;
}

/** A plugin view on the frame (SDK 1.124): its regions and its document area, drawn by the host. */
export interface FrameViewSpec extends ViewSpecBase {
  readonly layout: ViewFrameLayout;
}

/**
 * A plugin view in the whole space (SDK 1.124): everything between the rail
 * and the window's right edge, under the title bar, above the status bar. The
 * plugin draws it in plain DOM; `mount` is called the first time the view
 * shows, with the size the host measures, and the element stays mounted --
 * hidden while another view shows -- until the view is disposed. The three dock
 * toggles are disabled while it is open.
 */
export interface WholeSpaceViewSpec extends ViewSpecBase {
  mount(el: HTMLElement, size: ViewSpaceSize): ViewSpaceMount | (() => void) | void;
}

/**
 * A view whose layout the owner may rearrange: `preset` says only where panels stand at first, every other panel stays
 * available, and an unknown one is skipped. It has a tab in the title bar, before the views of the other two forms, and
 * no switcher in the rail.
 */
export interface PresetViewSpec {
  /** Stable, unique across every view; namespace it (`mycorp.review`). A taken id is refused with a log line. */
  readonly id: string;
  readonly label: string;
  readonly preset: ViewPresetLayout;
}

/** What `ui.registerView` takes: a view on the frame, one in the whole space, or one the owner may rearrange. */
export type ViewSpec = FrameViewSpec | WholeSpaceViewSpec | PresetViewSpec;

/** What `ui.registerView` returns (SDK 1.124). */
export interface ViewHandle {
  /** The orange attention dot (Needs you) on the view's tab, and on its switcher when it has one. */
  setBadge(on: boolean): void;
  /** Removes the view, its tab and its switcher; the owner lands in Notes if it was open. The host disposes it with the plugin too. */
  dispose(): void;
}

/** A live status-bar item: change it with `update`, remove it with `dispose` (SDK 1.38). */
export interface StatusItemHandle {
  /** Replaces the given fields; the rest stay as they are. */
  update(patch: Partial<StatusItemSpec>): void;
  /** The item on screen, to anchor a popup to (SDK 1.49); null while it is hidden. */
  element(): HTMLElement | null;
  dispose(): void;
}

/** Options for `ui.createMarkdownView` (SDK 1.30). */
export interface MarkdownViewOptions {
  /** Initial text. */
  readonly content?: string;
  /**
   * The editor's view mode: `live` (Live Preview, editable — the default),
   * `view` (fully rendered and read-only, like the editor's reading mode)
   * or `source` (raw Markdown). `view` forces read-only.
   */
  readonly mode?: 'live' | 'view' | 'source';
  /**
   * Blocks user input (the text stays selectable and copyable);
   * programmatic `setContent` keeps working. Default false.
   */
  readonly readOnly?: boolean;
  /**
   * The compact prompt-box look (what the assistant composer is): a few
   * lines high, Enter submits. Default false — the full document look.
   */
  readonly compact?: boolean;
  /** Compact only: whether Enter submits (default true) or inserts a newline. */
  readonly submitOnEnter?: boolean;
  /** Text shown while the view is empty. */
  readonly placeholder?: string;
  /** Fires with the whole text after every user edit. */
  readonly onChange?: (text: string) => void;
  /** Compact only: Enter was pressed; gets the current text. */
  readonly onSubmit?: (text: string) => void;
  /**
   * SDK 1.84 (req-444): also build the editor's own formatting toolbar for this view — the very
   * component a note tab draws — and hand it over as `MarkdownViewHandle.toolbar`. Default false.
   */
  readonly toolbar?: boolean;
  /**
   * SDK 1.236 (ADR-0163): the view draws this part of a document that takes comments: the passages are marked, and
   * *Comment* on a selection is in the context menu and on Ctrl+Alt+M. A quote is the raw Markdown. Not with `compact`.
   */
  readonly comments?: CommentsHere;
}

/** One formatting-strip action of the host's editor (SDK 1.57): what `MarkdownViewHandle.format` applies to the selection. */
export type MarkdownFormatAction = 'bold' | 'italic' | 'heading' | 'bullet' | 'task' | 'code';

/** Handle to a mounted Markdown view (see `ui.createMarkdownView`). */
export interface MarkdownViewHandle {
  /** The view root — append it into your pane DOM and give it a height (flex or fixed). */
  readonly element: HTMLElement;
  /**
   * The editor's formatting toolbar wired to this view (SDK 1.84), when `toolbar: true` was asked for;
   * the plugin places it where its own chrome has room, outside `element`. Null otherwise.
   */
  readonly toolbar: HTMLElement | null;
  /**
   * Replaces the whole text, editing only what differs — the user's
   * selection and caret survive a refresh that re-delivers mostly the same
   * text. While the user is scrolled to the bottom the view follows the
   * growing tail; scrolled up, it stays where it is.
   */
  setContent(text: string): void;
  getContent(): string;
  setReadOnly(readOnly: boolean): void;
  /** Switches Live Preview (`live`) and raw Markdown (`source`) of the mounted view (SDK 1.57); `view` is read-only reading. */
  setMode(mode: NonNullable<MarkdownViewOptions['mode']>): void;
  /** Applies one formatting-strip action to the selection (SDK 1.57), the same reducer the editor's own strip uses; a toggle where it makes sense. */
  format(action: MarkdownFormatAction): void;
  focus(): void;
  /** Detaches the view and releases it; call when the pane unmounts. */
  dispose(): void;
}

/** One plain-text run of a parsed inline string (`links.parseInline`, SDK 1.11). */
export interface InlineTextSegment {
  readonly kind: 'text';
  readonly text: string;
}

/** One `[[target#anchor|alias]]` occurrence (`links.parseInline`, SDK 1.11). */
export interface InlineLinkSegment {
  readonly kind: 'wikilink';
  /** Link target (path or note name), trimmed; `''` for a same-file `[[#anchor]]`. */
  readonly target: string;
  /** `#heading` anchor without the `#`, or `null`. */
  readonly anchor: string | null;
  /** Display alias after `|`, or `null`. */
  readonly alias: string | null;
}

export type InlineSegment = InlineTextSegment | InlineLinkSegment;

/**
 * What a decoration says about a file (SDK 1.17). The base maps each tone
 * onto a colour; a folder shows the strongest tone among its descendants.
 */
export type FileDecorationTone = 'modified' | 'added' | 'untracked' | 'conflict' | 'deleted';

/**
 * One Files-panel row decoration (SDK 1.17): a short badge and a tone for
 * the file at `path`. A path that no longer exists (`deleted`) draws no
 * row of its own but still marks its ancestor folders.
 */
export interface FileDecoration {
  /** Vault-relative path, forward slashes. */
  readonly path: string;
  /** One or two characters shown at the row's right edge (`M`, `U`, …). */
  readonly badge: string;
  readonly tone: FileDecorationTone;
  /** Appended to the row's tooltip, e.g. "Modified". */
  readonly tooltip?: string;
}

/** How loudly a section chip speaks (SDK 1.69): the host draws the colour, a plugin only names the weight. */
export type SectionStateTone = 'ok' | 'changed' | 'new' | 'quiet' | 'busy' | 'attention' | 'question';

/**
 * One state chip on a section of a note, drawn by the Outline (SDK 1.69,
 * `ui.setSectionStates`). The base knows only "this section has a chip with
 * this label and this tone" -- what the state means is the plugin's.
 */
export interface SectionState {
  /** The section's heading text, as the Outline shows it. */
  readonly title: string;
  /**
   * Which section of that text: 0 for the first, 1 for the second -- the way
   * the Outline keys a node, so a repeated heading stays unambiguous.
   */
  readonly occurrence: number;
  /** A stable machine name (`applied`, `changed`, ...): the chip's `data-state` and a test hook. */
  readonly id: string;
  /** A message-catalog key (ADR-0091) of the chip's label; the Outline translates it. */
  readonly labelKey: string;
  /** SDK 1.73 (req-380): the catalog message's parameters (the part chip's `P{n}`). */
  readonly params?: Readonly<Record<string, string | number>>;
  readonly tone: SectionStateTone;
}

/** One thing a menu of the document's head can start (SDK 1.245). */
export interface MetaBarMenuEntry {
  readonly id: string;
  /** Drawn as it stands and in full, over several lines where it is long. */
  readonly text: string;
  /** After the text, dimmer. */
  readonly count?: number;
  /** Why it cannot run now, as its tooltip; the row stays, greyed. */
  readonly disabled?: string;
  run(): void;
}

/**
 * A menu in the head of a document (SDK 1.245, `editor.setMetaBarMenu`): a button with a text, left of the changes and the
 * actions. `labelKey`, `titleKey` (its tooltip) and `params` are catalog messages; a line stands between two groups.
 */
export interface MetaBarMenu {
  readonly labelKey: string;
  readonly titleKey: string;
  readonly params?: MetaBarItem['params'];
  /** An icon of the host's set, on the button and before every entry. */
  readonly icon?: string;
  readonly groups: readonly (readonly MetaBarMenuEntry[])[];
}

/**
 * One line in the editor's meta bar for a document, with at most one button
 * (SDK 1.69, `editor.setMetaBarItem`). The host draws it with the bar's own
 * classes; `labelKey` and `params` are a catalog message (ADR-0091). An empty `labelKey`
 * draws no text, only the button; the button's message gets the same `params`.
 * Since SDK 1.114 (req-679) the text stays after the path and the button moves to the bar's right end.
 */
export interface MetaBarItem {
  readonly labelKey: string;
  readonly params?: Readonly<Record<string, string | number | boolean | Date | null | undefined>>;
  /**
   * SDK 1.116 (req-684): how the line reads. `busy`: something of this document is under way, the host draws a
   * pulsing dot before the text. `problem`: the line says what went wrong, in the danger ink. Absent = the quiet ink.
   */
  readonly tone?: 'busy' | 'problem';
  /**
   * SDK 1.116 (req-684): a link after the text (*Analysing · T-0012*): `text` is drawn as it stands (an id, a
   * name — not a catalog message), a click runs `run`. The host sets the separator.
   */
  readonly link?: { readonly text: string; run(): void };
  /** SDK 1.116 (req-684): a catalog message after the link (*· 7 tickets*), with the item's `params`. */
  readonly tailKey?: string;
  readonly button?: {
    readonly labelKey: string;
    /**
     * SDK 1.116 (req-684): the action exists, not right now. The host draws the button disabled and without the
     * accent, with this catalog message (the item's `params`) as its tooltip; the hand-over seam does not
     * offer it.
     */
    readonly disabledKey?: string;
    /** SDK 1.106 (req-654): drawn as the bar's one primary action (*Release for implementation*). */
    readonly primary?: boolean;
    /**
     * SDK 1.114 (req-679): an icon of the host's set (as for `ui.icon`). The host draws the button icon-only at the
     * bar's right end, before the view switch and ⋯, with `labelKey` as its tooltip and accessible name; the
     * primary one carries the accent. Without an icon of the set it stays a text button there.
     */
    readonly icon?: string;
    run(): void;
  };
  /**
   * SDK 1.139 (req-813): more buttons of the same line, drawn after `button` the way it is (the label is a
   * catalog message with the item's `params`; none is primary). *Chat · n* on a document's bar.
   */
  readonly extraButtons?: readonly {
    readonly labelKey: string;
    readonly icon?: string;
    run(): void;
  }[];
}

/**
 * A document's one primary meta-bar action (SDK 1.112, req-677): the button's catalog message (with the
 * item's `params`) and its own callback. The hand-over seam offers it elsewhere, and a click runs exactly
 * what the bar's button runs.
 */
export interface MetaBarAction {
  readonly labelKey: string;
  readonly params?: Readonly<Record<string, string | number | boolean | Date | null | undefined>>;
  run(): void;
}

/**
 * What hands a document over for implementation (SDK 1.113, req-677, `editor.handOverAction`): an action —
 * the bar's primary one (`source: 'bar'`) or the one a plugin offers for a note its bar shows nothing for
 * (`source: 'plugin'`, the first Decompose) — or that plugin's refusal sentence (`refused`).
 */
export type HandOverAnswer =
  | { readonly kind: 'action'; readonly source: 'bar' | 'plugin'; readonly labelKey: string; readonly params?: MetaBarAction['params']; run(): void | Promise<HandOverOutcome | null> }
  | { readonly kind: 'refused'; readonly sentence: string };

/**
 * SDK 1.116 (req-684): what a hand-over came to, for a caller that says it in its own words (the Assistant's
 * `build` tool): the work's reference (a ticket id, which the provider opens) and whether it
 * started, or the sentence that says why nothing did. A `run` that answers nothing said it itself.
 */
export type HandOverOutcome =
  | { readonly ok: true; readonly ref: string; readonly started: boolean }
  | { readonly ok: false; readonly sentence: string };

/** A plugin's hand-over for one document (SDK 1.113): its action, its refusal, or null when it has nothing to say. */
export type HandOverProvider = (doc: { readonly vaultId: string; readonly path: string }) => Promise<
  | { readonly kind: 'action'; readonly labelKey: string; readonly params?: MetaBarAction['params']; run(): void | Promise<HandOverOutcome | null> }
  | { readonly kind: 'refused'; readonly sentence: string }
  | null
>;

/** SDK 1.116 (req-684): what a hand-over provider offers beside a document's action. */
export interface HandOverExtras {
  /** Opens what an outcome's `ref` names (the ticket). */
  open?(ref: string): void;
  /** Hands over a plain order in the owner's words, with no document. */
  order?(text: string): Promise<HandOverOutcome>;
  /** SDK 1.202: whether there is somebody to do an order's work now (the crew is set up); absent = always. */
  takesOrders?(): boolean;
  /**
   * SDK 1.215: what a chat answers, word for word, when it is asked for work that only this plugin's own places do
   * (change a ticket, start a run): one sentence that says where, or what is missing. Read when a message is sent.
   */
  workAnswer?(): string;
  /**
   * SDK 1.117 (req-686): the card a chat draws for what an outcome's `ref` started — the tickets plugin's proposal
   * card, which keeps itself current. `note` is the concept the build took (absent for a plain order).
   */
  card?(ref: string, note?: string): HandOverCard;
}

/** SDK 1.117 (req-686): a provider's card for a hand-over's `ref`, mounted by the caller; `dispose` when it goes. */
export interface HandOverCard {
  readonly element: HTMLElement;
  dispose(): void;
}

/** A read-only before/after comparison for `ui.showDiff` (SDK 1.17). */
export interface DiffRequest {
  /** Dialog header, e.g. "Changes". */
  readonly title: string;
  /** Shown under the title (the file's path). */
  readonly path: string;
  readonly before: string;
  readonly after: string;
  readonly beforeLabel?: string;
  readonly afterLabel?: string;
}

export type { LlmModelListing, PluginModelRow } from '../llm';
import type { LlmModelListing } from '../llm';

/**
 * The object handed to a plugin's renderer entry. Every registration
 * returns an `Unsubscribe`; when the plugin ends, the host runs them all and
 * then the module's own `deactivate`.
 */
export interface DreyPluginApi {
  readonly pluginId: string;
  readonly manifest: PluginManifest;
  /** Drey itself; the main half has the same `ctx.app.appVersion`. */
  readonly app: { readonly appVersion: string };

  /**
   * The host's message catalog and ICU runtime (SDK 1.46, ADR-0091):
   * `t(key, params)` for every user-visible string of a new surface, plus
   * the `Intl` helpers for numbers, currency, durations, dates and times.
   * Plugins never import `shared/i18n` at runtime — the host owns the one
   * instance, like the CodeMirror modules (ADR-0044 rule 1).
   */
  readonly i18n: PluginI18nApi;

  /** The active/open documents: read, observe, navigate, insert, rewrite, save. */
  readonly documents: {
    active(): ActiveDocument | null;
    /**
     * The focus document (SDK 1.126, req-749; SDK 1.129, req-763): the middle document of the band, which
     * differs from `active()` while the user writes in a side column. What a conversation's context follows;
     * everything that acts where the user types keeps reading `active()`.
     */
    focus(): FocusDocument | null;
    get(path: string, opts?: OpenTabOptions): OpenDocumentInfo | null;
    list(): readonly OpenDocumentInfo[];
    /**
     * Open a vault file as a tab; `line` places the caret (1-based);
     * `opts.vaultId` names the vault (ADR-0051), defaulting to the active
     * vault. `opts.split` (SDK 1.35) opens the tab beside the focused
     * document instead of in its place ({@link DocSplit}).
     * `opts.viewMode` (SDK 1.71) opens a tab that is not open yet read-only
     * (`'view'`, the rendered reading view) instead of the user's default
     * mode; the mode stays that tab's own and an open tab keeps its mode.
     * SDK 1.158 (req-890): with `split`, an already-open tab on the band moves to stand right after
     * the caret's document (the anchor) when two columns or more are in view; below that it reveals.
     */
    open(
      path: string,
      line?: number,
      opts?: VaultOpOptions & BesideOptions & {
        readonly split?: DocSplit;
        readonly viewMode?: 'view';
      },
    ): Promise<void>;
    /**
     * SDK 1.121 (req-725): open a file OUTSIDE every vault as an editor tab, by its
     * absolute path. Main serves it only when a document route of the plugin claims it
     * (`ownsFile`); the tab saves through that route. `opts.viewMode` as for `open`.
     * SDK 1.158 (req-890): `opts.split` and `opts.beside` as for `open`.
     */
    openFile(
      absolutePath: string,
      opts?: BesideOptions & { readonly viewMode?: 'view'; readonly split?: DocSplit },
    ): Promise<void>;
    /** Open an unsaved, dirty-from-the-start scratch tab (Save-as on first save). */
    openScratch(path: string, content: string): void;
    /**
     * Register a tab of a contributed doc kind (`kind` as given to
     * `ui.registerDocKind`). `key` must not collide with a vault path — a
     * scheme key like `browser://1` is safe. Focuses the tab if the key is
     * already open. Throws when the kind is not registered.
     * `opts.split` (SDK 1.35) opens the tab beside the focused document
     * instead of in its place ({@link DocSplit}).
     * `opts.stayInView` (SDK 1.39) keeps the current view when the kind
     * names a `homeView`.
     */
    addDoc(
      kind: string,
      key: string,
      name: string,
      opts?: BesideOptions & {
        readonly split?: DocSplit;
        readonly stayInView?: boolean;
        /** SDK 1.246: the tab opens, and what he works in stays in front with the caret. */
        readonly behind?: boolean;
        /** SDK 1.106 (req-654): the vault file the tab shows (a diagram) — the Comments panel shows its change records. */
        readonly file?: { readonly vaultId: string; readonly path: string };
      },
    ): void;
    /**
     * Open vault files with one of these name suffixes through this plugin
     * instead of the base routing (SDK 1.16) — see `FileOpenerContrib`.
     */
    registerFileOpener(opener: FileOpenerContrib): Unsubscribe;
    /**
     * Rename a contributed doc's tab label (e.g. the browser tab following
     * the page title). No-op for text docs.
     */
    rename(path: string, name: string): void;
    /**
     * Closes an open tab by path identity (SDK 1.69), as the tab's own close
     * button would: a dirty text tab raises its save prompt. Resolves to
     * whether the tab is gone (false: not open, or the owner kept it).
     */
    close(path: string, opts?: OpenTabOptions): Promise<boolean>;
    /** Insert at the caret of the FOCUSED pane. False when nothing is focused/editable. */
    insertAtCursor(text: string): boolean;
    /** Patch an open tab's buffer (unsaved edit, exactly as if typed). False when not open. */
    setBuffer(path: string, content: string, opts?: OpenTabOptions): boolean;
    save(path?: string, options?: OpenTabOptions & { runOnSaveActions?: boolean }): Promise<void>;
    /**
     * Confirm-then-apply a rewrite of an open tab (shared confirmation dialog). SDK 1.202 answers what became of it
     * (before: true/false): `not-written` keeps the caller's text in its hands.
     */
    requestRewrite(request: RewriteRequest): Promise<RewriteOutcome>;
    onChange(listener: (event: DocumentChangeEvent) => void): Unsubscribe;
  };

  readonly vault: {
    /**
     * Every registered vault with its live status (ADR-0051); in a workspace, the active workspace's folders.
     * Each carries its `chatsDir` (SDK 1.99, req-599), what `isChatNotePath` takes.
     */
    listVaults(): Promise<readonly VaultStatus[]>;
    /**
     * The active workspace (SDK 1.90, ADR-0116): its id, name and colour; null
     * before the vaults are converted. A switch reloads the window, so the
     * value holds for a plugin's whole life.
     */
    activeWorkspace(): Promise<{ readonly id: string; readonly name: string; readonly color: string } | null>;
    readFile(path: string, opts?: VaultOpOptions): Promise<{ content: string; modifiedMs: number }>;
    /**
     * `opts.announce` (SDK 1.16) also runs the change round for the path:
     * the file tree shows a new file and pictures of the file reload.
     * With `opts.baseModifiedMs` (SDK 1.253), the `modifiedMs` of a read, it
     * rejects, nothing written, when the file changed since.
     */
    writeFile(
      path: string,
      content: string,
      opts?: VaultOpOptions & { readonly announce?: boolean; readonly baseModifiedMs?: number },
    ): Promise<number>;
    /** The raw bytes of a vault file (SDK 1.16). */
    readBinary(path: string, opts?: VaultOpOptions): Promise<Uint8Array>;
    /**
     * Overwrite (or create) a binary file at an exact vault-relative path
     * (SDK 1.16) -- for a file the plugin owns and saves in place;
     * `saveAsset` is for staging new attachments. `announce` as in
     * `writeFile`. With `replaces` (SDK 1.253) it rejects, nothing written,
     * when the file does not hold those bytes any more.
     */
    writeBinary(
      path: string,
      bytes: Uint8Array,
      opts?: VaultOpOptions & { readonly announce?: boolean; readonly replaces?: Uint8Array },
    ): Promise<number>;
    /**
     * Stage binary bytes as a vault asset: saved under
     * `attachments/` beside `noteRelPath`, hash-named, collisions
     * suffixed. Returns the vault-relative path to reference. Structured
     * clone carries the bytes over the IPC bridge. With `name` (SDK 1.253) the
     * file is called so instead, without the characters a file name cannot have.
     */
    saveAsset(bytes: Uint8Array, ext: string, noteRelPath: string, opts?: VaultOpOptions & { readonly name?: string }): Promise<string>;
    listFiles(opts?: VaultOpOptions): Promise<readonly VaultFileEntry[]>;
    /** Vault content changed (refresh/external write/MCP write) — re-read anything cached. */
    onChanged(listener: () => void): Unsubscribe;
  };

  /**
   * The Files panel (SDK 1.32).
   */
  readonly files: {
    /**
     * Rows appended to the Files-panel context menus, re-evaluated per
     * open — a sync callback over the plugin's cached state, so the rows
     * can be target-scoped (specific vaults or folders).
     */
    registerContextMenuItems(
      items: (target: FilesContextMenuTarget) => readonly FilesContextMenuItem[],
    ): Unsubscribe;
    /**
     * SDK 1.224: one item beside the name of the folder `vaultId` on its row, like the branch of a repository; null
     * takes it away. A folder without a row (a project's main folder) and a reference folder show none, so offer what
     * a click on it does in the context menu too.
     */
    setRootItem(vaultId: string, item: FilesRootItem | null): void;
    /** SDK 1.224: says what branches are about, like the title of the ticket a branch was made for. */
    registerBranchTitles(titles: BranchTitleSource): Unsubscribe;
    /** SDK 1.224: what every plugin says about the branches of `repo`, by the name of the local branch. */
    branchTitles(repo: RepositoryRef): ReadonlyMap<string, string>;
  };

  /**
   * What the owner says about an element he pointed at in the web browser (SDK 1.228, ADR-0158): who takes such notes,
   * and the way there.
   */
  readonly elementNotes: ElementNotesApi;
  /**
   * The owner's skills and prompt files as he sees them (SDK 1.250, ADR-0181), for a menu to pick from. Read only:
   * putting one into use is his press in the window.
   */
  readonly skills: { list(): Promise<readonly SkillView[]> };

  /**
   * Who the Assistant can talk to (SDK 1.41). A plugin offers targets, the
   * Assistant lists them next to its own model. SDK 1.192: no view default
   * target and no focus resolver any more.
   */
  readonly conversations: {
    registerTargets(provider: ConversationTargetProvider): Unsubscribe;
    /**
     * Opens the conversation `targetId` in the chat panel and brings the panel
     * to the front (SDK 1.67) -- the answer to an owner's click on something
     * like *Shape with Paul*; the target is never chosen silently. An id not
     * registered yet is waited for briefly, then ignored.
     * SDK 1.174: `chat` names one of the target's chats to open; null = a new one.
     */
    select(targetId: string, topic?: string, chat?: string | null): void;
    /**
     * SDK 1.280 (ADR-0219): whether Pia is switched on. Off, there is no panel `assistant`, and nobody answers in it: a plugin
     * hides what leads there, or greys it with the reason.
     */
    piaOn(): boolean;
    /** SDK 1.280: Pia was switched on or off. Unregistered with the plugin. */
    onPiaChange(listener: () => void): Unsubscribe;
    /**
     * SDK 1.174 (req-945 B2): a line above every conversation on screen. Unregistered with the plugin.
     * SDK 1.234: `place` puts it into the composer's tool row instead.
     */
    registerStrip(strip: ConversationStrip, place?: ConversationStripPlace): Unsubscribe;
    /** SDK 1.251: takes the microphone of the message field over. One plugin at a time, the first keeps it. Unregistered with the plugin. */
    registerDictation(source: DictationSource): Unsubscribe;
    /**
     * SDK 1.174: composer parts for conversations that keep none and take a guest's (`ConversationTarget.guestParts`).
     * The first provider that answers counts. Unregistered with the plugin.
     */
    registerComposerParts(provider: ComposerPartsProvider): Unsubscribe;
    /**
     * SDK 1.160 (req-878, ADR-0133): names a responder whose turn its plugin registered in main
     * (`ctx.conversations.registerResponder`). Unregistered with the plugin.
     */
    registerResponder(responder: ConversationResponder): Unsubscribe;
    /**
     * SDK 1.160: starts one turn on `responderId` — a main responder, or a target through its adapter (its `send`;
     * the adapted turn's `detail` is the thread `send` resolved with). `sink` hears what streams in (a target's
     * stream stays its `live()`). The handle's `cancel` is Stop. The result never rejects: a failure is `error`.
     * SDK 1.181 (D-312): main judges a turn on a main responder by the plugin that starts it — another plugin's
     * responder takes it only for a new conversation or when it names that plugin among its `guests`; else the
     * result is `declined: 'foreign-conversation'`. A result that names its `conversationId` was written: what
     * failed after the write is `afterWrite` (D-314).
     */
    startTurn(responderId: string, turn: TurnRequest, sink?: Partial<TurnSink>): TurnHandle;
    /**
     * SDK 1.163 (req-883, ADR-0133): a context provider — what rides a turn as reference when the composer switches
     * it on (`ContextDraft.on`). The base registers `base.document` (the document named) and `base.selection` (the
     * editor's selection). Unregistered with the plugin; a taken id is refused and logged (the earlier one stays).
     */
    registerContext(provider: ContextProvider): Unsubscribe;
    /**
     * SDK 1.185 (owner, 2026-12-20): the vaults a turn reaches (`TurnRequest.vaults`) — every vault of the workspace in
     * front, resolved against the registry now (the Vault chip that chose among them was removed; inside a workspace its
     * access card decides what a model reads). None when the registry cannot be read, never every vault; `strict`
     * rejects instead, so a turn that needs its vaults says so rather than going out without them.
     */
    turnVaults(options?: { readonly strict?: boolean }): Promise<readonly string[]>;
    /**
     * SDK 1.167 (req-942, ADR-0133): a renderer of cards (`ConversationCard.render`), drawn by this plugin in the
     * base transcript. Its id is `<plugin id>.<name>`; one outside the plugin's namespace, or a taken one, is refused and
     * logged (the earlier stays). Unregistered with the plugin; its cards then fall back to their text.
     */
    registerCardRenderer(renderer: ConversationCardRenderer): Unsubscribe;
    /**
     * SDK 1.164: a source of the composer's `/` menu (the Assistant's prompts, a responder's commands). Unregistered
     * with the plugin; a taken id is refused and logged (the earlier one stays). Read `context` for whose rows to
     * list; a row's `run` does nothing once the source is unregistered.
     */
    registerSlashSource(source: SlashSource): Unsubscribe;
    /**
     * SDK 1.169 (req-944, ADR-0133): a chip of this plugin in every composer's tool row (the Assistant's Web).
     * Its id is `<plugin id>.<name>`; one outside the namespace, or a taken one, is refused and logged. It stands where
     * this plugin's responder is on screen, nowhere else. Unregistered with the
     * plugin.
     */
    registerComposerChip(chip: ComposerChip): Unsubscribe;
    /**
     * SDK 1.169: a source of the composer's `@` completion (the Assistant's vault files); a pick attaches its row's
     * attachment to the message. Namespaced and scoped as a chip; its rows are read, a malformed one is left out.
     */
    registerMentionSource(source: MentionSource): Unsubscribe;
    /**
     * SDK 1.175 (req-962, ADR-0133): a conversation over the base's chat notes for this plugin's responder —
     * the base keeps its state and runs its turns, the plugin says what a message carries and what a result means
     * (`ModelConversationSpec`). Every chat note is the default responder's, so only its plugin, the one with
     * the id `assistant`, gets one; any other call throws. Stopped and let go with the plugin.
     */
    openModelConversation(spec: ModelConversationSpec): ModelConversation;
  };

  /**
   * Comments on notes (SDK 1.78, ADR-0113): the base owns the sidecars, the
   * highlights and the Comments panel; a plugin reaches them here, never by
   * reading a sidecar itself.
   */
  readonly comments: {
    /**
     * Answers the owner's comments on a note: called when he sends the collected comments, with the threads that
     * wait for an answer (`CommentReviseRequest.send`). The first registration answers.
     */
    registerReviser(reviser: CommentReviser): Unsubscribe;
    /**
     * Proposes a new text for a note, open in a tab or not (req-404, ADR-0113): the
     * difference becomes tracked changes, one per change (since SDK 1.110, req-675), that the owner
     * accepts or rejects in the Comments panel — the note is not changed.
     * Resolves to how many places were written (0: no difference, or refused) and, since SDK 1.193 (D-284), the
     * refusal, so a refused change is told apart from "the text matches the note".
     */
    suggest(request: CommentSuggestRequest): Promise<CommentSuggestResult>;
    /** SDK 1.106 (req-654): how many of the Assistant's changes on a note wait open (0 when none or unreadable). */
    openChanges(vaultId: string, path: string): Promise<number>;
    /**
     * SDK 1.116 (req-684, D29): accepts every open change of the Assistant on a note open in a tab, as the
     * Comments panel's *Accept all* does — the changes go into the tab as one unsaved, undoable edit, the
     * sidecar settles them. Rejected changes stay rejected, a change that cannot be placed stays open.
     * Resolves to how many were accepted and how many comment threads stay open; null when the note is
     * open in no tab.
     */
    acceptOpenChanges(vaultId: string, path: string): Promise<{ readonly accepted: number; readonly comments: number } | null>;
    /**
     * SDK 1.127 (req-698): offers review profiles for a document's *Review*. Every registered source is read
     * when the owner opens the pick, in registration order; a later profile with an id already listed is
     * dropped. The registration goes with the plugin.
     */
    registerReviewProfiles(source: ReviewProfileSource): Unsubscribe;
    /** SDK 1.127: every registered source's profiles now; a source that fails is left out. */
    reviewProfiles(): Promise<readonly ReviewProfile[]>;
  };

  readonly commands: {
    register(command: PluginCommand): Unsubscribe;
    /** Invoke a command by id; unknown ids are a no-op. `payload` passes through. */
    run(id: string, payload?: unknown): void;
    /** SDK 1.197: whether `run(id)` would reach a command now; false while the plugin that owns it is switched off. */
    has(id: string): boolean;
    /**
     * SDK 1.227: the shortcut a command has now, as the menus print it (`Ctrl Shift F`): the one the owner chose in
     * Settings, else the command's own. `''` for none. Print this in a tooltip, not the `keybinding` of your command.
     */
    shortcut(id: string): string;
    /** SDK 1.227: called when a shortcut may have changed; read `shortcut` again. */
    onShortcutsChange(listener: () => void): Unsubscribe;
  };

  readonly ui: {
    registerWidget(widget: PluginWidgetContrib): Unsubscribe;
    /** @deprecated since SDK 1.226: accepted and noted in the log, but nothing draws a mode. */
    registerFindMode(mode: FindModeContrib): Unsubscribe;
    /** @deprecated since SDK 1.226: always empty. */
    findModes(): readonly FindModeContrib[];
    /**
     * The head of a panel that finds things (SDK 1.226): the field for text and `#tags`, and the row *Note, Folder,
     * Workspace* with room for the panel's own switches. Search and Tasks both draw it, each with its own query.
     */
    createFindHeader(options: FindHeaderOptions): FindHeaderHandle;
    /**
     * Opens a panel's `⋯` menu under its header (SDK 1.226): rows with a check mark, plain rows, labels and separators.
     * It closes on Escape, a press outside or a pick; the returned function closes it earlier.
     */
    openPanelMenu(anchor: HTMLElement, rows: readonly PanelMenuRow[], onClose?: () => void): () => void;
    /**
     * Re-reads every dock panel's `status` now (SDK 1.54). The shell does it
     * on document and vault events only; a panel whose status changes
     * otherwise (an async search result) calls this after the change.
     */
    refreshStatus(): void;
    /** @deprecated since SDK 1.226: never fires. */
    onFindModesChange(listener: () => void): Unsubscribe;
    registerSettingsPage(page: PluginSettingsPageContrib): Unsubscribe;
    /**
     * The Settings builder (SDK 1.87, req-491): cards of rows -- name, one
     * line of description, the control right -- in the host's one look.
     * Every settings page draws its settings through it; free DOM inside a
     * card (`block`) only where a page truly needs it.
     */
    readonly settings: SettingsUi;
    /** Adds a card to Settings → Workspace for the active workspace (SDK 1.100, req-600). */
    registerWorkspaceSettingsCard(card: WorkspaceSettingsCardContrib): Unsubscribe;
    /** Adds rows to the *Default prompts* card in Settings → Assistant (SDK 1.141, req-847). */
    registerDefaultPromptSource(source: DefaultPromptSource): Unsubscribe;
    registerDocKind(kind: PluginDocKindContrib): Unsubscribe;
    /** Make the view `id` (a plugin's, `notes`, or a user view) the active one. Unknown ids are a no-op. */
    switchView(id: string): void;
    /** The active view's id (`notes`, a plugin's or a user view, SDK 1.46). */
    activeViewId(): string;
    /** Fires when the active view changes (SDK 1.46). */
    onActiveViewChange(listener: () => void): Unsubscribe;
    /**
     * A view a model proposes (SDK 1.125, req-746): what a proposal may name
     * now, the check that clamps it or refuses it in one sentence, and *keep*,
     * which makes it a saved view of the owner's and opens it. Never changes a
     * view that exists.
     */
    readonly viewProposals: ViewProposalsApi;
    registerMenuContributions(items: readonly MenuContribution[]): Unsubscribe;
    /** Un-hide, open and focus a dock widget (e.g. a tag pill click revealing Search). */
    revealWidget(id: string): void;
    /**
     * Modal overlay inside the shell's overlay container (guards still
     * apply). Backdrop click closes it; the returned function closes it
     * programmatically (picker Enter/Esc). Idempotent. `keepOpen` (SDK
     * 1.202): a backdrop click leaves it, for a dialog that is the only
     * place to follow and stop a run; it is asked at each press. `onClose` (SDK 1.206) is called once
     * when the dialog is gone, however it went: a backdrop click, the
     * returned function (the plugin's own Cancel and Escape call it) or the
     * plugin's deactivation. End there what must not outlive the dialog.
     */
    showModal(mount: (el: HTMLElement) => void, options?: { readonly keepOpen?: boolean; readonly onClose?: () => void }): () => void;
    /**
     * Call it for a menu or popover the plugin draws itself, once it shows (SDK 1.202): browser pages are painted
     * above the whole window and step back while `element` is shown. It ends by itself however the element goes; the
     * returned function ends it earlier. `onFolded`: the dock or tab the menu stands in was put away with it; close
     * the menu there, or it comes back unheld with the dock. A menu on `document.body` needs none. `showModal` and
     * the host's own dialogs hold it themselves.
     */
    holdOverlay(element: HTMLElement, onFolded?: () => void): () => void;
    /**
     * Asked before the window starts over on another workspace (SDK 1.202), which ends what the plugin holds in it:
     * false stays. For something the owner would miss, like a running program; unsaved tabs have `flush()`, a text
     * typed and not saved has `drafts`.
     */
    registerLeaveGuard(guard: () => Promise<boolean>): Unsubscribe;
    /**
     * An OK-only acknowledgement dialog in the app's own UI — the safe
     * replacement for `window.alert()`, whose native dialog breaks Windows
     * keyboard focus after dismissal (electron#41602). Resolves once
     * acknowledged; sequential calls queue like the native dialogs did.
     */
    showMessage(message: string, title?: string): Promise<void>;
    /**
     * A two-button question in the app's own dialog (SDK 1.102, req-601c):
     * resolves true when the owner confirms, false on Cancel, Escape or a
     * click outside. `danger` draws the confirm button as destructive.
     */
    confirm(request: PluginConfirmRequest): Promise<boolean>;
    /**
     * An operating-system notification (SDK 1.34, req-64) — for something
     * that needs the owner while they may be looking elsewhere. A click
     * brings Drey's window to the front and runs `onClick`. A later
     * notification with the same `tag` replaces the earlier one. Resolves
     * false when the system shows none (notifications off).
     */
    notify(request: NotifyRequest): Promise<boolean>;
    /**
     * An entry in the status bar (SDK 1.38): text, optional icon and
     * tooltip, an optional command id run on click, and a priority for the
     * ordering. The handle updates or removes it; the host removes it when
     * the plugin is disabled. There is no colour -- the bar's own style.
     */
    createStatusItem(spec: StatusItemSpec): StatusItemHandle;
    /**
     * An item on the left rail (SDK 1.88): an icon that opens one of
     * the plugin's tabs, switches to a view or runs a command. An item that
     * switches to a view sits in the rail's group of switchers above its foot;
     * every other item sits at the top, and folds first when the rail is short
     * (req-741). The owner can reorder and hide items; hidden ones and those
     * that do not fit wait in the rail's `⋯` menu. Removed with the plugin.
     */
    registerRailItem(spec: RailItemSpec): RailItemHandle;
    /**
     * Where something of the plugin's runs or waits for the user (SDK 1.223, ADR-0149), per workspace, the open one
     * included. Each call replaces the plugin's last one, so leave out what is quiet; `{}` clears all. A workspace the
     * rail does not show is ignored. Gone with the plugin.
     */
    reportWorkspaceStates(states: WorkspaceStateReports): void;
    /**
     * A view of the plugin's own (SDK 1.124, req-745): on the frame -- `layout`, regions with pixel sizes
     * and panel ids and the document area's columns, drawn by the host -- or
     * in the whole space -- `mount`, drawn by the plugin. The host gives it a
     * tab in the title bar (the view's icon and label; never renamable, never
     * closable) and a switcher in the rail's lower group, both pressed while
     * it is open; the owner may hide the switcher as any rail item. A taken
     * id is refused with a log line (the handle then does nothing). Removed
     * with the plugin. With `preset` instead of `layout` the owner may move
     * every panel of the view, and reaches it by the title bar alone.
     */
    registerView(spec: ViewSpec): ViewHandle;
    /**
     * The shared tag chip field (SDK 1.9): colored chips with a completion
     * dropdown fed by the section-search provider's vocabulary — the same
     * component the base entry drawer uses. Mount `handle.element`, sync
     * via `setValues`, dispose with the panel.
     */
    createTagField(opts: TagFieldOptions): TagFieldHandle;
    /**
     * The host's own Markdown editor (SDK 1.30) — the CodeMirror surface the
     * document tabs and the assistant composer use, with Live Preview, the
     * extended dialect and the host theme — mounted into a plain element.
     * Read-only and following the tail it is a log or transcript viewer;
     * `compact` with `onSubmit` it is a prompt box. Mount `handle.element`,
     * dispose with the pane. Not bound to any document: no save, no tab.
     * Each view is a whole editor, so mount few of them in one pane.
     */
    createMarkdownView(opts: MarkdownViewOptions): MarkdownViewHandle;
    /**
     * The comments of a document of your own beside what you draw (SDK 1.236, ADR-0163), with the cards a note has.
     * You keep the threads and decide what sending means; the list shows them and asks you to keep what the user does.
     * What programs see of them is `ctx.comments.registerDocuments` of the main side.
     */
    createCommentList(spec: CommentListSpec): CommentListHandle;
    /**
     * The editor's syntax colouring for code outside any editor (SDK 1.31):
     * the grammar for `lang` (a language name, alias or file extension, as
     * in a fence's info string) is loaded on demand and parsed like fenced
     * code in a note. Resolves to runs whose `className` carries the active
     * theme's colours -- put each run in a `<span class>`; the concatenated
     * `text` equals `code`. Resolves to `null` for an unknown language (show
     * the code plain).
     */
    highlightCode(code: string, lang: string): Promise<readonly HighlightedSpan[] | null>;
    /**
     * A glyph from the host's vendored icon set as a plain SVG element
     * (SDK 1.10) -- `currentColor` stroke. Every icon is 18 px with a 1.5
     * stroke, one set for base and plugins (req-412; req-727); pass the make's
     * chevron size, 16, for a disclosure chevron (a twist, a fold, a caret) --
     * SDK 1.122. Any other `size` is accepted for compatibility and ignored.
     * Use it for icon-only controls instead of carrying path data; always pair
     * the button with a `title` and an `aria-label`. An unknown name yields an
     * empty SVG of the right size.
     */
    icon(name: string, size?: number): SVGElement;
    /**
     * An empty, loading or failed state as a plain element (SDK 1.80, req-413): the one
     * quiet look every panel shares — an upright line and the action (empty), line
     * placeholders (loading), one plain sentence and *Retry* (failed). Replace the
     * panel's body with it, or the element with the next state.
     */
    state(spec: StateSpec): HTMLElement;
    /**
     * The app's one toast (SDK 1.80, req-413): bottom left, one at a time (a new one
     * replaces the one up), gone after a few seconds or on Escape. For a finished step
     * with nothing to decide, with *Undo* where it can be undone; a dialog is for what
     * needs a decision. Returns a function that closes this toast.
     */
    toast(request: ToastRequest): () => void;
    /**
     * The host's chat transcript (SDK 1.74, ADR-0110): the one component
     * every conversation surface draws its thread with -- user messages,
     * replies, thinking folds, tool-call rows, turn rules, notices and
     * action cards, in the host's look. Mount `handle.element`, feed it the
     * whole entry list with `update`, `dispose` with the view. SDK 1.75:
     * `look: 'chat'` for a conversation set for reading.
     */
    createTranscript(options?: TranscriptOptions): TranscriptHandle;
    /**
     * The host's board (SDK 1.159, req-891, ADR-0134): lanes of cards in the host's look -- the lanes on the chrome,
     * the cards one step above them -- with what every board needs built once: folding a lane to a strip, a text
     * filter and a sort menu per lane, a `+` where asked, dragging between lanes and inside a lane's group, and the
     * scroll memory. The plugin draws what a card shows (`renderCard`) and hears open, add, drop, sort and filter.
     * Mount `handle.element`, feed it the whole list of lanes with `update`, `dispose` with the view.
     */
    createBoard<T extends BoardCard>(options: BoardOptions<T>): BoardHandle<T>;
    /**
     * The app's drawn date picker (SDK 1.85, req-471): the Calendar panel's
     * month grid in a popover, English whatever the OS locale, keyboard
     * driven (arrows, Page Up/Down, Enter, Escape). Use it instead of a
     * native `<input type="date">`, whose calendar follows the OS
     * language. One picker is open at a time; returns its close function.
     */
    pickDate(options: DatePickerOptions): () => void;
    /**
     * The app's drawn colour picker (SDK 1.85, req-471): a saturation and
     * brightness area, a hue strip and a hex field, in place of the native
     * `<input type="color">` that opens the OS colour dialog. Returns its
     * close function.
     */
    pickColor(options: ColorPickerOptions): () => void;
    /**
     * The one question card (SDK 1.155, req-895): the card every place that asks
     * the owner draws, plain DOM in the host's look, its words from the catalog. Closed (the options, the
     * recommended one first with its reason), open (the field alone) or answered (the answer, no controls); one
     * answer or several (`view.mode`). Nothing is picked in advance; the own-answer field is always there and
     * typing in it chooses it. With `onSend` the card draws its own Send, off until something is chosen, and turns
     * into its answered form when the send went through; without it the host collects `onChange` and sends
     * several cards at once (a chat's answer). Mount `handle.element`, `dispose` with the view.
     */
    createQuestionCard(view: QuestionCardView, callbacks?: QuestionCardCallbacks): QuestionCardHandle;
    /**
     * The card of a question that waits for the owner, as a page of its own (SDK 1.221, ADR-0148): the parts of the form
     * `DecisionAsk` (`askFaultsOf` checks it) or what there is of them. A pick and his words go together, words alone
     * are a full answer, and a part the asker left out is named. The card has no Send: what stands around it is yours.
     * `begun` is what he had chosen before, when you draw the card again on the same question.
     */
    createDecisionCard(view: DecisionCardView, callbacks?: DecisionCardCallbacks, begun?: QuestionAnswer | null): DecisionCardHandle;
    /**
     * The one plan card (SDK 1.156, req-896): one card from proposal to done, plain
     * DOM in the host's look, its words from the catalog. The head counts the parts beside the order's id; each part
     * draws a state dot, its title (a click opens its reasoning: the plan's prose, what it waits for, its facts), the
     * profile · class chip and what happens now; while parts are proposed, talk / ✓ / × on each and *Accept all* at the
     * foot. An action whose callback is left out draws no control. Mount `handle.element`, `update` with each new
     * view, `dispose` with the view.
     */
    createPlanCard(view: PlanCardView, callbacks?: PlanCardCallbacks): PlanCardHandle;
    /**
     * The report of a planned architecture change (SDK 1.231, ADR-0159), over a plan the owner confirms: why, which
     * sentences of the pages become false or are missing (SDK 1.235: `CheckedChange.asks`), what is new, a connection with the files its
     * ends mean where the plan names them (SDK 1.237: `PlannedEdge.fromFile`, `toFile`),
     * changed and gone, who is affected, the decisions, and each changed page with its changes and as it reads
     * afterwards. `view.change` is what `checkChange` of `@drey/kernel/architecture-change` answers; what was not looked
     * up is shown as not checked. A change that `fits` is one line without actions, unless a decision or a finding
     * says otherwise. All words are drawn as text. The card decides nothing: a callback gets the `key` that was on
     * screen, and after it the card waits for `update` with the `outcome`.
     */
    createChangeReport(view: ChangeReportView, callbacks?: ChangeReportCallbacks, comments?: Pick<CommentsHere, 'list' | 'part'>): ChangeReportHandle;
    /**
     * One page of the architecture on its own (SDK 1.233), drawn as in the report: with its changes marked or as it
     * reads afterwards, or without a change as it is. `view.page` is what `comparePage` answers. For a caller that shows
     * the pages beside the report (`ChangeReportCallbacks.onShowPlace`).
     */
    createChangedPage(view: ChangedPageView, comments?: Pick<CommentsHere, 'list' | 'part'>): ChangedPageHandle;
    /**
     * The terminal seam (SDK 1.101, req-601b): xterm.js owned by the base,
     * loaded lazily on the first `create`, themed from the tokens and with
     * the terminal key filter. See `shared/plugin-api/terminal.ts`.
     */
    readonly terminal: TerminalSeam;
    /**
     * Maximizes a panel of the bottom dock over the whole centre column, or
     * restores it (SDK 1.101, req-601b): the editor area stays mounted under
     * it. Returns whether the panel is maximized afterwards -- false for a
     * panel in a side dock or a folded bottom dock. Moving or closing the
     * panel restores it.
     */
    setPanelMaximized(widgetId: string, maximized: boolean): boolean;
    /** True while `widgetId` is the maximized panel (SDK 1.101). */
    panelMaximized(widgetId: string): boolean;
    /** Fires when a panel is maximized or restored, also by the host (SDK 1.101). */
    onPanelMaximizedChange(listener: () => void): Unsubscribe;
    /**
     * Replaces this plugin's Files-panel decorations for one vault (SDK
     * 1.17); `null` or an empty list clears them. Each plugin owns its own
     * set -- the base merges them and clears a plugin's set when it is
     * deactivated.
     */
    setFileDecorations(vaultId: string, decorations: readonly FileDecoration[] | null): void;
    /**
     * Replaces this plugin's section states for one document (SDK 1.69) --
     * the chips the Outline draws beside the note's headings. `null` or an
     * empty list clears them; the host also drops a document's states when
     * the document closes and all of a plugin's when it is deactivated.
     * Several plugins may set states: for one section the plugin that set
     * states first is overridden by a later one (last writer per section,
     * decided by the order the plugins first called this).
     */
    setSectionStates(vaultId: string, path: string, states: readonly SectionState[] | null): void;
    /** The merged states of one document (SDK 1.69) -- what the Outline reads. */
    sectionStates(vaultId: string, path: string): readonly SectionState[];
    /** Fires when any document's merged section states changed (SDK 1.69). Returns the unsubscribe. */
    onSectionStatesChange(listener: () => void): Unsubscribe;
    /**
     * Opens the app's read-only diff dialog (SDK 1.17) -- the same split
     * view the note history shows. Resolves when the user closes it.
     */
    showDiff(request: DiffRequest): Promise<void>;
  };

  readonly editor: {
    readonly cm: CodeMirrorModules;
    /**
     * Contribute CodeMirror extensions to the Markdown surfaces. `factory`
     * runs per surface (lazily, and again if the registry changes); return
     * an `Extension` built from `api.editor.cm.*` modules ONLY.
     */
    registerExtension(
      slot: EditorExtensionSlot,
      factory: (context: EditorSurfaceContext) => unknown,
    ): Unsubscribe;
    /**
     * Buttons appended to the formatting bar of every document editor
     * (SDK 1.16). They act on the focused document, like the built-in
     * ones (`documents.insertAtCursor`).
     */
    registerToolbarButtons(buttons: readonly ToolbarButtonContrib[]): Unsubscribe;
    /** SDK 1.253: buttons at every drawn Mermaid block of a document. */
    registerMermaidActions(actions: readonly MermaidAction[]): Unsubscribe;
    /** Present a document's frontmatter in place of the folded pill (SDK 1.34) — see `FrontmatterViewContrib`. */
    registerFrontmatterView(view: FrontmatterViewContrib): Unsubscribe;
    /**
     * Replaces this plugin's line in one document's meta bar (SDK 1.69):
     * a catalog message and at most one button, drawn by the host after the
     * bar's own marks. `null` removes it; it also
     * goes when the document closes or the plugin is deactivated. Several
     * plugins each get their own line, in the order they first set one.
     */
    setMetaBarItem(vaultId: string, path: string, item: MetaBarItem | null): void;
    /** A Markdown text as the host's editor reads it (SDK 1.245): the syntax tree, for a text no surface shows. */
    markdownTree(text: string): import('@lezer/common').Tree;
    /** Replaces this plugin's menu in the head of one document (SDK 1.245); `null` removes it, and it goes as a line does. */
    setMetaBarMenu(vaultId: string, path: string, menu: MetaBarMenu | null): void;
    /**
     * Offers the hand-over of a document whose bar shows no primary action (SDK 1.113, req-677): the tickets
     * plugin's first Decompose, under the palette command's own checks. One provider per plugin.
     */
    registerHandOver(provider: HandOverProvider, extras?: HandOverExtras): Unsubscribe;
    /**
     * What hands a document over now (SDK 1.113, req-677): the first registered provider's answer — since
     * SDK 1.116 (req-684) it comes first, because it knows why the action is off and answers the outcome —
     * else the bar's primary action, else null. Read at the moment of use; `run` is the owner's own action
     * (the bar's button, the palette command), never a second path.
     */
    handOverAction(vaultId: string, path: string): Promise<HandOverAnswer | null>;
    /** SDK 1.116 (req-684): hands over a plain order in the owner's words; null when no provider takes orders. */
    handOverOrder(text: string): Promise<HandOverOutcome | null>;
    /** SDK 1.202: whether a provider takes a plain order now, so work is offered only where somebody does it. */
    takesOrders(): boolean;
    /** SDK 1.215: the sentence for work only a provider's own places do; null when no provider has one. */
    workAnswer(): string | null;
    /** SDK 1.278: the plugin that takes orders, or that has the sentence where none does; null: none. */
    workPlugin(): string | null;
    /**
     * Items appended to the editor context menu, re-evaluated per open.
     * The callback receives the click target (embedded image vs image tab
     * vs plain editor position) so rows can be surface-scoped.
     */
    registerContextMenuItems(
      items: (target: EditorContextMenuTarget) => readonly ContextMenuItem[],
    ): Unsubscribe;
  };

  /** Section search, backed by whichever plugin registered the provider. */
  readonly search: {
    /**
     * One page of the hits (D-163), ordered by path, vault id, line; snippets only unless `page.withText`. `scope`
     * absent = the active vault; `{ kind: 'all' }` spans every vault.
     */
    searchSectionsPage(
      query: TagSearchQuery,
      scope: SectionSearchScope | undefined,
      page: SectionSearchPageRequest,
    ): Promise<SectionSearchPage>;
  };

  /**
   * Wikilink parsing + navigation (SDK 1.11) — the base owns the grammar
   * and the resolver; plugins render links without carrying a copy of
   * either. `open` follows editor semantics: an unresolved target CREATES
   * the note (in `fromVaultId`'s vault, default the active vault).
   */
  readonly links: {
    /**
     * Splits text into plain-text runs and `[[target#anchor|alias]]`
     * occurrences (order preserved; malformed/empty links stay text).
     */
    parseInline(text: string): readonly InlineSegment[];
    /**
     * Sync render probe: the note or file a click opens (`fromVaultId`
     * default: the active vault; since SDK 1.200 the other vaults too, where
     * that vault allows it), or `null` when there is none. Does not open or
     * create anything.
     */
    resolve(
      target: string,
      fromVaultId?: string,
    ): { readonly vaultId: string; readonly path: string } | null;
    /** How to draw the link (SDK 1.200): a target a plugin claims counts as found, unless the claim says otherwise. */
    hint(target: string, fromVaultId?: string): LinkHint;
    /** A link may lead somewhere else than when it was drawn: a note came or went (SDK 1.200). */
    onChange(listener: () => void): Unsubscribe;
    /** Claims link targets that are no notes (SDK 1.200), see `LinkTargetContrib`. */
    registerTarget(contrib: LinkTargetContrib): Unsubscribe;
    /**
     * The full editor flow: open the resolved note (at the `#heading`
     * anchor's line when given) or the target a plugin claims, or CREATE the
     * missing note and open it (never one with a file's name, `x.pdf`).
     */
    open(target: string, anchor?: string | null, fromVaultId?: string): Promise<void>;
    /**
     * Opens an `http:` or `https:` address in the system's default browser — the editor's rule for a
     * link in a note (SDK 1.138). Anything else is refused here and opens nothing; the main process
     * guards the door a second time.
     */
    openExternal(url: string): Promise<void>;
  };

  /**
   * The plugin's own config (`<userData>/plugins/<id>/config.json`). Saves immediately. `get` answers `undefined` for a
   * key without a value, and also while another program holds the file. SDK 1.271: after such a miss a `set` of that key
   * rejects when the file has a value for it, until a `get` in this window has read it.
   */
  readonly settings: {
    get<T>(key: string): Promise<T | undefined>;
    set<T>(key: string, value: T): Promise<void>;
  };

  /**
   * Text the user typed into something of yours and has not saved, kept over a quit, a reload, a crash and a workspace
   * switch (SDK 1.262). Hand it over at each change, and drop it once it is saved or given up: Drey never asks you when
   * it ends. `key` is yours; name the workspace or folder in it when the same thing can be open in two. Only your
   * plugin reads it. It lies as plain text where Drey keeps the unsaved text of notes, on this computer and in no
   * vault, so what a model read in a *Private* folder does not belong here.
   */
  readonly drafts: {
    /** The newest text kept under `key`, null when there is none. */
    read(key: string): Promise<string | null>;
    /** Keeps `text` in place of the earlier one; an empty text drops it. On disk about a second later. */
    keep(key: string, text: string): void;
    drop(key: string): void;
  };

  /** What a plugin reads of Drey's settings, as they are stored now. */
  readonly appConfig: { get(): Promise<AppSettings> };

  /** This plugin's main-process bridge (`ctx.ipc.handle` / `ctx.ipc.emit`). */
  readonly backend: {
    invoke(method: string, payload?: unknown): Promise<unknown>;
    on(event: string, listener: (data: unknown) => void): Unsubscribe;
  };

  /**
   * The month budget per API key (SDK 1.149, req-871): the budgets with this month's spend and the key
   * of the Assistant's own connection; set or remove one (`null`); report spend (`key: null` = the Assistant's
   * connection; a later report with the same `ref` replaces the earlier one); hear when any of it changed. The
   * base draws one status-bar ring per budgeted key. A spent budget only warns the Assistant; the crew moves on to another model.
   */
  readonly usage: {
    budgets(): Promise<BudgetsView>;
    setBudget(change: BudgetChange): Promise<BudgetsView>;
    addSpend(report: SpendReport): Promise<void>;
    onChanged(listener: () => void): Unsubscribe;
  };

  /**
   * LLM transport facade. Feature logic (actions, Ask, summaries) is
   * plugin-side since ADR-0044 — the assistant plugin exposes its
   * own `backend.invoke` methods — so the facade is the model list, the
   * capabilities, the master switch and task cancel. A completion runs in
   * the plugin's main side (`ctx.llm.chat`).
   */
  readonly llm: {
    enabled(): boolean;
    /**
     * The ACTIVE provider's label, listing capability and best-effort model
     * list (ADR-0047). Never rejects -- a failed listing lands in `error`,
     * a provider without a listing endpoint resolves `models: []` +
     * `modelListing: false`; the model id stays hand-enterable either way.
     */
    listModels(): Promise<LlmModelListing>;
    /** Chooses the model of the Assistant's connection, as Settings does; null = none. SDK 1.273: or one a plugin brings, by its `PluginModelRow.id`. */
    chooseModel(model: string | null): Promise<void>;
    /** What the ACTIVE provider can and cannot do (ADR-0047) — gate UI, don't hardcode provider ids. */
    capabilities(): Promise<LlmCapabilities>;
    cancelTask(taskId: string): Promise<boolean>;
    /**
     * The ACTIVE provider's capabilities re-pushed after every app-config
     * write (a provider switch changes them) — keeps synchronously-readable
     * UI caches (context-menu gating) fresh without re-polling.
     */
    onCapabilitiesChanged(listener: (capabilities: LlmCapabilities) => void): Unsubscribe;
  };

  /**
   * The OS's voice typing (SDK 1.152, req-876): it types into whatever field has the focus, so focus
   * yours before `start()`. Windows' privacy setting decides where it runs.
   */
  readonly dictation: {
    /** False where there is none (off Windows): hide the button. */
    readonly available: boolean;
    /** One Win+H press; never rejects. */
    start(): Promise<DictationOutcome>;
  };

  readonly env: {
    /** True while an overlay is up or a dock/split drag runs (native surfaces must hide). */
    onNativeSurfaceVisibility(listener: (hidden: boolean) => void): Unsubscribe;
  };
}

/** The shape a plugin's `renderer` entry must default-export. An `activate` that takes longer than 30 seconds counts as failed. */
export interface PluginRendererModule {
  activate(api: DreyPluginApi): void | Promise<void>;
  deactivate?(): void | Promise<void>;
}

/** The callbacks of one card (`api.ui.createPlanCard(view, callbacks)`); an action left out draws no control. */
export interface PlanCardCallbacks {
  /** *Accept all* (after a part was accepted on its own, *Accept the other N*). */
  readonly onAcceptAll?: () => void;
  /** *Discard*, while nothing is accepted and `view.discardable`. */
  readonly onDiscard?: () => void;
  /** ✓ on a proposed part: accept it with what it needs. */
  readonly onAccept?: (key: string) => void;
  /** × on a proposed part. */
  readonly onRemove?: (key: string) => void;
  /** Talk about a part (its count, its icon, the reasoning's *Talk about it*). */
  readonly onTalk?: (key: string) => void;
  /** The chip of a part with `chipPick`, anchored at the chip. */
  readonly onChip?: (key: string, anchor: HTMLElement) => void;
  /** Opens a ticket: the order's id in the head, a part's `ticket` from its reasoning or its title (when it has no reasoning). */
  readonly onOpen?: (ticket: string) => void;
  /** The host's own element under a part (the talk about it); null = none. Asked on every draw. */
  readonly below?: (key: string) => HTMLElement | null;
}

/** The plan card `ui.createPlanCard` hands back (SDK 1.156, req-896). */
export interface PlanCardHandle {
  readonly element: HTMLElement;
  /** Draws another view; the open reasonings and the focus stay on the parts that are still there. */
  update(view: PlanCardView): void;
  /** An action runs: every action of the card rests. */
  setBusy(busy: boolean): void;
  /** Opens (`true`), closes (`false`) or toggles a part's reasoning by its key. */
  toggleReasoning(key: string, show?: boolean): void;
  /** Moves the focus to the first part's title. */
  focus(): void;
  dispose(): void;
}

/** The report `ui.createChangeReport` hands back (SDK 1.231). */
export interface ChangeReportHandle {
  readonly element: HTMLElement;
  /** Draws another view. While `view.key` stays, so do the open pages and the words begun for sending back. */
  update(view: ChangeReportView): void;
  /**
   * SDK 1.236: the words of the report by its parts, as a comment quotes them; hand them to programs as the texts of
   * the document. With `comments` each key begins with its `part` and a slash.
   */
  texts(): readonly DocumentText[];
  /** Moves the focus to the first control. */
  focus(): void;
  dispose(): void;
}

/** The page `ui.createChangedPage` hands back (SDK 1.233). */
export interface ChangedPageHandle {
  readonly element: HTMLElement;
  /** What the reader has chosen by now: the page as it reads afterwards. */
  readonly isFinal: boolean;
  /** Marks the place that speaks of the first of these names and brings it on screen; without names, the first change. False: the page has none. */
  goTo(names: readonly string[]): boolean;
  /** Takes the steps between the changes and the switch *Changes | Final* out of the page, for a row of your own above it. */
  takeTools(): HTMLElement;
  dispose(): void;
}

/** The card `ui.createDecisionCard` hands back (SDK 1.221, ADR-0148). */
export interface DecisionCardHandle {
  readonly element: HTMLElement;
  /** What he has chosen and written so far; null while there is neither. */
  answer(): QuestionAnswer | null;
  /** Draws another view. His draft and the caret stay while `view.key` does; for another question `begun` is his draft. */
  update(view: DecisionCardView, begun?: QuestionAnswer | null): void;
  /** Picks the option at this place on the screen (1 = the first), or takes it back; false when there is none. */
  pick(place: number): boolean;
  /** Moves the focus to the picked or first option, or to the field. */
  focus(): void;
  focusField(): void;
  dispose(): void;
}

/** The question card `ui.createQuestionCard` hands back (SDK 1.155, req-895). */
export interface QuestionCardHandle {
  readonly element: HTMLElement;
  /** The answer as it stands (null while nothing is chosen), or the answered view's answer. */
  answer(): QuestionAnswer | null;
  /** Draws another view; his draft stays while the card stays open on the same question. */
  update(view: QuestionCardView): void;
  /** A turn is running elsewhere: the card's Send rests. */
  setBusy(busy: boolean): void;
  /** Moves the focus to the first control (the chosen or first option, or the field). */
  focus(): void;
  dispose(): void;
}
