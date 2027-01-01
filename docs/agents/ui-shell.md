# UI: window, titlebar, rail, docks, panels, centre column, Settings

Read [`ui.md`](ui.md) first.

## Layout

Frameless window: custom titlebar, then rail | left dock | centre column (editor area above a bottom dock) | right dock, then a status bar.

- **Titlebar:** menu button (File/Edit/Selection/View/Help; Alt opens), back/forward, view segments in the centre between drag areas, dock toggles (`Ctrl+B`, `Ctrl+Alt+B`), window controls. No logo, no search field. The views menu (chevron, right-click, View > Views) holds new/save/reset/rename/delete. An orange dot marks a view showing a ticket that needs you.
- **Rail** (44 px, `src/app/rail/`): the plus at the top, whose menu holds *Note* and what plugins make new (`ui.registerRailItem` with `creates`; its label names only the thing), below it the other actions, every workspace as a 32 px tile below them (`rail-workspaces.*`, ADR-0149), switchers above the foot (views of `ui.registerView`), Help and Settings at the foot; no line between groups. Work and Agents are titlebar tabs only. Dock panels never go on the rail. When short, the workspaces shrink first (down to one, whole tiles, wheel and arrows; the arrows' room is always kept), then actions fold into `⋯`. A tile's ring or orange dot comes only from a plugin (`ui.reportWorkspaceStates`); the arrow carries the mark of a hidden tile.
- **Plugin views:** on the frame they draw only what their description names (undrawn regions have a disabled toggle); a whole-space view (`app-view-space`) hides docks and document area.

## Docks and panels

- Three docks, ordered panels, drag by header between docks, splitter resize, open/close from the dock's 40 px icon strip. A closed panel is only its icon (still draggable).
- **A strip has icons only for the panels its view names** (`FrameViews.own`: the preset's strips and `open`; Notes and user views those of `VIEW_FRAME`); every other panel waits behind the strip's `⋯` (`DockService.behindMore`), which carries the peach dot for it. One opened from there keeps its icon until it is closed. The menu of an icon (right-click, ContextMenu key) moves a panel behind the `⋯` or back, per view (`DockState.tucked`). The bottom dock puts nothing behind by itself.
- Closing a side dock's last open panel folds it.
- Panel header: chevron, title, the workspace switcher where a plugin panel asks for it (`workspaceSwitcher`, the component of Files), status value, icon controls on hover/focus (the Git panel's Pull, Push and More stay in sight, greyed with the reason, in one row). Chevron folds; clicking the header does nothing; right-click offers move/close.
- The bottom dock puts open panels side by side (at least 260 px each); a full row closes the rightmost to its icon, never squeezes. A folded dock stays mounted (terminals keep running).
- A panel's View-menu row, strip icon and header *Close* are one toggle: *on screen* (`DockService.shown`).
- **One frame for Notes and every plugin view that asks for it** (`shared/view-frame.ts`, left 320, right 360; `preset.frame`, as Work and Agents do): same widths, and the same strips unless the preset names its own (`left`, `right`); the bottom dock opens folded and loads nothing until the owner opens it. A panel no strip names follows by its `order` (`view-frame.spec.ts`). Stored layouts migrate by frame revision (`dock/frame-migration.ts`) keeping what is open and widths; user views are never touched. *Reset layout* returns the view's default.
- Sizes: docks drag freely down to 180 x 100 and the editor keeps 360 x 200 (`dock/dock-fit.ts`). A side dock folds itself in a narrow window so the document area keeps 634 px (`dock/dock-fold.ts`); such a fold is not stored and returns when there is room.
- Calendar takes its content height; its title is the month/year dropdown, with *Today*.
- A dock may host one docked editor band above its panels.
- **Files panel:** one section per vault with a header row, in-place create/rename/delete, drag and drop within and across vaults. Under a workspace the main folder has no root row (tree hangs under the panel head; its menu is on the head and empty area); other roots follow after a gap. With a notes folder, *Notes* stands on top with a height limit, and the project follows under a head that is its switcher (`[data-project-switcher]`). Without one, that switcher is the title of the panel head (`headerTitleOf('files')`).

- `F6` / `Shift+F6` go round the open areas (`src/app/focus-round/`): left dock, columns in view (areas above each other from the top), bottom dock, right dock. A panel needs nothing for it: the keys go to its terminal, else to what had them last, else to its first control. A core panel that knows better marks its host `data-area-entry` (Files).

## Centre column

- Tab bar 40 px, then a 36 px meta bar: path (starts on the text column's left edge), plugin text line, document actions as icon buttons (one primary filled), Save disk while dirty, mode button, `⋯` (actions only). The formatting strip is off unless pinned (`EditorPrefsService.toolbar`; `Ctrl+F1`, `⋯`, `/`); everything is also in `⋯` > Formatting. Capture is the `/` menu's Entry block.
- **The band** (`src/app/panes/pager/`, ADR-0037): open documents are one band, one per pane, in open order, shown through a fixed aperture with as many columns as fit a readable 768 px (his own *open beside*, `besideAsked` of `openFile`, adds one while every column keeps 420 px; a plugin's `split` open never does); no pin. The line between two columns drags down to 420 px on either side (`column-shares.ts`): shares of the place, one set for each number of columns, kept with the view; they never change the count, which stands still during a drag, and double-click evens the two.
  *Divide right* (`Alt+Shift++`, ADR-0156) moves a document into an **area** of its own: a second band with its own bar, columns, count and beside pair (`pane-areas.ts`; one `AreaPager` per drawn area). `PaneService.band`, `activeId`, `middlePath` and `PagerService.current()` mean the area with the caret, else the one used last; ask `areaOf(paneId)` for a given document. *Divide down* (`Alt+Shift+-`) puts it below its own area in the same column; areas stand in columns, never columns in a lower area. An area keeps 420 by 240 px; in a smaller window the one divided off last joins its origin in what is drawn (`drawn-areas.ts`), never in what is stored. A tab dropped on another row goes there, on an edge of an area (a quarter of its height or of a column's width) it divides that area (`tab-drag.service.ts`; `.landing` in `area-row.html` marks the room), and `Ctrl+Alt+Shift+arrow` moves the caret's tab the same ways (`TAB_MOVES`): tab menu and palette only, not the View menu.
  A click into a side column moves the writing, not the band; the band stops at its ends. A new document enters after the caret's; closing the active one hands over right, else left.
- **Band bar** (`src/app/tab-bar/band-bar.*`): one tab per document, equal widths; while all fit, tabs never move. The open card (content surface, X shown) is the focused column's; tabs in view get the fill. From two columns the focused column and open card carry a 1 px `--accent-muted` outline drawn only along existing edges, never a frame inside the column. `‹ ›` (and `Ctrl+Alt+←/→`) pull the band; typing stays with the marked column. The wheel over the bar scrolls tabs only. Clicking a tab in view (or reopening an open document) only moves the caret.
- A docked editor keeps a classic tab strip.

## Settings

- An editor tab (`settings://`, `Mod+,`, ADR-0010), one instance. Nav: search (the one field with a placeholder; finds settings, plugins and skills), core pages alphabetical, Plugins group (*All plugins*, then a page per plugin), About. Every page: title, description, section heads over cards; a row is name, at most one quiet description line, control at the right; on/off is a switch. Use `<app-set-card>` / `<app-set-row>` or `api.ui.settings`.
- **Every change applies as made:** no Save or Discard. Confirmations are centred modals with a diff.
