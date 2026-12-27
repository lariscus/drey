# Editing a diagram

You move a box. How does that get into the file, although only the editor can draw the picture, and what happens if you close the tab at that moment or somebody else changes the file?

## The idea

A diagram tab has no save button. It saves by itself, like a sheet of paper.

With a text that would be simple. Here is the difficulty: the file is a picture, and the plugin cannot draw one. It gets the new description of the diagram at once, "the box is now here", but for the picture it must ask the editor. The editor answers a little later. In between you may have moved the box again, or closed the tab. And when the tab is closed, there is no editor left to answer.

Two decisions solve this:

- **Ask at once, write late.** After each change the plugin asks for the picture immediately. Only the writing waits, until you have been quiet for a second. So when you close the tab, the newest picture is usually there already.
- **The diagram matters more than the picture.** If the picture is still missing at the end, the plugin takes the last one and puts the new description into it. The note then shows the old position of the box. But the drawing itself is saved, and the picture is right again after the next change.

## Who takes part

| Component | Decides | Does not decide |
|---|---|---|
| `DiagramTab` | reads the file, checks whether it can be edited, builds the frame, watches the file | when to save |
| `DiagramTabs` | what happens to content that a closed tab could not write, and in which order several tabs of one diagram are filled | what is written |
| `EmbedSession` | when to ask for a picture, when to write, whether to load again. It knows neither frame nor file nor clock, so its rules can be tested without them | |
| draw.io editor | the drawing, the picture | |
| `diagramXmlOf`, `pictureWithDiagram` | take the description out of a picture, put another one in | |
| Core | writes the file, tells everybody that it changed, gives the pictures in open notes a new address | |

## The flow

### From the file to the editor

**1.** The tab asks whether the editor is there. If an earlier tab of the same diagram still has something to write, it waits for that. If that write fails, it takes over the content and writes it itself. Otherwise it reads the file. If the file is there but cannot be read, because a sync program holds it for example, the tab says so and offers **Retry**.

**2.** `diagramXmlOf` takes out the description. In an SVG it is an attribute of the first element (`content`), in a PNG a block of text named `mxfile`. If there is none, the tab says that this picture holds no diagram, and ends there.

**3.** The frame loads the editor. When it reports that it is ready, it gets the description. Whatever it says before it has loaded the diagram does not count as a change. If the file changes in this time, the new content is kept and loaded right after.

For a **new diagram** the order is: write an empty diagram, put it into the note, open the tab. The tab may take the place of the note, so the note has to have its line before. The empty diagram has a small dashed picture, so that you see and can click it in the note.

### A change

```mermaid
sequenceDiagram
    actor Y as You
    participant E as draw.io editor
    participant S as EmbedSession
    participant C as Core
    participant N as Open note
    Y->>E: move the box
    E->>S: autosave, with the new description
    S->>E: export: give me the picture
    Y->>E: move it again
    E->>S: autosave
    S->>S: one export is out, note "once more"
    E-->>S: the first picture
    S->>E: export once more
    E-->>S: the second picture
    S->>S: wait until 1 second is quiet
    S->>C: write the file
    C->>N: this picture has changed
    N->>N: load it under a new address
```

*Only one export is out at a time. Changes in between lead to one more, not to a queue.*

A plain `.drawio` file is easier: the description is the whole file, and no picture is asked for.

Writes are done one after another. A slow one can never overwrite a newer one. The browser keeps pictures it has loaded, so the note uses a new address after each change. Otherwise it would go on showing the old picture.

If the editor answers without a usable picture, the plugin puts the new description into the last picture it has. An empty file has none, so there it uses the placeholder of a new diagram. The drawing is saved in both cases.

### The tab closes, or the file changes

```mermaid
flowchart TB
    X["The tab closes"] --> Q{"Is a picture<br/>still missing?"}
    Q -->|no| W["Write what is waiting"]
    Q -->|yes| M["Put the new description<br/>into the last picture,<br/>write that"]
    W -->|"the write fails"| A["Try again, or hand it<br/>to the next tab"]
    M -->|"the write fails"| A
    O["Something in a vault changed"] --> R{"Can the file<br/>be read?"}
    R -->|"it is gone"| G["'Diagram not found':<br/>never write again"]
    R -->|"not right now"| K
    R -->|yes| D{"Another diagram, and<br/>nothing of yours waiting?"}
    D -->|yes| L["Load it into the editor"]
    D -->|no| K["Keep what you have"]
```

*Switching to another tab counts as closing: the core (`PluginDocHost`) takes the editor down and builds it again later.*

**Your own work wins.** If somebody else writes the file while you have an unwritten change, for example a sync program, you keep yours, and it overwrites the file a second later. There is no question as with notes. A change counts as unwritten until the core has confirmed the write. `EmbedSession` also counts your changes and its writes: if the count has moved while the file was being read, what was read is older than your drawing and is dropped.

**A write that fails is tried again** every five seconds, and the tab says so until it has worked. This goes on after you close the tab, and a message tells you once. If the file has changed by then, a closed tab does not write over it: your drawing goes into a new file beside it, and a message names that file. If you open the diagram again, the new tab shows your unsaved change, not the older file.

**When you quit or switch the workspace**, the window (`UnsavedTabsService`) asks every diagram first to write what is waiting (`flush` of the tab kind). It gives each kind five seconds. If something is still unwritten then, the workspace is not switched. At the exit the question about unsaved documents counts it, and you decide.

**A deleted or renamed file is not written again.** The tab would otherwise bring back a file you have just removed. A file counts as gone only if the system says that it does not exist and the vault itself can still be listed. A drive that is away is no deletion.

**When the Assistant changes a diagram**, Drey first asks the tab to write what it holds (`settle` of the tab kind, which waits up to eight seconds for a picture that is on its way), and asks again right before its own write. If something of yours cannot be written, nothing is changed and the Assistant tells you. Then Drey writes the file, and the tab follows as with any other change. You can compare and undo that. This belongs to [Comments and suggested changes](../../../../capabilities/comments.md).

### You switch the theme

The editor takes light or dark only when it loads. So `followTheme` watches the page, and after a switch the frame is loaded anew with the diagram that is shown. That would cost you the undo steps, and a label you are just typing. So it does not happen

- while the frame has the focus. When the window gets the focus back, the question is asked again;
- while something is on its way into the file. After the write it is asked again;
- once you have changed the diagram in this tab. The editor then keeps its look until the tab is opened again.

`EmbedSession.restart` answers for the last two.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **Never write a picture without the newest description in it**, also when the tab closes. | The picture can be drawn again, your work cannot. | `drawio.spec.ts` |
| **One export at a time.** | With each stroke another picture would be drawn, and an old one could come last. | `drawio.spec.ts` |
| **Load the file again only if nothing of yours is waiting.** | Your last strokes would vanish before your eyes. | `drawio.spec.ts`, `diagram-saving.spec.ts` |
| **Give up waiting content only when its write has worked.** | A file held for a moment would cost the change. | `drawio.spec.ts`, `diagram-saving.spec.ts` |
| **Fill the tabs of one diagram one after the other.** | The second would read the file before the first has written, and later write the old diagram over the new one. | `diagram-saving.spec.ts` |
| **Load the frame anew for a theme only if nothing was changed in this tab.** | Your undo steps would go with the old frame. | `diagram-tab.spec.ts` |
| **A closed tab never writes over a file that has changed since.** | You no longer see the drawing, so nobody would notice what was lost. | `diagram-saving.spec.ts` |
| **After "file gone" write nothing.** | See above. | `drawio.spec.ts`, `diagram-saving.spec.ts` |
| **Listen only to the tab's own frame, and send only to the plugin's own page** ([INV-DRAW-02](../README.md#inv-draw-02-the-editor-opens-no-connection)). | Another page could write into your file or read your diagram. | `diagram-tab.spec.ts` for sending. *No test for listening.* |
| **Write with `announce`.** | Notes would go on showing the old picture. | `/e2e/drawio.spec.ts` |

## Where a change goes

**A new version of draw.io:** change version and checksum in `drawio-version.json`, fetch it, and look at the list of what is left out in `scripts/fetch-drawio.mjs`. The end-to-end test notices when the editor asks for a file that is missing. It does not notice a new attempt to reach the outside; the policy of the page stops it.

**Another format:** `DIAGRAM_SUFFIX`, with a function that reads the description out and one that puts it in. Without the second, a tab that closes too early loses the last change.

**When or how often a failed write is tried again:** `RETRY_MS` and `writePending` in `EmbedSession`. What happens to the content of a closed tab is decided in `DiagramTabs`.

## Architecture decisions

- [Draw.io comes with Drey, and the file is a picture](../../../../../09_architecture_decisions/0064-drawio-diagrams.md)
