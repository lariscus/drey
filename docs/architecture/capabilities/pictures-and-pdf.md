# Pictures and PDF

You paste a screenshot into a note, open a PDF that lies beside it, and later send the note to a colleague who has no Drey. Where do the files go, what shows them, and what will the colleague see?

## The idea

**A picture or a PDF is an ordinary file in the vault, and the note only points to it.** Pasting a picture writes a file into the folder `attachments` beside the note and puts one Markdown line into the text. The note stays small and readable in any editor, and a folder of notes stays complete when you move it.

**Drey brings no viewer library of its own.** Drey runs on Chromium, the engine of a web browser. Chromium draws pictures, and its built-in PDF viewer draws PDF files. Drey adds only what is missing around them: zoom, pan and a full view for pictures. A model gets the text of a PDF, and the pictures of its pages, by other ways: the text by the [PDF program](../building-blocks/vault-toolset/README.md#fileprocess-the-text-of-a-pdf-a-word-or-an-excel-file), the pages [as below](#the-pages-of-a-scan).

**The window never gets a file path to read from.** It asks for `drey-asset://` plus the vault and the path inside it. The main process turns that address into a file and refuses one that leaves the vault. A plugin can have the same done for a folder outside the vaults that the user chose (`ShownFolders`). That folder stands under a random name in the address, so no note can name a file in it. A video is asked for in parts, so it plays at once and can be sought in, whatever its size.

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
| the `drey-asset` handler | whether a path is served, which part of the file, and with which content type | what is drawn |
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

## A model looks at a picture

You ask the Assistant what the harbour cost, and the invoice is a photo. The model finds the file and calls the tool `vault_look`. Three things have to be right before anything leaves the computer: you allowed the folder, the model can see, and the picture says nothing you did not mean to send.

```mermaid
sequenceDiagram
    participant L as The model's call
    participant T as vaultLook
    participant S as ModelSight
    participant D as PictureDesk
    participant W as Hidden window
    L->>T: vault_look, path of the photo
    T->>T: Private, Deny, Never read, links
    T->>S: does this model see?
    S-->>T: known, or found out with four digits
    T->>D: the file
    D->>W: draw it anew, at most 1568 points
    W-->>D: a JPEG, the window closes
    D-->>L: goes out with the next round
```

**The rules come first.** They are those of `vault_read`, by the same `ToolScope`: a picture in a *Private* folder goes only to a trusted connection and binds the conversation, and one from a folder with text from others marks it.

**A model that sees nothing would guess.** No connection says reliably whether its model sees. So `ModelSight` shows each model once a picture with four digits and nothing of yours, and asks for them. Who reads them right sees; who does not is asked a second time with new digits. The answer is kept in `model-sight.json` beside the settings, a no for a week. For a model on this computer it holds only until the next start, because another model may then stand under the same name. An endpoint that refused the picture is also asked again after the next start. If the question itself fails, for example because the service is busy, nothing is sent and the model hears why.

**The file itself never goes out.** `PictureDesk` opens a window that is never shown, for this one file. It is sandboxed, has no bridge and reaches no address: every request but its own files is refused, and what does not pass that check, such as WebRTC, runs into a proxy that does not exist. The page in it decodes the file, turns it as the camera says and draws it smaller. What comes out is a new JPEG, without the place, the camera and everything else the file said of itself. A window that takes longer than 20 seconds or more than 1.5 GB of memory is closed. How large a picture is, Drey reads from the first bytes of the file: above 50 MB or 64 million points it is not opened, because a small file can unpack to gigabytes.

**The picture rides in one answer.** `runToolLoop` puts it behind the results of its round, and it goes along until the answer is done. `LookRoom` counts: four pictures in a round, 16 in an answer. Pictures that were [cleared](conversations/what-the-model-remembers.md#when-it-gets-too-long) no longer count. A look beyond that is refused in plain words, so that the model answers with what it has. The chat note keeps the words and a line with the hash of the picture, not the picture. The window asks for it by that line under `drey-asset://`. `LookedPictures` has the last 24 in memory and makes an older one again from its file. If the hash is another one then, the file was changed, and nothing is shown.

### The pages of a scan

A scan is a PDF without text: `vault_read` finds nothing and says that `vault_look` shows the pages. The model asks for up to four of them. The same hidden window then loads PDF.js, draws each page on white and gives back one JPEG for each. PDF.js, its worker, the decoders for the formats scanners use, the character tables for Japanese, Chinese and Korean and two symbol fonts lie beside the page of the window and are loaded only for a PDF. The decoders are WebAssembly, so the policy of this one window allows it; code made from text stays forbidden. A script inside a PDF does not run.

**A page is whole, or it is not sent.** PDF.js draws on when a font, a character table or a picture cannot be read, and leaves an empty place that looks like paper. So the page of the window listens to what the worker reports and gives such a page back as a failure. The pages before it are shown, and the model hears which page could not be.

The answer to the model names the pages it did not see, and tells it to say so and to ask before it goes on. The line in the chat note holds one hash for each page and the pages they are, so that a page can be drawn again from the file.

What you attach takes the same way: pictures through `ctx.llm.picturesFor`, and, for a model without tools, the first pages of a scan through `ctx.llm.pagesFor`. A message carries 84 pictures at most: Anthropic takes 100 in one request, and the tools may add 16. A model with tools gets only the line that names the scan and looks at the pages itself.

A scan from a web address is not looked at: its file is not in a vault.

### A picture of a web page

You ask for the evening photo of a page under *Monday* of your plan. The model has opened the page with `web_fetch`; now it calls `web_picture` to look at the photo, and `vault_insert_picture` to offer it to you.

```mermaid
sequenceDiagram
    participant L as The model's calls
    participant W as WebPictures
    participant D as PictureDesk
    participant I as insertPicture
    participant Y as You
    L->>W: web_picture, page and picture
    W->>W: does an opened page show it?
    W->>D: the file, by the rules for sites
    D-->>W: a copy for the note, a smaller one for the model
    L->>I: vault_insert_picture, note, heading, caption
    I->>W: the copy, and does the page say this author?
    I->>Y: the card: picture, source, place
    Y-->>I: Insert
    I->>I: save the copy, write the lines into the note
```

**Only a picture of an opened page is fetched.** `OpenedPages` keeps, for each conversation, what the last 20 pages show and say, under every address that led to them. An address that stands on none of them is refused before anything goes out, so a model cannot hide words of your notes in one. The addresses on a page are for the page to choose; after one of your own tabs was read, `AssistantToolbox` therefore asks you as it does for a linked page.

**The copy is drawn by Drey.** The hidden window gives back a picture of at most 2,560 points: a PNG where the file was a PNG or a GIF, else a JPEG. `WebPictures` holds the last 12. The model gets a smaller one made from the copy, so what it saw is what you get. A model that sees nothing can still offer the picture, for you see it on the card.

**The card shows what is written, and the press is the only question.** `insertPicture` waits through `askForPicture`; after your press it asks again whether folder and site are still open and finds the place in the note again, because you may have typed. The picture is one step you can take back.

**No other image of the web gets into a note by the Assistant.** A note would else ask that server every time it is opened. `linkedPictures` (`shared/drawn-pictures/`) asks what the text before loads and what the text after loads. It reads both by the editor's grammar and renders the same pieces as Live Preview: each table, each HTML region, and the note as a whole. A picture that is new becomes a plain link, then the question is asked again, and what still loads something new is refused with a reason for the model. A Mermaid diagram has no link to become: one that would load something new is refused. `commit` asks it for every note, `skill_draft` for a skill, the *Insert* button for an answer you put into a note, `SuggestionsService.suggest` for a suggestion of a plugin, and `ChangeSteps.accept` for the part of a suggestion you accept.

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

**Not everything is drawn.** Formulas and Mermaid diagrams are drawn, and one with a mistake prints as its source. A `map` block prints the map where it stands on screen if it is shown there, and the list of its places otherwise. A PlantUML block prints as its source, and a [table formula](drawn-blocks.md#tables) prints as the formula you typed, not as its result.

The libraries for diagrams and formulas are large. They are read only when a note has such a block, and then kept for the rest of the run. If reading fails, the block prints as source, and the next export reads again. In the editor, too, a library that did not load is loaded again for the next formula or diagram that is drawn.

The hidden window runs in a sandbox, and scripts and event attributes are removed from the note's HTML before. It gives the page 10 seconds to load; after that the load is stopped. A picture that has not arrived is left out, and a line in its place names it. Each diagram gets up to 20 seconds, all of them 30, and then the page is printed. Cancelling the save dialog ends the export without a file. You may save outside the vault: the dialog is yours, and nothing in a note can choose the place.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| The window addresses a file only as vault and path, and the main process checks it | A note must not be able to read any file of the computer | `vault-manager.spec.ts` |
| The editor and the export resolve references with `resolveAssetRef` | A picture must not show on screen and be missing on paper | editor: `vault-image.spec.ts`; export: *nothing* |
| The Assistant and *Recognize text* send a picture of the vault only through `PictureDesk` and after `ModelSight` | The place of a photo would leave with it, and a blind model would guess. | `look.spec.ts`, `model-sight.spec.ts`, `assistant-pictures.spec.ts`, `ocr-gate.spec.ts` |
| A picture of the web comes into a note only from an opened page and by the press on its card | A page could make the model fetch or write what you did not ask for | `web-pictures.spec.ts`, `insert-picture.spec.ts`, `assistant-web-picture.spec.ts` |
| Nothing the Assistant writes makes a note load something new from the web | The address could carry words of your notes, and opening the note would send it | `remote-pictures.spec.ts`, `linked-pictures.spec.ts` |
| A pasted file goes into `attachments` beside the note | A folder of notes stays complete when it is moved | `vault-manager.spec.ts` |

## Where a change goes

- A new way to write a reference: `shared/asset-refs.ts`.
- What a drop or a paste does: `imagePaste`.
- How the printed page looks: `shared/pdf-html.ts`.
- What a model is shown, and how large: `electron/pictures/` and its page `apps/picture-desk`.
- Which picture of a page is fetched: `electron/web-tabs/web-pictures.ts`; what stands under it in the note: `shared/vault-tools/picture-line.ts`.
- What a note loads from the web, and what becomes of it in a text of the Assistant: `shared/drawn-pictures/`.
- A new kind of block that should print as a drawing: `buildNotePdfHtml`, and the wait for it in `electron/pdf-export.ts`.

## Architecture decisions

- [ADR-0009](../../09_architecture_decisions/0009-live-preview-decorations.md): drawn content in the editor.
- `⚠ proposed` [ADR-0186](../../09_architecture_decisions/0186-the-assistant-may-send-a-model-a-picture.md): a model is sent a picture, drawn anew by a window of its own.
- `⚠ proposed` [ADR-0190](../../09_architecture_decisions/0190-a-picture-of-the-web-goes-into-a-note-as-a-copy-drey-draws.md): a picture of the web goes into a note as a copy, by your press.
- [ADR-0064](../../09_architecture_decisions/0064-drawio-diagrams.md): diagrams that are picture files.
