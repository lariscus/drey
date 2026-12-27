# Diagrams

Diagrams puts the editor of draw.io, a diagram program, into a tab of Drey and writes what is drawn back into a file of the vault. It is a block of its own because it brings a large foreign web application that can be switched off or left out of a build. Without it, the handling of that application and of its file formats would be mixed into the core.

This page opens the block *Diagrams* of [Drey](../../../README.md#5-building-block-view), inside [Plugins](../README.md#the-plugins).

## Context and scope

### Responsibility

**It is responsible for**

- the diagram files: `.drawio.svg` and `.drawio.png`, pictures that carry the diagram, and the plain `.drawio`,
- the tab with the draw.io editor, and saving what is drawn there without a save button,
- the ways in: opening a file, *Edit diagram* on an embedded picture, *Insert diagram*, `/diagram` and *New diagram*,
- turning a Mermaid block of a note into a diagram,
- drawing the picture of a diagram that a model changed,
- the setting for the picture format of new diagrams (SVG by default, or PNG).

**It is not responsible for**

- drawing: draw.io's own editor does that,
- showing a diagram in a note: the file is a picture, and the editor of the [Shell](../../shell/README.md) embeds it like any picture,
- reading and writing files: the [vault layer](../../vault-layer/README.md),
- diagrams written as text in a note, such as Mermaid: the core draws them,
- reading a diagram for a model and carrying out its changes: the [vault toolset](../../vault-toolset/README.md).

If the plugin is switched off, the pictures open as pictures and a `.drawio` file as text. The button at a Mermaid block and the tools for drawings are then gone. The tools are also missing in a build without the editor.

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| A tab kind for diagrams | Shell | Edit a diagram beside the notes |
| A file opener for the three endings | Core, when a file is opened | A diagram opens in the editor, not as a picture or text |
| `DrawingEngine` | Vault toolset | Make a diagram from Mermaid text, draw the picture of a changed one |
| `MermaidAction`, a button at a drawn Mermaid block | Editor | *Edit as draw.io drawing* |
| Commands, menu rows, a rail button, a formatting button, a `/` menu entry and a settings page | Shell and editor | Create and edit diagrams |

**Uses**

| Neighbour | What for |
|---|---|
| [Plugin SDK](../../plugin-host/README.md) | Vault files as text and bytes, change news, caret insert, tabs |
| [Plugin host](../../plugin-host/README.md) | The `plugin://` address that delivers the editor's pages |
| draw.io editor | Drawing, and rendering the picture, over messages between frame and tab |

## Building block view

![The ways in open a diagram tab; the tab runs an EmbedSession that talks to the draw.io editor in a frame and reads and writes the diagram file](parts.svg)

*Everything the user sees runs in the window; `DrawingMaker` belongs to the main part. The core does the work with files.*

### The ways in

This part decides which file is meant, or where a new one goes. A new diagram is a file named after the date and time in the folder `attachments` beside the open note, or in `attachments` at the root of the vault without a note. *New diagram* only creates the file and puts nothing into a note. It also registers the tab kind, the file opener and the settings page, and adds `/diagram` to the editor's menu (`diagramSlashExtension`). *Edit diagram* finds the file from the picture or from the line in the text.

### `DiagramTab` and `DiagramTabs`: the tab

`DiagramTab` reads the file, decides whether it can be edited, and says why not: the editor is not in this build, the file is missing or cannot be read right now, or the picture holds no diagram. It builds the frame, passes messages between frame and session, and watches the vault for changes of the file. The editor runs only while the tab is in front, so leaving the tab takes it down. What is not written by then stays with `DiagramTabs`, the list of all diagram tabs. That list goes on writing, hands the content to the next tab of the same diagram, and answers when the window asks before it closes. It does not write over a file that has changed since: the content then goes into a new file beside it (`DiagramStore`), and a message names it. The editor takes the app's theme when it loads, so a switch loads it anew, except for a diagram edited in this tab: that one keeps its theme until it is opened again, because its undo steps would go.

### `EmbedSession`: when to save

It holds the rules of saving: when to ask the editor for a picture, when to write, and whether to load a changed file. It knows neither frame nor file nor clock, so its rules are tested without them. [Editing a diagram](capabilities/editing-a-diagram.md) shows the flow and its limits.

### `DrawingMaker`: a diagram without a tab

`DrawingMaker` turns Mermaid text into a diagram and draws the picture of a changed one. It does one job at a time, each with a time limit, and offers itself to the core as `DrawingEngine`. The job runs in a hidden window (`drawInWindow`): the same draw.io editor on a page of the plugin, without Node and without access to files, in a session that delivers only the files of this plugin and ends every other request. Connections the session is not asked about (WebRTC) go to a proxy that does not exist. Web addresses of fonts are taken out of the finished picture. draw.io makes a senseless box from a Mermaid text with a mistake and reports nothing. So the page lets Mermaid check the text first and passes on what Mermaid says. `MermaidToDrawing` is the button: it asks for the diagram, writes it beside the note under a free name, puts the picture in the place of the block as one step, and opens the tab. If the block was changed meanwhile, the note stays as it is.

### `diagramXmlOf` and `pictureWithDiagram`: the diagram inside a picture

These functions know the three formats. The first takes the diagram description out of a picture, the second puts a new one in without redrawing it. Others beside them recognize a diagram by its ending and make the empty diagram of a new file. A picture without a description is refused, so that a photo with an unlucky name is never overwritten.

### The draw.io editor

This is draw.io's web application, about 2,800 files, shown in a frame from the address of the plugin. It does all drawing. The plugin asks it to start in its offline mode, and the parts this mode never loads are left out. A version and a checksum in `drawio-version.json` pin which release is built.

### `fetch-drawio.mjs`: how the editor gets into a build

This script downloads the pinned release once per machine into a shared cache, checks it and copies it into the build. Only the command `npm run fetch:drawio` and the packaging commands download; an ordinary build copies from the cache. With an empty cache the build stops and names the command, unless it is told to build without the editor. A new draw.io version is changed here.

## Runtime view

### A new diagram from a note

```mermaid
sequenceDiagram
    participant W as Ways in
    participant F as Diagram file functions
    participant C as Vault (core)
    participant N as Open note (core)
    participant T as DiagramTab
    W->>F: empty diagram in the chosen format
    W->>C: write the file, announce the change
    W->>N: insert the picture line at the caret
    W->>N: wait until the line has arrived
    W->>T: open the tab
    T->>C: read the file
```

The line is in the note before the tab opens, because the tab may take the place of the note. If the file cannot be written, a message says so and nothing else happens. If you show another note while the file is made, the line still goes into the note you started in, at the place from then (`embed-spot.ts`). If that note was closed or changed meanwhile, no note is changed, and a message gives you the line. If the `/` menu's typed word is gone by then, the file is made and opened but not embedded. The new file shows a dashed placeholder, so that the picture can be seen and clicked in the note.

A change, a tab that closes and a file that changes underneath are shown in [Editing a diagram](capabilities/editing-a-diagram.md#the-flow).

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| The diagram | Its file in the vault | It gets no local version. A change by the Assistant keeps the version before it in the comments file beside the diagram, until the owner settles it. Otherwise only a copy or git brings it back |
| Format of new diagrams | The plugin's settings | SVG |
| The editor | Shared cache on the machine, and the plugin's folder in Drey, never in a vault | Fetch it again |
| A change not yet written | Memory of the window, also after the tab has closed | Tried again every five seconds. Lost only if the owner quits without it, or if Drey ends without the question, for example in a crash |

### Rules

##### INV-DRAW-01 The diagram lives only in its file

The file is the diagram. The plugin keeps no copy, no list and no second file. A file with a picture ending is always a valid picture that contains the diagram.

**Why:** With the drawing in a store of the plugin, notes on another computer would show pictures that nobody could edit any more.

**How:** The tab writes the whole file each time. A picture without a diagram inside is refused and never overwritten.

**Today:** A diagram is not a note. It gets no local version, and there is no question before a conflict: if another program writes the file while its tab is open, the tab wins.

**Held by:** `drawio.spec.ts` (a new file can be read back, the rest of a picture stays unchanged, a PNG stays valid, a picture without a diagram is not accepted).

##### INV-DRAW-02 The editor opens no connection

The editor shall load nothing from the network, whatever its version does, and the tab shall listen only to its own editor.

**Why:** A diagram of a network or a company would leave the computer without anybody having decided it.

**Today:** It rests on draw.io's own offline switch, on leaving out the connectors to cloud services, and on sending the diagram only to a page of the plugin. The core delivers the pages of a plugin with a policy that allows no address outside the plugin's folder (`buildPluginPagePolicy`), so a new draw.io version that ignored its offline mode would be stopped too. The hidden window has the same policy, and its session ends every request that is not for a file of the plugin and leads every other connection nowhere.

**Held by:** `drawio.spec.ts` checks that the address contains the offline switch, `diagram-tab.spec.ts` that the diagram goes only to the plugin's own page. `/e2e/drawing.spec.ts` that the hidden window asks for nothing outside the plugin. `content-security-policy.spec.ts` that the policy names no address outside the plugin. *No test checks that messages of another frame are ignored.*

The rules of the saving flow are on [Editing a diagram](capabilities/editing-a-diagram.md#rules-for-changes).

| Rule | Why | Held by |
|---|---|---|
| Never download during a build. | A build must not reach the network by surprise. | `fetch-drawio-lib.spec.mjs` |

## Architecture decisions

**The editor ships with Drey and is started offline in a frame.** Drawings can then be edited without a network and without a further cloud service. The price is about 55 MB in the installer, a manual version update, and keys that belong to draw.io while the frame has the focus. ([ADR-0064](../../../../09_architecture_decisions/0064-drawio-diagrams.md))

**A diagram file is a picture that carries the diagram.** A note embeds it like any picture, every other program shows it, and no new viewer was needed. The price is that the plugin must keep picture and description in one file, although only the editor can draw the picture. ([ADR-0064](../../../../09_architecture_decisions/0064-drawio-diagrams.md))

**The tab saves by itself.** A plugin tab has no unsaved state, and adding one would have been a larger change to the SDK. The price is that the plugin itself has to keep a change that could not be written, and that Drey has to ask the plugin before the window closes. ([ADR-0064](../../../../09_architecture_decisions/0064-drawio-diagrams.md))

**A build never downloads.** Building must not reach the network by surprise, and one cache per version serves all working copies. The price is a manual step on a new machine and after a version change. ([ADR-0064](../../../../09_architecture_decisions/0064-drawio-diagrams.md))

**A model changes a diagram by names, and the plugin only draws.** Which box is meant and what stays untouched is decided in the core, for all three formats alike; the plugin draws the picture, because only the editor can. The price is a hidden window with the whole editor in it. ([ADR-0184](../../../../09_architecture_decisions/0184-the-assistant-changes-drawings-by-names.md)) `⚠ proposed`

## Risks and technical debt

- **An unwritten change has no copy on the disk.** While a file stays locked, the change is only in the window's memory. A crash loses it.
- A diagram tab does not follow a rename of its file.
- Drey converts Mermaid with a function inside draw.io that is no promised interface. A new draw.io version can change it; `/e2e/drawing.spec.ts` notices.
