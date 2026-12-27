# Documents, editor, links and comments

Part of the [plugin guide](../AUTHORING.md). The types are in [`shared/plugin-api/plugin-api.ts`](../../shared/plugin-api/plugin-api.ts) unless another file is named.

- [Which document](#which-document), [changing an open document](#changing-an-open-document), [opening a tab](#opening-a-tab)
- [A tab kind of your own](#a-tab-kind-of-your-own), [opening files by their name](#opening-files-by-their-name)
- [Claiming documents](#claiming-documents)
- [Extending the editor](#extending-the-editor), [the line above a document](#the-line-above-a-document), [frontmatter](#frontmatter)
- [Links](#links)
- [Comments and suggested changes](#comments-and-suggested-changes)
- [Handing a document over](#handing-a-document-over), [taking a note about an element of a web page](#taking-a-note-about-an-element-of-a-web-page)

## Which document

A tab is named by its path: relative to the vault for a file, or the key of a tab kind (`sample-clock://1`). The same path can exist in two vaults, so take the `vaultId` along.

- `documents.active()` is the document with the caret. Use it for everything that acts where the user types.
- `documents.focus()` is the middle document of the columns on screen. It differs while the user writes in a side column. Use it for a panel or a chat that follows what the user looks at.
- `documents.onChange` (`DocumentChangeEvent`) reports the active and the focus document, the text, the dirty mark, the selection and the list of tabs. Text and selection come a moment after the last key, not for each one.
- `active().selection` is null when nothing is selected, as in the `selection-changed` event. Where the caret stands is in `active().caret`, which is null when no editor has the focus.

## Changing an open document

| You want to | Use |
|---|---|
| put text at the caret | `documents.insertAtCursor` |
| replace the text of a tab as if typed | `documents.setBuffer` |
| have the user agree to a rewrite first | `documents.requestRewrite` |
| propose changes the user accepts one by one | [`comments.suggest`](#comments-and-suggested-changes) |
| open text that is not a file yet | `documents.openScratch` |

- `insertAtCursor` arrives with the editor's next render. Wait until the text is there before you open a tab that may take the editor's place.
- `requestRewrite` answers `written`, `declined` or `not-written`. The last one means that the user agreed, but the tab was closed or holds another text by then. Nothing was changed, so keep what you had, for example in a scratch tab.
- Write a file that is open through its tab, not beside it. In the main side, `ctx.vault.openTab` tells you whether it is open and dirty.

## Opening a tab

`documents.open` opens a vault file, `openFile` a file outside every vault that a plugin [claims](#claiming-documents), `addDoc` a tab of a kind of yours.

- `split` puts the tab right after the document with the caret, as its neighbour in the row of columns. `'right'` and `'down'` mean the same. With two or more columns on screen, that document stays the active one, and a tab that was already open moves there. With one column, the new tab becomes the active one.
- `beside` names an open tab to stand next to, instead of the one with the caret.
- These are wishes, not commands: where no neighbour is possible, the tab opens plainly. A file that a plugin's opener takes ignores them.
- `viewMode: 'view'` opens the reading view. It counts only for a tab that is not open yet.

## A tab kind of your own

```ts
api.ui.registerDocKind({
  kind: 'note-tools-report',
  icon: 'layers',
  serialize: () => null,
  restore: (path) => api.documents.addDoc('note-tools-report', path, 'Report'),
  mount: (el, path) => {
    el.textContent = `Report ${path}`;
    return () => el.replaceChildren();
  },
});
api.commands.register({
  id: 'note-tools.report',
  label: 'Open word report',
  run: () => api.documents.addDoc('note-tools-report', 'note-tools-report://today', 'Report'),
});
```

- The key must not look like a vault path; a scheme of your own is safe. `addDoc` with an open key only shows the tab, and it throws while the kind is not registered.
- After a restart the host calls `restore` with what `serialize` gave. It must add the tab again with `addDoc`.
- `favicon` and `statusText` are read again on document events and whenever your main side pushes an event.
- **There is no dirty mark for your tabs.** A tab that edits something saves by itself, shortly after a change and when it is unmounted, and gives `flush()`: it writes what still waits in all tabs of the kind and answers how many could not. The host calls it before the window closes and before a workspace switch, waits a few seconds, and asks the user if the number is above zero. The tabs must stay usable. `plugins/drawio/renderer/embed-session.ts` shows the pattern.
- Give such a kind `settle` too (SDK 1.253). A tool of the Assistant or of another program is about to change the file it names: write what waits of it, and answer true only if the file then holds everything your tabs show. On false, on a throw or after 15 seconds the tool changes nothing.
- A text the user typed and has to save himself, such as a field with a *Save* button, goes into `api.drafts` (SDK 1.262) at each change: `keep(key, text)`. `read(key)` gives it back when you draw the field again, also after a quit, a reload, a crash or a workspace switch. Call `drop(key)` once it is saved or given up, or it comes back. Nobody is asked and your `flush` has nothing to do for it. The key is yours; put the vault, the path and the field into it. If the field can change on disk meanwhile, keep the value it was typed over in the text too, and let your save compare. A draft lies as plain text where Drey keeps the unsaved text of notes, so what a model read in a *Private* folder does not belong there.
- What your window part holds ends with a workspace switch, your main part goes on. `ui.registerLeaveGuard` is called before: hand over what goes on, or, if something would really be lost, ask the user and answer false to stay.
- Pass `file` to `addDoc` when the tab shows a vault file, so that its comments are found. Other plugins read it as `file` of the open document (SDK 1.253).

## Opening files by their name

`documents.registerFileOpener` (`FileOpenerContrib`) opens files with certain endings in your plugin. The longest matching ending wins over all plugins and over the app's own: `.drawio.svg` beats `.svg`. `matches` can leave single files to the next one; it must be cheap. In `open`, add a tab of your kind whose key holds vault and path. If `open` throws, the file opens in the app's own way.

Without your plugin the files open as they always did. Prefer a format that is still readable then.

Read and write such a file with `vault.readBinary` and `vault.writeBinary`. `vault.saveAsset` is for a new attachment beside a note, under a name the host picks, or yours with `name` (SDK 1.253); a file that is there already is never overwritten. A write is silent; `announce: true` also refreshes the file tree and pictures of the file. Do not announce frequent writes, because each one reloads the tree.

## Claiming documents

A plugin that writes certain files through an engine of its own claims them in the main side with `ctx.vault.routeDocuments` (`DocumentRoute` in [`main-plugin-api.ts`](../../shared/plugin-api/main-plugin-api.ts)). `plugins/tickets/main/documents/ticket-documents.ts` is the example.

- `closedToTools` (SDK 1.222) closes a document or folder to tools without claiming it: the vault tools of the Assistant and of programs on the MCP server, and a plugin's `insideOnly` writes, neither change, move nor delete it. The owner's own saves stay as they are. It is asked for the path as named and for the place a link lands on, with the path on disk; answer true also for a folder whose move or deletion would take a closed file along. A throw closes.
- `owns` is asked at every change and must answer at once. From then on the editor's save goes to your `save`, and every other write, move or delete of the file is refused, also from tools.
- `save` answers the text as stored, or `conflict` with the stored text, which opens the app's merge view. A thrown error is shown to the user.
- `title` names documents on screen whose file name says nothing. It is asked for every document, not only yours.
- `ownsFile` with `saveFile` does the same for files outside every vault. Only a claimed file can be opened with `documents.openFile`.
- One route per plugin; a second call replaces the first.

**Read-only files.** `readOnlyFile` marks a claimed file outside the vaults as something the user only looks at, for example a file a worker changed. The app then opens it with any extension, as text up to 5 MB, and refuses to save it, whatever your `saveFile` does. It does not open a file on the read deny list, a hard link, or a link that changed since it was checked. Its content never joins a chat. Name the folder the claim is held to in `readOnlyRoot`. Claim only what the user asked to see, and drop the claim when it no longer holds.

A whole vault whose history your plugin keeps is marked with `ctx.vault.markManaged`: it stays visible in Source control, but nothing there changes it.

## Extending the editor

There is one editor, and your extension lives in it. Build it from `api.editor.cm`, with types from `@codemirror/*`:

```ts
api.editor.registerExtension('document', (context) =>
  api.editor.cm.view.EditorView.updateListener.of((update) => {
    if (update.docChanged) {
      count(context.path(), update.state.doc.length);
    }
  }),
);
```

`'document'` is the note editor, `'composer'` the input of a chat, `'both'` is both. `context.path()` and the others are functions because one editor shows many documents. Ask them each time.

**Formatting strip** (`ToolbarButtonContrib`). A button is a row of the strip's *Insert* menu, or with `placement: 'bar'` an icon of its own; ask for that only for something used many times a day. The strip is hidden until the user pins it, and its buttons are then rows of the `⋯` menu, so yours can always be reached. A button acts on the active document. With `popover` it opens a box: the host places and closes it, you fill it, call `close()` when done and make it work with the keyboard. `plugins/drawio/` registers buttons.

**Right-click** (`editor.registerContextMenuItems`). `group: 'selection'` is for an action on the selected text; `group: 'document'` puts the row into the editor's `⋯` menu instead. The target's `docPath` is the exact name of the clicked tab and may contain its vault: read `path` and `vaultId` from `documents.get(docPath)` and never take it apart.

## The line above a document

`editor.setMetaBarItem(vaultId, path, item)` puts one line and its buttons above a document (`MetaBarItem`): a text, a state, a link, and at most one primary button. The host draws it; all texts are keys of your catalog. Each plugin has one line per document, and null takes it away. An action that exists but is not possible now gets a `disabledKey` that says why. While the edit lock holds, the button rests.

## Frontmatter

`editor.registerFrontmatterView` replaces the folded frontmatter of the documents you accept in `matches` with an element of yours. The first match wins; if `render` throws, the plain form appears.

- Change the frontmatter with one `view.dispatch` over its whole block, never by writing the file. Undo, saving and the merge view then stay intact.
- The element is drawn anew when the block's text changes. Apply a text field on Enter or when it is left, or it loses the focus while the user types.
- Space it with `padding`, not `margin`: the editor measures without the margin, and the lines below would shift.
- When something `matches` depends on changes, register the view again; open editors then look again.

## Links

`api.links` holds the grammar of links and where they lead: `parseInline` splits a text, `resolve` says what a click opens, `hint` whether a target exists and how it is called, `open` follows it. If you draw links yourself, draw them again on `links.onChange`.

`links.registerTarget` makes `[[name]]` open something of yours, a ticket for example. `claim` is asked for every link that no note or file answers, so keep it cheap. Register again when your targets change, for that redraws the links on screen. With `found: false` the name stays yours although there is nothing to open: the link looks missing, no note is created, and `open` can say why.

`links.openExternal` opens a web address in the system's browser. It is the only way out of the app from your renderer and takes nothing but `http:` and `https:`.

## Comments and suggested changes

Comments are stored beside the note ([ADR-0113](../../docs/09_architecture_decisions/0113-comments-and-suggestions-as-mrsf-sidecars.md)). Never read or write that file; use `api.comments`.

**Suggest.** `comments.suggest({ vaultId, path, after, author, why })` compares your text with the note as its tab shows it and stores the difference as one suggested change with a reason, in as many places as it needs. The note stays as it is until the user accepts. The answer holds the number of `places` and, when the change was not taken, `refused` with its reason, for example because it meets the open change of another author. `places: 0` without a refusal means that there was no difference or that the note cannot carry comments. `openChanges` counts what is open; `acceptOpenChanges` accepts all of it in the open tab.

**Answer the user's comments.** `comments.registerReviser` gets one `CommentReviseRequest` when the user sends the collected comments of a note. `send.threadIds` are the threads that wait for an answer, `send.rejected` the changes the user turned down since the last time. Answer in each thread with the comment tools of a model call, and return a `CommentAnswer`, so that the user sees the work and can stop it. Words that reached no thread are put into the first one without an answer. One plugin answers, the first registered; it is the Assistant.

**Review.** `comments.registerReviewProfiles` adds choices to a document's *Review* menu.

**A document of your own.** Something you draw that is no note can take comments too (SDK 1.236, [ADR-0163](../../docs/09_architecture_decisions/0163-a-plugin-registers-a-document-that-takes-comments.md)). You keep the threads and decide what sending means. The [sample plugin](../sample/) has a whole one: `main/plan-comments.ts` and `renderer/plan-page.ts`.

In the main side, register your documents, so the comment tools of the Assistant and of the MCP server find them:

```ts
ctx.comments.registerDocuments({
  list: async () => [{ id: 'winter', title: 'Winter plan', folder: 'C:/work/maps' }],
  read: async (id) => ({ id, title: 'Winter plan', folder: 'C:/work/maps', texts, threads }),
  add: async (id, comment) => ({ kept: true, thread: await keep(id, comment) }),
  reply: async (id, thread, message) => ({ kept: true, thread: await answer(id, thread, message) }),
  resolve: async (id, thread, resolved, by) => ({ kept: false, reason: 'This plan is closed.' }),
});
```

- `folder` decides who may read the document. With `null`, or a folder of no open workspace, no program gets it.
- `list` comes first: a document that is not in it is not read, and `read` is asked only once the folder was judged.
- Every call has ten seconds. The last argument is a signal that ends then, or when the caller gives up. After that keep nothing any more and settle the call: until you do, no program can write to that document, or only after your plugin was loaded again. An error, a late answer or one in another form closes that call alone.
- A program never reads your `reason` or the text of an error, only that the document did not take the comment. Both stand in Drey's log.
- Hand over all threads. Drey leaves out the messages of the owner without `sent: true`.
- What a program writes comes with `by: 'program'`, set by Drey. Keep it, and do not count it as the owner's.
- `texts` are the words a program may quote. Hand over what you draw: the raw Markdown of a view, `ChangeReportHandle.texts()` of a report.

In the window, put the cards beside what you draw:

```ts
const list = api.ui.createCommentList({ threads, drafts, onAdd, onReply, onResolve, onRemove, onDrafts });
const report = api.ui.createChangeReport(view, {}, { list, part: 'change' });
const text = api.ui.createMarkdownView({ content, mode: 'view', comments: { list, part: 'steps', heading: 'Steps' } });
content.append(report.element, text.element);
host.append(list.page(content));
```

- `part` is the key of a text. It must be the same in every version, or the comment loses its place. A report adds its own parts: `change/why`, `change/new`, `change/page:docs/a.md`.
- A target can carry `occurrence`: which one it is where the same words stand in the part more than once. Keep it with the thread and hand it back, or the mark goes to the first one.
- `onAdd` answers with the id of the new thread, `onReply` and `onResolve` with `true`. `null`, `false` or a rejection keeps the words in the field and tells the user. Words typed while you keep the ones before stay as well, without those that were kept.
- Call `update` with all threads after each change. The open card and the words begun stay, also when you draw the page anew with the same list. Store `onDrafts` if they shall outlive the window.
- A thread's `lines` stand under it, for example that the passage changed. A thread whose passage is gone stands at its part as *Detached*.
- `start()` opens the field for the whole document, `reveal(thread)` brings a passage on screen.

## Handing a document over

*Hand over* means: this document describes work, let somebody do it. The plugin that knows somebody registers `editor.registerHandOver(provider, extras)`; the Crew does. Everybody else asks: `editor.handOverAction` for a document, `editor.handOverOrder` for a plain sentence.

- The provider answers an action, a refusal in one sentence, or null when the document is not its business. Without a provider's answer, the primary button of the [line above the document](#the-line-above-a-document) counts.
- An action's `run` can answer a `HandOverOutcome`. The conversation panel opens what its `ref` names, or draws it as a card that keeps itself current; the provider's `extras` do both.
- Ask `editor.takesOrders()` before you offer an order: it says whether somebody is there to do it now. A provider answers it from its present setup.
- `extras.workAnswer` is the sentence a chat of the Assistant answers when the user asks for work that only your own places do. Say where it is done, or what is missing. Without it the Assistant offers no such request.

## Taking a note about an element of a web page

In a browser tab the owner points at an element of a page and writes what should change. A plugin that does such work takes the note (SDK 1.228):

```ts
api.elementNotes.registerReceiver({
  id: 'my-plugin.change',
  label: api.i18n.t('myplugin.note.receiver'), // he reads it after "Send to"
  receive: async (note) => {
    const order = await makeOrder(note.words, api.elementNotes.asText(note), note.picture);
    return order === null ? { taken: false, reason: api.i18n.t('myplugin.note.no_project') } : { taken: true };
  },
});
```

- One plugin can register several receivers, for example one for a small change and one for a ticket. While nobody registers, the Browser shows no button for pointing.
- `note.words` are his. `note.foreign` is text of the page and `note.foreignSource` names that page. Never put a field of it before a model as it is: `asText` gives the description between marks, with the sentence that it is data. Hand `foreignSource` to your model call as text from others (`vaultToolsForeign`).
- `note.foreign.source` holds hints at the place in the code, often none. The page can make them up: check that a file lies in the project before you open it.
- `note.foreign.page.address` has `*` in place of every parameter value, so it does not always open the same page again.
- `note.picture` is a PNG with form fields painted over, or null.
- `note.id` stays the same when the user sends the same words again, which he can do after a minute without an answer. Keep the ids you have taken: for one of them do nothing and answer `taken: true`. If the first attempt is still running, answer with its result.
- Answer when the note is safe with you, not when the work is done. With `taken: false` his text stays in the box and he reads your reason.
