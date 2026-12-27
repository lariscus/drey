# Pictures and PDF

You paste a screenshot into a note, open a PDF that lies beside it, and later send the note to a colleague who has no Drey. Where do the files go, what shows them, and what will the colleague see?

## The idea

**A picture or a PDF is an ordinary file in the vault, and the note only points to it.** Pasting a picture writes a file into the folder `attachments` beside the note and puts one Markdown line into the text. The note stays small and readable in any editor, and a folder of notes stays complete when you move it.

**Drey brings no viewer library of its own.** Drey runs on Chromium, the engine of a web browser. Chromium draws pictures, and its built-in PDF viewer draws PDF files. Drey adds only what is missing around them: zoom, pan and a full view for pictures. A model gets the text of a PDF by another way, the [PDF program](../building-blocks/vault-toolset/README.md#pdfprocess-the-text-of-a-pdf).

**The window never gets a file path to read from.** It asks for `drey-asset://` plus the vault and the path inside it. The main process turns that address into a file and refuses one that leaves the vault.

**The PDF export is a second drawing of the note, made for paper.** It does not photograph the editor. It builds a new web page from the note's text, lets a hidden window lay it out and prints that page.

## Who takes part

```mermaid
flowchart TB
    ED["Editor<br/>picture and PDF in a note"] --> RA["resolveAssetRef<br/>places to try"]
    TABS["ImageTab, PdfTab<br/>a file in its own tab"] --> RA
    EX["exportNoteToPdf<br/>main process"] --> RA
    ED -->|drey-asset address| PR["drey-asset handler<br/>main process"]
    TABS -->|drey-asset address| PR
    EX -->|path of the file| VM
    PR --> VM["VaultManager<br/>is the path inside the vault?"]
    IV["ImageViewer<br/>zoom and pan"] --- TABS
    LB["ImageLightbox<br/>full view"] --- IV
    EX --> HT["buildNotePdfHtml<br/>page for paper"]
    EX --> HW["hidden window<br/>lays out and prints"]
```

| Component | Decides | Does not decide |
|---|---|---|
| `resolveAssetRef` | which files a reference in a note may mean, in which order | whether one of them exists |
| the `drey-asset` handler | whether a path is served, and with which content type | what is drawn |
| `ImageViewer` | scale and position of one picture | which picture is shown |
| `ImageLightbox` | when the full view opens and closes | |
| `PdfTab` | that a PDF address is one of Drey's own | anything inside the viewer: its keys and buttons are Chromium's |
| `buildNotePdfHtml` | how the note looks on paper | where the file is saved |
| `exportNoteToPdf` | the order of the export, and when the page is ready to print | |
| `loadForPrint` | how long the page may load, and what stands for a picture that did not arrive | |

## A reference in a note

A note can name a picture in several ways, because notes come from other tools too. `resolveAssetRef` turns the reference into a list of places to try:

1. the path read from the note's own folder,
2. the path read from the top of the vault,
3. for a bare file name, the folder `attachments` beside the note and at the top of the vault.

An `<img>` in an HTML block of a note tries only the first place. A reference with `%20` and the like is also tried decoded. A path that would leave the vault is dropped from the list. An `http`, `https` or `data` address is used as it is. The editor and the PDF export use this same list, so a picture that shows on screen is looked for in the same places on export.

The window cannot ask the disk which place exists, so it tries. A picture that fails to load moves on to the next candidate, and if none loads the note shows *image not found* with the reference. For an embedded PDF the window first asks each candidate whether it is there, and shows *PDF not found* if none answers.

### Why a changed picture appears at once

A browser does not load a picture again while its address stays the same. So each address carries a counter that goes up when Drey learns that the file changed. The counters are kept in memory, start at zero with each window and are raised by `DocDiskSyncService` when the main process reports changed files. A change that nobody reports, for example by another program while the watcher is off, shows after a refresh of the vault. The counter reaches pictures only: an open PDF tab or an embedded PDF keeps the old content until it is opened again.

## Getting a file into the vault

```mermaid
sequenceDiagram
    participant Y as You
    participant P as imagePaste
    participant M as Vault layer
    participant N as Note
    Y->>P: paste or drop
    P->>N: placeholder at the caret
    P->>M: save the bytes
    M-->>P: path in attachments
    P->>N: replace the placeholder with the link
    Note over P,N: on a failure the placeholder is removed
```

What goes into the note depends on what you bring in. Pictures and PDFs can be pasted or dropped; the other rows are about dropping.

| What you bring in | What happens |
|---|---|
| A picture | A copy named after date, time and content, embedded |
| A PDF | A copy under its own name, embedded |
| A file from the Files panel | A picture or PDF is shown in place, anything else becomes a link. Nothing is copied |
| A file of another vault | Refused, because a note can only point into its own vault |
| Another file from the computer | A copy and a link. Over 100 MB, or without an extension, it is refused |
| An Office document or a mail item with Alt held | A link to the original, no copy |
| A picture from a web page | Downloaded by the main process, embedded, with its source address below |

A drop of several files takes each of them as the table says. A paste does the same when the clipboard holds a picture or a PDF; other files pasted without one are not taken.

A name that is taken gets `-2`, `-3` and so on. A download from the web follows only `http` and `https`, gives up after 15 seconds or at 25 MB, and keeps only what looks like a picture. It may reach a machine in your own network, because it is you who dragged the address in.

## Looking at a picture

A picture file opens in `ImageTab`, a PDF in `PdfTab`, both in a pane like a note. `ImageViewer` is the canvas of the image tab and of the full view: the wheel zooms towards the pointer and dragging moves. A picture opens fitted to the width, never above its own size; from there you can zoom in further. The full view opens from the magnifier on a picture or a diagram in a note, or from the image tab, and closes with Escape or a click beside the picture. Nothing about zoom is stored.

The PDF viewer is Chromium's own, in a frame. Because that viewer does not run in a sandboxed frame, Drey gives it only addresses of its own scheme. The `drey-asset` handler also states the content type `application/pdf` itself. Without that the type would come from the computer's file type list, and the viewer refuses a file that arrives under another type.

A link can name a page, as in `[[paper.pdf#page=3]]` or `[words](paper.pdf#page=3)`. The viewer reads the page only when it loads, so `PdfTab` puts the page into the address and loads a new frame for each click on such a link (`PdfPageRequests`). The page is forgotten when the tab closes, so the file starts at the beginning when you open it from Files.

## Export as PDF

You choose *Export as PDF* in the editor's `⋯` menu, on a tab, in the Files panel or as a command.

```mermaid
sequenceDiagram
    participant S as Window
    participant X as exportNoteToPdf
    participant H as buildNotePdfHtml
    participant W as Hidden window
    S->>X: note, and its unsaved text if a tab has it
    X->>H: text, pictures as file addresses
    H-->>X: one web page
    X->>S: where to save? (system dialog)
    X->>W: load the page from a temporary file
    X->>W: wait for pictures and diagrams
    W-->>X: printed A4 pages
    X->>X: write the PDF, close the window, delete the temporary file
```

**You get what you see, also unsaved text.** A note that is open in a tab is exported with the tab's text, from the Files panel too. Otherwise the saved file is exported.

**The page is made for paper.** It is always light, whatever your theme. A note without a heading gets its file name as title. A picture from a web address is fetched from the web during the export. The frontmatter is left out, task boxes become box characters, pages are numbered at the foot. A `[[link]]` stays as text, because there is nothing to jump to. An embedded PDF cannot be printed inside another, and the page says so in its place.

**Not everything is drawn.** Formulas and Mermaid diagrams are drawn, and one with a mistake prints as its source. A PlantUML block prints as its source, and a [table formula](drawn-blocks.md#tables) prints as the formula you typed, not as its result.

The libraries for diagrams and formulas are large. They are read only when a note has such a block, and then kept for the rest of the run. If reading fails, the block prints as source, and the next export reads again. In the editor, too, a library that did not load is loaded again for the next formula or diagram that is drawn.

The hidden window runs in a sandbox, and scripts and event attributes are removed from the note's HTML before. It gives the page 10 seconds to load; after that the load is stopped. A picture that has not arrived is left out, and a line in its place names it. Each diagram gets up to 20 seconds, all of them 30, and then the page is printed. Cancelling the save dialog ends the export without a file. You may save outside the vault: the dialog is yours, and nothing in a note can choose the place.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| The window addresses a file only as vault and path, and the main process checks it | A note must not be able to read any file of the computer | `vault-manager.spec.ts` |
| The editor and the export resolve references with `resolveAssetRef` | A picture must not show on screen and be missing on paper | editor: `vault-image.spec.ts`; export: *nothing* |
| A pasted file goes into `attachments` beside the note | A folder of notes stays complete when it is moved | `vault-manager.spec.ts` |

## Where a change goes

- A new way to write a reference: `shared/asset-refs.ts`.
- What a drop or a paste does: `imagePaste`.
- How the printed page looks: `shared/pdf-html.ts`.
- A new kind of block that should print as a drawing: `buildNotePdfHtml`, and the wait for it in `electron/pdf-export.ts`.

## Architecture decisions

- [ADR-0009](../../09_architecture_decisions/0009-live-preview-decorations.md): drawn content in the editor.
- [ADR-0064](../../09_architecture_decisions/0064-drawio-diagrams.md): diagrams that are picture files.
