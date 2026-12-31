# Window management

**Decision:** Drey has one main window with fixed regions. What stands in them is described by a **view**. Two services hold the layout: `DockService` holds the panels, `PaneService` holds the places of the documents. `LayoutResolver` puts the layout of a view into both. No library for docking or splitting is used.

## Introduction and goals

**Problem it solves:** the core and the plugins bring panels and documents, and the owner arranges them differently for each kind of work. The arrangement has to survive a restart, a missing plugin and a narrow window. If each feature placed itself, no one could switch, store or repair the arrangement as a whole.

The owner's tools, such as *Files* or *Search*, are **panels**. They stand in one of three **docks**: left, right or bottom. The open documents stand in the middle, in an order called the **band**. The owner can divide the middle into **areas** beside and above each other, each with a band and a tab row of its own. A **view** is a named arrangement of both. The [glossary](#glossary) lists all terms.

The arrangement has to meet these goals:

- **It comes back.** After a restart, the owner finds docks, tabs and unsaved text as they were.
- **It stands a missing part.** A plugin that is switched off or a damaged entry does not stop the window.
- **The text stays readable.** In a narrow window the side docks give way first. The document area gets narrower too, but keeps at least 360 px.
- **Plugins fit in.** A panel or a view of a plugin behaves like one of the core.

## Context and scope

This page covers the main window: its regions, its views and what is stored about them. The content of a document belongs to *Editor* and *Open documents* in the [Shell](../building-blocks/shell/README.md). The splash screen and the window of Drey Service are not covered.

| Neighbour | What passes between it and the window management |
|---|---|
| Owner | Drags, resizes, opens and closes; switches and saves views. |
| Plugins | Register panels, views and kinds of tabs. |
| Main process | Reports which edge of the window is dragged, reads files, keeps copies of unsaved text. |
| Storage of the window (`localStorage`) | Keeps the layouts and the list of open tabs. |
| AI model | Can propose a view, which the owner accepts or not. |

### What plugins can register

| Plugin calls | Result |
|---|---|
| `api.ui.registerWidget` | A panel. `WidgetRegistryService` lists it, and `DockService` gives it a place: the stored one, otherwise the default dock. |
| `api.ui.registerView` | A view. With `layout` it shows exactly the panels it names. With `preset` it says which panels have an icon in its strips and where they stand at first: those that it does not name stand in their default dock, closed, behind the `⋯` of the strip. With `frame` in the preset the view stands on the frame of *Notes*: the same widths, and the same strips where it names none of its own. With `mount` the plugin draws the whole space. |
| `api.ui.registerDocKind` | A new kind of tab, for example the browser. It can name a home view. |

## Solution strategy

- **The regions are fixed, their content is data.** A description says what stands in the docks and in the document area. Only a view that takes the whole space draws itself.
- **One owner for each kind of state.** Panels belong to `DockService`, places of documents to `PaneService`, the documents themselves to `OpenDocsStore`.
- **One way to switch the view.** `LayoutResolver` switches panels and documents together.
- **Rules about room are pure functions.** They get numbers and return numbers, so each window size can be tested without a window.
- **No library for docking or splitting.** Angular's signals carry the state, and plain mouse and pointer events carry the dragging.

## Building block view

### Level 1: the regions of the window

![The main window from top to bottom: the title bar; then rail, left dock, document area with band and bottom dock, and right dock; then the status bar](window-regions.svg)

*The regions never change places. Only their sizes and their content do.*

A plugin view can also take the **whole space** between the rail, the title bar and the status bar. `ViewSpace` then shows one element that the plugin fills. The docks and the band are hidden, not removed.

### Level 2: the components behind them

```mermaid
classDiagram
    direction TB
    class ViewService {
        views
        activeId
        switchTo(id)
        saveActive()
        revertActive()
    }
    class PluginViewRegistry {
        views
        add(entry)
    }
    class LayoutResolver {
        show(view, source)
        openDocuments(view, source)
        reset(view, source)
    }
    class SavedLayouts {
        save(view)
        differs(view)
        restore(view)
    }
    class DockService {
        layout()
        layOut(id, description)
        switchView(id)
    }
    class DocumentArea {
        show(view, columns)
    }
    class PaneService {
        areas
        band
        open(path)
        switchView(id)
        snapshot()
    }
    class PagerService {
        drawn
        current()
        divideRight()
        divideDown()
    }
    class AreaPager {
        slots
        turn(direction)
        setColumns(count)
    }
    class WidgetRegistryService {
        widgets
        registerPluginWidget(panel)
    }
    class OpenDocsStore {
        docs
        add(doc)
    }
    class SessionService {
        restore()
    }
    ViewService --> PluginViewRegistry : views of plugins
    ViewService --> LayoutResolver : asks for a layout
    SessionService --> ViewService : active view
    LayoutResolver --> SavedLayouts : saved layout
    LayoutResolver --> DockService : panels
    LayoutResolver --> PaneService : documents
    LayoutResolver --> DocumentArea : first documents
    DockService --> WidgetRegistryService : known panels
    DockService --> PaneService : pane in a dock
    DocumentArea --> PagerService : order on the band
    PagerService --> PaneService : reads and moves the band
    OpenDocsStore --> PaneService : one tab per document
    SessionService --> PaneService : stores and restores
```

*An arrow means "calls". Only the most important methods and calls are shown.*

All of them are Angular services, and each exists once in the window. They hold their state in **signals**, which are values that announce their own changes. The components that draw the window read these signals. They hold no layout of their own.

#### `ViewService`: which view is shown

`ViewService` holds the list of all views and knows which one is active. The list has a fixed order: *Notes*, the views of the plugins, the owner's own views. The view switcher, the keys `Ctrl+1` to `Ctrl+9` and plugins all use this service, so there is one way to change the view.

It also creates, renames and deletes the owner's views. *Notes* and the views of plugins cannot be renamed or deleted. When a view is deleted, its documents close, unless another view shows them too.

It does not know how a view looks. For that it asks `LayoutResolver`.

#### `LayoutResolver`: from a description to a layout

A layout has two halves, the panels and the documents, and each half has its own service. `LayoutResolver` keeps the two together. It switches `DockService` and `PaneService` to the same view in one step.

If a view has no layout yet, it finds out what the view should look like: from the code, from a plugin or from a model. It turns each of these forms into one description, has it checked, and hands it on. The other services therefore do not need to know where a layout came from.

#### `DocumentArea`: the first documents of a view

A plugin can name documents that belong to its view, for example the *Agents* view of the tickets plugin opens the tab of a crew member. `DocumentArea` opens them when the view is shown and puts them at the front of the band. If one of them cannot be opened, it writes a line to the log and goes on with the next.

#### `DockService`: the panels

`DockService` knows for each view which panel stands in which dock, in which order, how large it is, and whether it is open. It also handles what the owner does with the mouse: dragging a panel to another dock, moving the line between two panels, changing the size of a dock.

When the window is narrow, it decides which dock folds away. It stores its state itself, at every change.

It does not know what a panel contains. It takes the list of possible panels from `WidgetRegistryService`.

#### `PaneService`: the places of the documents

`PaneService` holds the areas of each view, and for each area its band, that is the order of its documents. It decides where a new document enters, which document becomes active when one is closed, and which one has the caret. It also knows which dock holds a pane.

One area is the **current** one: the area with the caret, or the one used last while the caret is in a dock. `band`, `activeId` and `middlePath` speak of it, so the status bar, the outline, the comments, the *Assistant* and the plugins have one current document.

It knows a document only by its key, not by its text. It also does not know how wide the window is. What is visible is the task of `PagerService`.

#### `PagerService` and `AreaPager`: what is visible

`PagerService` gets the measured size of the document area. It decides which areas are drawn and how large each is, and says whether an area can be divided now. Its `AreaLines` move the line between two of them. For each drawn area it has an `AreaPager` with three tasks:

- **It computes what is visible.** From the width of its area it computes how many columns fit. From this and from the active document it derives which document stands in which column (`slots`). The window draws exactly these.
- **It computes how wide each column is.** The owner drags the line between two columns. `AreaPager` turns that into shares and hands them to `PaneService` when the line is let go. During the drag the number of columns stands still.
- **It moves the band.** The arrows beside the tabs, `Ctrl+Alt+←` and `Ctrl+Alt+→` and the slider for the number of columns call it. It works out which document is active afterwards and whether the caret goes with it, and tells `PaneService`.

The two also decide which column gets the frame that shows where the owner is working, and whether there is room for comments beside the text. The band, the chosen number of columns and their widths belong to `PaneService`, because they differ from area to area and from view to view.

#### `WidgetRegistryService`: which panels exist

Every panel is registered here with its id, title, icon and default dock. *Files* and *Calendar* come from the core, all others from plugins. An id can exist only once. A plugin that uses a taken id gets an error.

The list can change while Drey runs, when a plugin is switched on or off. `DockService` watches it and adds or removes the panel.

#### `PluginViewRegistry`: which views plugins offer

This is a plain list of the views that plugins registered with a `layout` or a `mount`, in their order. `ViewService` adds them to its own list. `ViewSpace` uses it to draw the views that take the whole space. Views with a `preset` are not in this list; `ViewService` keeps them itself.

#### `SavedLayouts`: the layout to go back to

`SavedLayouts` keeps one saved layout for each view, with both halves. It reads them from `DockService` and `PaneService` and compares them with the current state. When the owner reverts a view, it writes them back. Like the docks, the saved layouts belong to one workspace.

#### `SessionService`: the state across a restart

`SessionService` watches the open documents and their places and stores them shortly after each change. At the start it opens the documents again and gives each view its places back. It also keeps text that is not saved yet, so that it survives a restart. Before a change of workspace it stores everything and can stop the change if that fails.

The docks are not part of the session. `DockService` stores them itself.

#### `OpenDocsStore`: the documents themselves

`OpenDocsStore` holds each open document once, with its text, no matter how many views show it. When a document is added, it asks `PaneService` for a tab; when it is removed, it closes the tab in all views. This separation is the reason why a view can change without a document being read again or closed.

## Runtime view

### Starting

The order matters, because each step needs the one before:

1. The window waits until `WorkspaceService` knows which workspace is open (`WorkspaceService.ready`). If the question fails, the window starts with the entries without an id. If it gets no answer, the window stays empty: no layout is read and none is written, and the main process shows the empty window 15 seconds after the page has loaded.
2. `DockService` reads the entry of this workspace and with it the view that was active last. The plugins are not loaded yet, so it does not know their panels. `SavedLayouts` reads its entry too, and `ViewService` removes the layouts of views that were deleted while another workspace was open.
3. `PluginHostService.loadAll` loads the plugins. They register panels, views and kinds of tabs, and `DockService` puts the panels into their old places.
4. `SessionService.restore` runs. It first calls `ViewService.settleStartup`: if the active view does not exist any more, *Notes* becomes active.
5. It then opens the tabs one after another and gives each view its places through `PaneService.restore` and `restoreOtherViews`.
6. `ViewService.adoptBaselines` makes the layout of the active view the saved one, if it has none.

A tab with unsaved text is never dropped. If its vault is missing, it waits for the next start.

### Switching a view

```mermaid
sequenceDiagram
    actor O as Owner
    participant V as ViewService
    participant L as LayoutResolver
    participant D as DockService
    participant P as PaneService
    participant A as DocumentArea
    participant S as SavedLayouts
    O->>V: switchTo(id)
    V->>L: show(id, source)
    opt No working layout yet, and the view has a source
        L->>D: layOut(id, description)
    end
    L->>D: switchView(id)
    L->>P: switchView(id)
    V->>L: openDocuments(id, source)
    L->>A: show(id, columns)
    A->>A: open the declared tabs that are missing
    V->>L: adopt(id)
    L->>S: save, if nothing is saved yet
```

`DockService` and `PaneService` work in the same way: they put the layout of the old view aside and load the one of the new view. The documents stay in `OpenDocsStore`, so a switch reads no file that is already open and loses no unsaved text. The same document can have a tab in several views.

A plugin's preset or description can name documents. `DocumentArea` opens those that have no tab in the view, at every switch to it, but not at the start of Drey. A tab that cannot be opened is skipped with a line in the log.

Closing a tab removes it from the active view. The document itself closes, with the question about unsaved changes, only when no other view shows it.

### Opening a document

```mermaid
sequenceDiagram
    participant C as Caller (Files, link, plugin)
    participant O as DocOpenService
    participant S as OpenDocsStore
    participant P as PaneService
    participant G as PagerService
    C->>O: openFile(path)
    alt The document is open
        O->>P: show its tab
    else It is not open
        O->>O: read the text over the bridge
        O->>S: add(document)
        S->>P: open(key)
        O->>S: close the replaced tab, if any
    end
    P-->>G: band or active document changed
    G->>G: compute the visible columns again
```

Callers use `EditorService.openFile`, which passes the call on to `DocOpenService`. A plugin can give its own kind of tab a **home view**, the view in which such tabs open. The plugin interface reports this to `HomeViewRouter`, and `ViewService` listens there. A file always opens in the view on screen.

The diagram shows a text file. An image or a PDF opens without reading the text first. A file that a plugin claims opens as the plugin's kind of tab. An Office file opens in its own program and gets no tab.

By default the new document **replaces** the tab with the caret, if that tab shows a text, an image or a PDF, has no unsaved changes and is not pinned. If it is pinned, a neighbour that meets these conditions is replaced. The setting *Open documents* can change this to a new tab each time.

#### Where the document goes

`PaneService.open` decides in this order:

1. The document already has a pane in this view: it gets the caret. The band moves only if the pane is not visible.
2. The caret is in an editor pane inside a dock: the document becomes a tab there.
3. An empty pane exists on the band: the document fills it.
4. Otherwise it gets a new pane directly after the one with the caret, and becomes the active one.

A new document therefore opens in the area that was used last, and one that is open already is shown in the area where it stands. A document asked for *beside* another opens in the area to the right, if there is one; of several above each other, in the one at the same height.

The **active** document and the one with the **caret** can differ. Each area has an active one, which determines the part of its band that is visible. A click into a side column moves only the caret, so the text does not jump away under the mouse.

#### Areas

*Divide right* and *Divide down* move the document with the caret into a new area. Areas stand in columns. *Divide down* puts the new one below its own in the same column. *Divide right* makes a new column of full height, also from a lower area. `pane-areas.ts` and `slot-edits.ts` hold what dividing, moving and closing do, `drawn-areas.ts` what fits on the screen:

- **When it is possible.** The area needs a second document, and every area must keep 420 px of width and 240 px of height, its tab row included. Otherwise the command is greyed and says why.
- **Size.** The width of a column of areas is a share of the document area, the height of an area a share of its column. Dividing down halves the height. A document that stands in the last of several columns keeps its place; any other takes half of its area.
- **Too small.** While the areas do not all fit, the one that was divided off last is drawn together with the one it came from: one tab row, with a mark on the tab where the joined area begins. Too little width joins whole columns, too little height the areas of a column. `drawnColumns` computes this from the size. The stored areas do not change, so they come back with the room.
- **Last document closed or moved away.** The area is gone, and the one it came from gets its room and the caret. While other areas stand in its column, the room stays in the column. The last area stays, empty.
- **A tab moves.** A drag shows where the tab lands and changes nothing before it is let go (`TabDragService`). Over a tab row that is a place between two tabs, over the middle of another area its row. Over an edge of an area, a quarter of its height or of a column's width, it is a new area there: left and right a column of full height, above and below in the same column. An edge without room is no target. The keys and the tab menu move the tab with the caret to the area at that side, or to a new one where none stands (`PagerService.moveTab`). The pane keeps its id, and the new editor goes on with the caret, the scroll position and the undo history of the old one (`CaretMemory`).
- **Stored.** The session keeps one row of all documents and beside it the list of areas (`AreaSnapshot`). A document that no area names goes to the first one. An area below another also names its column and its height; one without them is a column of its own. An entry that cannot be read costs a place and never a document.

#### Which documents of an area are visible

`AreaPager` computes this from four values: the width of the area, the number of its documents, the number of columns that the owner chose for it, and the number he asked for with *open beside*.

- **Number of columns.** A column needs 768 px, with 1 px between two. As many columns are shown as fit, but not more than there are documents, and not more than the owner chose. There is always at least one. The slider goes past that number, to as many columns as keep 420 px (`BESIDE_COLUMN_PX`); that count is kept for the area and shown as far as its width allows, until the slider is moved back.
- **Open beside.** When the owner asks for a document beside another (`Ctrl+Enter` in the quick switcher; not a plugin's `split` open, not a panel opened as a tab), one column more than shown is kept for this area, as long as every column keeps 420 px. Closing the document of a column, moving the slider back or having only one document left ends it. A width under 420 px per column only hides it.
- **Widths.** A width belongs to the place, not to the document. It is stored as a share of the area, with one set for each number of columns (`ColumnShares`); without a set the columns are equal. A column that would get less than 420 px is held there, and the others give. The shares do not change with the window, so its old width brings the old columns back. They never change the number of columns.
- **Position.** The active document stands in the middle column. With an even number of columns it stands left of the middle.
- **At the ends.** The aperture stops at the first and the last document, so that no column is empty. The active document then stands beside the middle.

Example with the documents A to G and three columns: if D is active, C D E are visible. If A is active, A B C are visible, and A stands on the left.

These rules are pure functions, `columnsThatFit`, `columnWidths` and `apertureSlots`, so they are tested without a window.

### Making the window narrower

The document area has priority over the side docks. `planSideWidths` decides from three values: the stored widths of both docks, the width that docks and document area share, and the edge of the window that the owner drags. The main process reports this edge (`watchResizeSide`).

1. The document area tries to keep 634 px. If the owner made the docks wide, it keeps less, but at least 360 px.
2. The dock **opposite** the dragged edge gets narrower first. If less than 260 px are left for it, it folds away. A dock that the owner made narrower than that folds when its own width no longer fits. If the edge is unknown, this is the right dock.
3. If that is not enough, the dock on the dragged side folds too.

The stored width does not change. If the window becomes wide again, the dock comes back at its old size. `DockService` adds two exceptions that depend on what happened before:

- The owner opens a dock that the rule has folded: it stays open until the window is wide enough for it anyway.
- The owner drags another edge or moves a panel while the window keeps its width: an open dock stays open, even if the rule would now fold it.

A switch of the view, *Revert view* and *Reset layout* end both exceptions, and the rule applies again.

If such a dock takes too much room, both side docks shrink until the document area has its 360 px (`fitSideWidths`).

A narrow or low window never folds the bottom dock. The dock gets lower, so that the document area keeps 200 px of height. Its panels need 260 px of width each. If there is no room for all open panels, the rightmost ones close to their icons.

All limits stand together in `CLAMP_TABLE`.

### Switching a plugin on or off

- **A plugin registers late.** `DockService` reads the stored layout before the plugins have registered their panels. It would lose the places of panels that it does not know yet. Therefore it keeps the layout as it was read (`storedActive`) and looks up the old place of each panel that arrives.
- **A plugin does not come.** It is switched off or failed to load. `UnloadedPanels` holds the place, the weight and the state of its panels, and `DockService` writes them with the layout. So the panels are back in their places when the plugin is, and *Save view* keeps them too. *Reset layout* gives these places up.
- **A plugin is switched off.** Its panels leave the docks, and their places are kept in the same way. If its view was active, *Notes* is shown. Its docks and its saved layout are kept. Its open tabs are not: they are gone after the next start.
- **An error in `mount`** is written to the log. The rest of the window goes on.

## Crosscutting concepts

### Where a view's layout comes from

A view has a **working layout**, which is what the owner sees and changes. A view that the owner makes with *Save current layout as a view* starts as a copy of the active one, with its docks and tabs. Any other view gets its first layout from one of these sources:

| Source | Used for | Behaviour on an error |
|---|---|---|
| `FRAME_LAYOUT` | *Notes*, and every view without a source of its own | None: it is part of the code. |
| `preset`, from `registerView` | View of a plugin that the owner may rearrange | An unknown panel is skipped. A size that is too small is raised. |
| `layout`, from `registerView` | View of a plugin with fixed panels | `ViewLayoutValidator` checks it as a whole. If it is refused, the view gets `FRAME_LAYOUT`, and the log gets one line. |
| Description, from a model (`ViewProposals`) | View that the owner accepted | It is checked before the view exists. If it is refused, there is no view. |

Once the working layout exists, sizes, order and open or closed panels belong to the owner. A plugin that changes its description later does not change them. There is one exception: a view with a `layout` from `registerView` contains **exactly** the panels that the plugin names now. A panel that is no longer named leaves the docks at the next switch, and a new one appears.

*Reset layout* applies the preset or the description again. The description of a model is not kept, so such a view goes back to `FRAME_LAYOUT`.

### Working and saved layout

A **saved layout** stands beside the working one. Only *Save view* changes it. When a view is shown for the first time, its layout becomes the saved one. `SavedLayouts.differs` compares both, and the title bar marks a view that differs.

- **What counts as different:** the docks, the areas, the widths of areas and columns, and which tabs stand where. Which tab is active and how many columns are shown does not count. A tab that is closed and opened again counts, because its pane gets a new internal id.
- **What *Revert view* does:** the docks, the areas and all widths go back to the saved state. Tabs opened since then are closed, with the question about unsaved changes, unless another view shows them. Tabs closed since then are **not** opened again.

### When the content of a panel is created again

A plugin fills its panel in `mount(element)`. When the content is removed, the plugin's cleanup runs, and what the panel was doing can end with it.

| Event | Panel with `tabView: true` | Any other panel |
|---|---|---|
| Closed to its icon, dock folded, zen mode | Stays | Stays, hidden |
| Switch to a view where it is in the same dock | Stays | Stays |
| Switch to a view where it is in another dock or missing | Stays | Removed; created again when it is shown |
| Moved to another dock | Stays | Created again |
| Plugin switched off | Removed | Removed |

`tabView: true` means that the panel can also stand as a tab. `PanelBodyKeeper` creates the content of such a panel once and moves the element.

### What belongs to a workspace

The list of views is one for all workspaces: names, ids and order. What a view contains belongs to the workspace: its docks, its tabs and its saved layout. So a change of the layout applies to the open workspace only.

`WorkspaceService.storageKey` is the one place that forms the key: `<key>:<id>` with a workspace, `<key>` without one. It holds on to the workspace that the first answer of the main process named, until the window loads again. Therefore a window writes only where it has read, also when the first question failed, when a change of workspace is refused or fails half way, or when the main process already names the next workspace.

A workspace can get another id while it is open: the repository it was made from brings a shared definition with an id of its own. The entries then move to the new id (`moveKept`). If there are entries under the new id already, they stay, and the window loads again and shows them.

| The owner | In the other workspaces |
|---|---|
| makes a view | The view is in the list. When it is first shown, it gets `FRAME_LAYOUT`, not the layout it was made from. |
| renames a view | The new name shows at the next start on that workspace. |
| deletes a view | At the next start on that workspace its layouts are removed. If it was active there, *Notes* is shown. Its tabs close, except those with unsaved text, which move to the view that is shown. |
| removes a workspace from the list | Nothing changes. The entries of the removed workspace stay, so it comes back as it was if it is added again. A new workspace never gets its id: the window names the ids it still keeps something of (`usedWorkspaceIds`), and the main process chooses another. |

**A workspace without a layout of its own** starts with a copy of the one under the key without an id (`startFromShared`). That is the layout of the plain vaults, and also the one that all workspaces shared before the layouts were separated. The original stays for the next workspace that needs it.

A copied saved layout keeps its docks. It keeps its tabs only if one of them is a file from a vault that no other workspace holds, because only then is it certain that the view was saved in this workspace. Otherwise the tabs are left out: compared with them, the view would look changed, and *Revert view* would close the tabs of this workspace. The view gets the tabs of this workspace as its saved ones when it is first shown.

Open tabs are not taken over, with one exception: the first workspace of a computer takes along the tabs that are open when it is made.

### What is stored, and where

A change of workspace saves the session and loads the whole window again. All of this lies in the `localStorage` of the window, except the unsaved text. Nothing of it lies in a vault.

| What | Owner | Key | Valid for |
|---|---|---|---|
| Working layout of the docks of all views, and the active view | `DockService` | `drey.dock`, with workspaces `drey.dock:<id>` | One workspace |
| Open tabs, the areas with their sizes, and the widths of the columns in all views | `SessionService` | `drey.session`, with workspaces `drey.session:<id>` | One workspace |
| Saved layouts | `SavedLayouts` | `drey.views.saved`, with workspaces `drey.views.saved:<id>` | One workspace |
| The owner's own views (name and id) | `ViewService` | `drey.views` | This computer |
| Order and hidden items of the rail | `RailService` | `drey.rail` | This computer |
| Unsaved text | `SessionService`, through the main process | Files in `session-backups/` in Drey's own folder | Until it is saved or discarded, also across starts |
| Docks folded by a narrow window | `DockService` | *not stored* | Until the view changes |
| Maximized panel, zen mode | `DockService`, `ZenService` | *not stored* | Until the window closes |

- **When it is written.** `DockService` writes on every change. `SessionService` waits 400 ms after the last change for the tabs and 700 ms for unsaved text, but at most 3 seconds.
- **If writing fails,** the layout is valid until the window closes. Drey shows no message. Unsaved text is the exception: if it cannot be stored when Drey closes or the workspace changes, Drey says so and stays open.
- **If an entry is damaged,** the result depends on the entry. `SessionService` restores every tab it can still read, keeps a copy of the damaged entry and tells the owner. The others start again without a message: with `drey.dock` the docks of all views in this workspace are lost, with `drey.views` the owner's own views.

### Rules

| Rule | Why | Held by |
|---|---|---|
| **Docks and band change the view only together, through `LayoutResolver`.** Only the start is different: there `SessionService` gives `PaneService` the stored places directly. | Otherwise the two could show different views. | *Nothing.* |
| **A document has at most one pane in a view.** | Two editors on one text would each have their own caret and undo, and compete for changes. | `pane.service.spec.ts` |
| **A refused description is not applied in part.** | The owner would get a view that nobody designed. | `layout-resolver.spec.ts` |
| **A change of the working layout does not change the saved one.** | *Revert view* must lead back to something known. | `view.service.spec.ts` |
| **A layout is written only under the key it was read from.** | Otherwise the layout of one workspace would replace that of another. | `view.service.workspaces.spec.ts`, `session.workspaces.spec.ts` |
| **A layout is written with the panels that no plugin offers now.** | Otherwise one start without a plugin would lose their places. | `dock.service.workspaces.spec.ts` |
| **The window never changes a stored dock width.** | The dock has to come back at its old size. | `dock.service.fold.spec.ts`, `dock.service.resize.spec.ts` |
| **A new component does not place itself in the window.** It registers a panel, a view or a kind of tab. | Only then can it be moved, stored and switched off. | *Nothing.* |

## Architecture decisions

| Decision | What it settles here |
|---|---|
| [ADR-0037](../../09_architecture_decisions/0037-split-view-editor-panes.md) | Documents stand on one band, not in a tree of splits. A document has one place in a view. |
| [ADR-0156](../../09_architecture_decisions/0156-the-owner-divides-the-document-area.md) (proposed) | The owner sets the widths of the columns and divides the document area into areas with their own tabs. |
| [ADR-0043](../../09_architecture_decisions/0043-session-history.md) | Open tabs and unsaved text survive a restart. |
| [ADR-0089](../../09_architecture_decisions/0089-views-saved-layouts-with-their-own-tabs.md) | A view has its own docks and tabs. It is saved only on request. |
| [ADR-0116](../../09_architecture_decisions/0116-the-workspace.md) | Each workspace has its own open tabs and its own docks. |

## Risks and technical debt

- **The main window does not remember its size and position.** It always opens with 1280 × 800.
- **`DockService` does too much.** One class of about 1,950 lines holds the state, the fold exceptions, the mouse handling and the storage.
- **Three parts of a description have no effect:** the strip above the documents (`top`), a tab that shows a difference (`diff`), and the `width` of a document column.
- **A damaged entry of the docks is overwritten** at the next change. No copy is kept, unlike for the session.

## Glossary

| Term | Meaning |
|---|---|
| **Panel** | A tool such as *Files* or *Search*. It stands in one dock; some panels can stand among the documents as a tab instead. In the code a panel is called a widget. |
| **Dock** | One of three areas that hold panels: left, right, bottom. Each has a strip with an icon for each panel of the view; the other panels wait behind its `⋯`. A bottom dock with a single panel shows no strip. |
| **Pane** | A place for documents. A pane on the band holds one document. A dock can hold one pane too, and that one can have several tabs. |
| **Area** | A part of the document area with a band and a tab row of its own. There is one until the owner divides it. |
| **Band** | The panes of an area, in one order. |
| **Aperture** | The part of the band that is visible: one or more columns side by side. |
| **View** | A named arrangement of docks and documents, for example *Notes*. One view is active at a time. |
| **Description** | A data object that says what a view contains at first: panels with sizes, and documents (`ViewLayoutDescription`). |
