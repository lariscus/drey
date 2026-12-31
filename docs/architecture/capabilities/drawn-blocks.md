# Drawn blocks in a note

You type three backticks, `mermaid` and a few lines, move the caret away, and a diagram stands there. You click on it and the text is back. Which of the two is your note, and what happens when the text has a mistake?

## The idea

**The text is the note. A drawing only lies over it.** The editor keeps your Markdown as it is and, on screen, shows something else in the place of some lines. Saving writes the text. Search, git and every other program see the text.

**The place where you work shows its text.** When the caret or the selection touches a block, the drawing gives way to the source. An editor you are not typing in shows everything drawn.

**Drawing happens late and where it can.** A block is drawn when the editor builds its place. The libraries for diagrams and formulas are loaded at the first block that needs them, so a note without them costs nothing.

**A mistake stays visible and near.** A block that cannot be drawn says why, in its place, or shows its source. The rest of the note is drawn as before.

## Three modes

| Mode | What you see | Editing |
|---|---|---|
| Live (the default) | drawn, with the source where the caret is | yes |
| View | drawn everywhere | no |
| Source | the text only | yes |

The mode you chose is remembered on this computer. A note that is read only is shown like View. Mission Control (Crew's web page) uses the same engine, but shows no pictures of the vault and leaves PlantUML as code.

## Who takes part

```mermaid
flowchart TB
    CM["CodeMirror<br/>holds the text"] --> CO["conceal layer<br/>hides marks in a line"]
    CM --> BL["block layer<br/>replaces whole blocks"]
    BL --> TB["tables and their formulas"]
    BL --> PIC["pictures, PDF, HTML"]
    BL --> MM["MermaidWidget<br/>draws in the window"]
    BL --> MP["MapWidget<br/>list of places, and their map"]
    BL --> MT["MathWidget<br/>KaTeX in the window"]
    BL --> PW["PlantUmlWidget"]
    PW -->|request| PS["PlantUmlService<br/>window"]
    PS -->|IPC| PR["PlantUmlRenderer<br/>main process"]
    PR --> J["Java with plantuml.jar<br/>a process of its own"]
    PR <--> PC["PlantUmlCache<br/>memory and disk"]
```

| Component | Decides | Does not decide |
|---|---|---|
| conceal layer | which marks of a line, such as `**`, are hidden | anything about blocks |
| block layer (`livePreview`) | which blocks are drawn and which show their text | how a block is drawn |
| a widget, one per kind | how one block looks, and what it says when it fails | when the source comes back |
| `PlaceMapService` | whether the map of a note or an answer may load | how it is drawn |
| `PlantUmlService` | which request belongs to which widget | how the diagram is made |
| `PlantUmlRenderer` | when a Java process runs, and which requests share it | what PlantUML draws |
| `PlantUmlCache` | which finished drawings are kept | |

## When a block is drawn again

The block layer walks over the whole note and notes every table, diagram, picture, formula and HTML block. It does so again when the text changes, when the selection or the focus moves, and when the Markdown parser has got further than at the last walk. The parser gets 50 milliseconds at a time. In a long note a block further down may therefore be drawn a moment later.

A new walk does not mean a new drawing. A widget compares its source with the one before. While the source is the same, the drawn element stays. Change one character in a diagram and that diagram is drawn anew, but not its neighbours. A block that you scroll far away from is dropped from the page and drawn again when you come back.

```mermaid
stateDiagram-v2
    [*] --> Drawn
    Drawn --> Text: caret or selection touches the block
    Text --> Drawn: caret leaves, or the editor loses focus
    Drawn --> Failed: the source cannot be drawn
    Failed --> Text: move the caret there, or click on the message (not for formulas)
```

The arrows to the left and right step over a drawn block as over one character. Up and down enter a table and show its source. A drawn block has the button `</>` that brings the source back; a formula inside a line has none, there you put the caret beside it. Below the source of a picture or PDF a preview stays. Other clicks belong to the drawing: you can open a foldable HTML section or select table text without falling into the source. While you delete with Backspace next to a table, it stays in its source form, so it does not flip under your fingers.

## Tables

A table is drawn from its rows. You edit it in two ways. A click on a cell opens a field with the raw text of that cell. When you leave the field, only that cell is rewritten; the other characters of the table stay as they are. Or you move into the source and type as in any text, where Enter in a row adds an empty formatted row below.

A cell of the body that starts with `=` is a **formula**:

```
| Item | Price | Count | Sum            |
|------|-------|-------|----------------|
| Nuts | 2.50  | 4     | =Price*Count   |
| All  |       | =SUM(Count) |          |
```

The file keeps the formula. The result exists only on screen and is computed each time the table is drawn. A name means the cell of that column in the same row, and `SUM`, `AVG`, `MIN`, `MAX` and `COUNT` take a whole column. These five read the typed numbers of the column and leave formula cells, empty cells and words out, so a total does not count itself. A total over a column of formulas is therefore 0. A single cell that a formula names counts as 0 when it is empty or no number. A column can also be named by its letter, and a name with spaces stands in square brackets. Results show at most two decimals. A formula that does not work shows `#ERR`, and the tooltip says why: unknown column, not readable, division by zero, or a circle.

A column headed `ID`, `#`, `No` or `Nr` that holds only whole numbers numbers itself: a row that you add from the cell field gets the highest number plus one, written into the text. Enter in the source adds no number. Numbers are never changed afterwards.

## Formulas and Mermaid

Both are drawn in the window, by KaTeX and by Mermaid. Both run with their strict settings, so a formula or a diagram cannot bring script into the page. While the library works, the place shows a placeholder. A Mermaid diagram is drawn again when you switch between light and dark, and the old drawing stays until the new one is ready.

A mistake shows as a red box that starts with *Math:* or *Mermaid:* and carries the message of the library. A click on the box of a diagram brings back its source. A click on the box of a formula does nothing today; move the caret there. If a library itself cannot be loaded, every block of its kind shows the error until the window is loaded anew.

Nothing is stored. A diagram is drawn again in every editor that shows it.

The answer of a model in the chat is a different case. Its Mermaid blocks are drawn in a separate sandboxed page, so that a diagram a model wrote cannot fetch anything ([Conversations](conversations.md)).

## PlantUML

PlantUML is a Java program, and Drey does not ship it. You install Java and `plantuml.jar`; Drey looks in the paths from Settings, then in the usual places. A path that you set and that leads nowhere counts as not found, so a typing mistake does not silently pick another program.

```mermaid
sequenceDiagram
    participant W as PlantUmlWidget
    participant S as PlantUmlService
    participant R as PlantUmlRenderer
    participant C as PlantUmlCache
    participant J as Java
    W->>S: render(source)
    S->>R: request with an id
    R->>R: are Java and the jar there?
    R->>C: get(jar, its date, source)
    alt drawn before
        C-->>R: the picture
    else new
        R->>J: source on standard input
        J-->>R: SVG
        R->>C: keep it
    end
    R-->>W: the picture, a message, or not available
```

**The source does not leave the computer.** PlantUML runs in its sandbox mode, so a diagram can not include a file or fetch an address. The result is shown as a picture, in which nothing can run.

**There is no time limit, but there is a stop button.** A large diagram may take long, and Drey does not guess how long. At most two Java processes run at once, the rest wait. Two places that show the same diagram share one process. A diagram that nobody waits for any more, because you changed it or closed the tab, is cancelled, and its process is killed.

**Finished drawings are kept.** `PlantUmlCache` holds the 200 last used in memory and one file per diagram on disk, in `plantuml-cache` in Drey's data folder. The key is made of the source, the path of the jar and its date, so a new PlantUML draws everything anew. With the first new file of a run and then every 25th, the files beyond 500 are removed, those written longest ago first. A file that cannot be written is ignored; after a restart that diagram is drawn again. The error picture that PlantUML draws for a mistake is kept like any other; only an answer without a picture is not.

What you see when it goes wrong:

| Case | What the block shows |
|---|---|
| A mistake in the source | the error picture that PlantUML draws itself, with the line marked |
| PlantUML produced no picture | the source, and the last line of its error output or its exit code |
| Java or the jar is missing | the source and a note that the renderer is needed |
| You stopped it | the source |

A file ending in `.puml` or `.plantuml` opens in View mode and is drawn the same way (`PlantUmlView`).

## Maps

A block `map` holds one place per line: `name | latitude, longitude | group`. It is drawn as a numbered list, one colour per group, and each place opens Google Maps in the system's browser. A line that is no place is named below the list.

**The map waits for a press.** Its pictures come from OpenStreetMap, which learns the area. `PlaceMapService` gives the answer to every block:

| Where the block stands | *Show map* | *Always show maps* |
|---|---|---|
| a note that every model may read | loads the maps of this note until Drey is closed | loads them by itself |
| a note in a *Private* or *Deny* folder, or a tab without a file | the same | does not hold |
| a chat note, an answer in the chat | the same; in an answer for that one map | does not hold |

The main process says whether every model may read the note (`isOpenToModels`, over `judgeRead`), and is asked again when the workspaces change. Until it has answered, the map waits.

**Only what is seen is requested.** `MapCanvas` computes the pictures for its own size, and keeps one that failed until *Retry* or until it is out of sight. `identifyToTiles` gives requests to this host a User-Agent that names Drey. The wheel zooms only with Ctrl, so the page scrolls over a map.

Without a `PlaceMapHost`, as on the phone page, the block stays code and nothing can load.

## Pictures, PDF and HTML

A picture line is replaced by the picture, with a corner to drag its size; the size is written into the note. An embedded PDF is shown in Chromium's viewer. A reference that leads nowhere says so. [Pictures and PDF](pictures-and-pdf.md) tells how a reference is found.

A block of HTML is drawn after it has passed an allow list of tags and attributes. Scripts and styles are removed, an unknown tag is unwrapped, and a link may only use `http`, `https`, `mailto` or a jump inside the page. HTML in the middle of a line stays text.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| A drawing never changes the text | What you save must be what you wrote | *nothing* |
| The source shows where the selection touches | You must be able to edit everything you see | `block-render.spec.ts` |
| A view without focus reveals nothing | A note you only read should look finished | `editor-focus.spec.ts` |
| HTML from a note passes the allow list | A note from someone else must not run code | `sanitize-html.spec.ts` |
| No map loads before a press, and the setting never holds for a private note or a chat | The service learns the area, and with it the places | `place-map.service.spec.ts` |
| A heavy library is loaded at its first use | A note without diagrams should open fast | *nothing* |

## Where a change goes

- A new kind of drawn block: a widget in `libs/markdown-surface`, and its place in the walk of the block layer.
- What a `map` block may hold, and the arithmetic of the map: `shared/place-map`.
- Table formulas: `evaluateTable` and its grammar.
- How PlantUML is run: `PlantUmlRenderer`.
- What a printed note draws: [the export](pictures-and-pdf.md#export-as-pdf), which is a separate drawing.

## Architecture decisions

- [ADR-0009](../../09_architecture_decisions/0009-live-preview-decorations.md): drawing over the text with decorations.
- [ADR-0070](../../09_architecture_decisions/0070-extended-markdown-dialect.md): the extended Markdown, with formulas.
- [ADR-0229](../../09_architecture_decisions/0229-a-note-draws-a-map-of-places-from-openstreetmap-after-a-press.md): the map of places.
