# Panels, views and other surfaces

Part of the [plugin guide](../AUTHORING.md). The types are in [`shared/plugin-api/plugin-api.ts`](../../shared/plugin-api/plugin-api.ts) unless another file is named. What the surfaces should look like is in [docs/agents/ui.md](../../docs/agents/ui.md).

- [A panel](#a-panel)
- [A list with a filter](#a-list-with-a-filter)
- [A view](#a-view)
- [Rail item](#rail-item) and [status bar item](#status-bar-item)
- [Commands and menu rows](#commands-and-menu-rows)
- [Dialogs and menus](#dialogs-and-menus)
- [Buttons, rows and the empty state](#buttons-rows-and-the-empty-state)
- [Small parts: icons, states, messages, fields](#small-parts)
- [Text with formatting](#text-with-formatting)
- [Marks in the Files panel and the Outline](#marks-in-the-files-panel-and-the-outline)
- [A board](#a-board), [question and plan cards](#question-and-plan-cards), [a transcript](#a-transcript), [a terminal](#a-terminal)

## A panel

```ts
api.ui.registerWidget({
  id: 'note-tools',
  title: 'Words',
  icon: 'layers',
  defaultDock: 'right',
  defaultOpen: true,
  defaultFlex: 100,
  status: () => '12',
  mount: (body) => {
    const line = document.createElement('p');
    body.append(line);
    const off = api.documents.onChange(() => {
      line.textContent = api.documents.active()?.name ?? '';
    });
    return () => {
      off();
      line.remove();
    };
  },
});
```

A panel (`PluginWidgetContrib`) is open, or closed to an icon in the strip of its dock. Everything called `default...` and `order` counts only for a fresh layout and for *Reset layout*; after that the user's own arrangement stays. The user's layouts store the `id`, so never change it. If you must merge or rename panels, name the old ids in `aliases`.

- `mount` runs once. Its cleanup runs when the panel is unregistered, not when it is closed. The panel can be mounted while it is hidden, with no height to measure.
- So the panel keeps itself current. `api.documents.onChange` tells of the open tabs and their text, `api.vault.onChanged` of files (a change by another program arrives after *Refresh*, or at once when the user has switched watching on). `api.settings` and `api.appConfig` have no event: when your own code saved a value, draw anew yourself, from the main side with `ctx.ipc.emit`; a change of Drey's settings reaches `ctx.appConfig.onChange` in main. Nothing tells you that a day began: a panel that depends on the date looks on a timer of its own, and clears it in its cleanup.
- A side dock can be as narrow as 180 px, and less in a very small window. Let a row of buttons wrap (`flex-wrap: wrap`) and let long text shrink (`min-width: 0`). To try it, drag the edge of the dock in as far as it goes.
- `status()`, `attention()` and `tabTitle()` are read again on document and vault events. If they change for another reason, such as an answer from your main side, call `ui.refreshStatus()`.
- `status()` is shown after the title while the panel is open and in the icon's tooltip while it is closed. Keep it short.
- `attention()` draws the orange dot on the icon, only while the panel is closed.
- `headerTitle` lets you draw the title yourself. It must fit the 28 px of the header. A press on a `button` in it is a click, any other press drags the panel. `title` stays required.
- `workspaceSwitcher: true` (SDK 1.226) puts the name of the open workspace after the title, as the same switcher that Files shows. Set it when your panel shows things of one workspace only. The host draws it, asks about unsaved text and switches; there is nothing to handle, because the window starts over on the next workspace. To know which one is open, read `vault.activeWorkspace()`. In a narrow dock the name and the title are shortened (a `headerTitle` you draw is cut off), then your `headerActions` wrap, so keep these few.
- `flush: true` means the body fills the frame and scrolls by itself.
- **Bottom dock.** In the views that come with Drey the bottom dock starts folded, so the user does not see your panel until something opens it. A command of yours that needs it calls `ui.revealWidget(id)`.
- `ui.setPanelMaximized(id, true)` lets a panel of the bottom dock cover the centre column. It answers false where that is not possible. The host may undo it, for example when the panel is folded: listen with `onPanelMaximizedChange`.

**As a tab.** With `tabView: true` the header menu offers *Open as a tab*, and the panel can stand as a column beside the documents. It is in one place at a time. Your body is mounted once and the element moves, so it must work at any width from 280 px on. `headerTitle` and `headerActions` are mounted anew in each place.

## A list with a filter

`ui.createFindHeader` is the head of the Search and the Tasks panel: a field for text and tags, *Note*, *Folder* or *Workspace*, and room for icons of your own (`header.actions`). Use it when your panel lists things of the notes, so that all such panels look and work the same. You get every change with its cause, and answer with your own list.

- Call `header.show(query)` with what you keep; the header keeps nothing itself.
- `header.attachList(list)` makes the list one stop of the Tab key, with the arrow keys inside. Mark each row's button `data-find-row`, further controls of a row `data-find-part`, and the element around them `data-find-line`.
- `header.announce(text)` tells a screen reader the count, one second after the last change.
- The classes `find-list`, `find-group`, `find-group-line`, `find-group-head` and `find-foot` give groups, heads and the line at the bottom edge their look.
- `ui.openPanelMenu(anchor, rows)` opens a `⋯` menu under one of your icons.

`plugins/tasks/renderer/tasks-panel.ts` is a full example.

## A view

A view is a named arrangement of docks and tabs in the title bar's switcher. `ui.registerView` takes it in three forms: `layout`, `preset`, and `mount` for a view that draws the whole space itself. The first two put panels into docks:

| | `layout` | `preset` |
|---|---|---|
| Docks | each strip holds **exactly** the panels you name; a region you leave out has no dock | you name where panels stand at first; the user may move them, and the others stay available |
| Rail | the host adds a switcher | add a [rail item](#rail-item) yourself |
| Tabs | `documents`, in columns | `openTabs`, opened again on every visit |
| A panel nobody registered | the whole description is refused | the panel is skipped |
| Example | `sample.frame` in the sample | `sample.view` in the sample, `plugins/tickets/renderer/view-preset.ts` |

For every form:

- `setBadge` on the handle puts a dot on the view's tab.
- Put your plugin id in front of the view's id. A taken id is refused with a log line, and the handle does nothing.
- **A view's strips hold the icons of the panels it names.** Every other panel waits behind the `⋯` of its dock's strip, whose dot shows the `attention` of a panel behind it. The user changes that per view with a right-click.
- `frame: true` in a `preset` puts the view on the frame of *Notes*: the same widths, and on a side where you name no `left` or `right` the same strip. Name your own strip to put your panel first (SDK 1.288): `left: ['note-tools', 'files']`. `open` says what is open. With `folded` left out, a panel in the bottom dock waits there folded; `folded: []` opens the view with that dock standing.
- The layout is used when the view is shown for the first time and on *Reset layout*. It never overrides the user's arrangement.
- `ui.switchView`, `ui.activeViewId` and `ui.onActiveViewChange` work with any view.
- `homeView` on a tab kind names a view that opening such a tab switches to first. `stayInView: true` on `addDoc` opens it where the user is. While a session is restored, `homeView` is ignored.

`registerView` with a `layout` refuses a description it does not understand as a whole: an unknown key, a side dock under 180 px, a bottom dock under 100 px, a panel nobody registered. The view then gets the standard frame and the log says why. A single tab that cannot be opened is only skipped. `{ diff }` as a tab opens nothing yet.

A view with `mount(el, size)` (`sample.space` in the sample) is mounted the first time it shows, with the measured size. The element stays mounted, hidden, while another view is open. Return `{ resize, dispose }` to follow the size.

`ui.viewProposals` checks a layout that a model proposed and saves it as a view of the user's. It never changes an existing view. Which files the model may name in it is for you to check.

## Rail item

`ui.registerRailItem` (`RailItemSpec`) puts an icon on the left rail that opens a tab, switches to a view or runs a command. An item that makes something new says `creates: true` (SDK 1.288) and is a row in the menu of the `+` at the top; its label names only the thing (*Diagram*). An item that opens a view stands in the lower group and is pressed while the view is open; the others are actions below the `+`. The user reorders and hides items, and what does not fit moves into the `⋯` menu, actions first. The handle's `setBadge` draws the orange dot. The title bar takes no plugin buttons.

### A mark on a workspace

If something of your plugin runs in a workspace or waits there for the user, say so with `ui.reportWorkspaceStates` (SDK 1.223). The host draws a ring or an orange dot on its tile in the rail and in the list of workspaces:

```ts
api.ui.reportWorkspaceStates({
  drey: { running: '2 builds' },
  'kitchen-planner': { waiting: '1 question' },
});
```

The key is the id of the workspace, the text a short detail for the tooltip, `''` for none. If both are given, the dot is drawn and the tooltip names both. Each call replaces your last report, `{}` clears it, and it goes with your plugin. Report again after a switch of the workspace, because the window starts over.

### An item on a folder in Files

`files.setRootItem(vaultId, item)` (SDK 1.224) puts one item beside a folder's name on its row in the Files panel, like the branch of a repository; `null` takes it away, and it goes with your plugin. `open` gets the element to anchor your menu to. A second click calls it again, so close the menu then. A read-only folder shows its *Read only* tag instead.

If your plugin knows what a branch is about, say so with `files.registerBranchTitles`: it gets the folder and the root of the repository and returns titles by the name of the local branch. The git plugin shows them in its lists of branches, with a row that opens the folder the branch is checked out in.

```ts
api.files.registerBranchTitles(({ root }) => titlesByBranch(root)); // { 't/plant-the-seed': 'Plant the seed' }
```

## Status bar item

`ui.createStatusItem` (`StatusItemSpec`) returns a handle whose `update` takes only the changed fields. A higher `priority` stands further left. An item with neither text nor icon is hidden. There is no colour: the host draws a `dot`, a usage `ring` or `pips` for you. In a narrow window only the ring remains, so give such an item a `tooltip`, which is also its accessible name. If a click opens a popup, anchor it to `handle.element()` and set `expanded` while it is open.

## Commands and menu rows

`commands.register` (`PluginCommand`) puts a command into the palette and into Settings → Keyboard shortcuts. `keybinding` is only the default; if two commands want the same chord, the first keeps it. `global: true` registers the chord with the operating system: Drey comes to the front and runs the command. Take that only for something the user starts from other programs. The user may change or remove any chord: a tooltip prints `commands.shortcut(id)` (SDK 1.227), and `commands.onShortcutsChange` says when to read it again.

Rows go into the existing menus:

| Where | Call |
|---|---|
| Title bar menus, and the editor's `⋯` menu (`editor-more`) | `ui.registerMenuContributions` |
| Right-click in the editor or on an image tab | `editor.registerContextMenuItems` ([Editor](documents.md#extending-the-editor)) |
| Right-click in the Files panel | `files.registerContextMenuItems` |
| The editor's formatting strip | `editor.registerToolbarButtons` |

Callbacks that return rows run each time the menu opens and must answer at once from what you already know.

To own documents, so that only you write, move or delete them, claim them with [`routeDocuments`](documents.md#claiming-documents).

## Dialogs and menus

| For | Use |
|---|---|
| A yes or no | `ui.confirm`: true on confirm; false on Cancel, Escape or a click outside |
| Something to acknowledge | `ui.showMessage` |
| Two texts side by side | `ui.showDiff` |
| Anything else in a dialog | `ui.showModal` |
| A date or a colour | `ui.pickDate`, `ui.pickColor`. The browser's own fields open in the system's language and style |

`showModal(mount)` gives you a padded box over a dimmed page and returns the function that closes it. Style only your content; for a fixed width or no padding add a class of your own to the box and write a rule for `.plugin-modal.my-class`. A press beside the box closes it. `{ keepOpen: true }` prevents that, for a dialog that is the only place to follow and stop a run.

`{ onClose }` is called once when the dialog is gone, however it went: a press beside it, the returned function (your own Cancel and Escape call it) or the plugin being switched off. End there what must not outlive the dialog: a model call, a timer, a question that still waits for its answer.

**Menus and popovers you draw yourself.** The page of a browser tab is painted above the whole window, so your menu may lie behind it. Call `ui.holdOverlay(menu, close)` once the menu is shown: browser pages step back until the element leaves the page or is hidden, however that happens. `close` is called when the dock or tab around the menu is put away; close the menu there, or it comes back with the dock and nothing holds the pages. The host's own dialogs and `showModal` do this themselves. A plugin that shows a native view itself listens to `env.onNativeSurfaceVisibility`.

A menu opens where it was triggered and works with the keyboard.

## Buttons, rows and the empty state

Drey has classes for controls, no functions that make them: create the element and give it the class. A `<button>` without one keeps the browser's grey look and does not fit the panel.

```ts
const save = document.createElement('button');
save.type = 'button';
save.className = 'btn';
save.textContent = api.i18n.t('note-tools.save');

const copy = document.createElement('button');
copy.type = 'button';
copy.className = 'icon-btn';
copy.title = api.i18n.t('note-tools.copy');
copy.setAttribute('aria-label', copy.title);
copy.append(api.ui.icon('copy'));
```

| For | Use |
|---|---|
| a button with a text | `btn`; `btn primary` for the one main action of the surface, `btn quiet` for one that should stand back |
| a button with an icon, the usual form in a panel | `icon-btn` with `api.ui.icon(name)`, a `title` and an `aria-label`. `aria-pressed="true"` tints it, `icon-btn glyph` holds a short text such as `Aa` |
| a switch between a few forms | a `div` with `seg` around some `icon-btn` |
| nothing to show, loading, failed | `api.ui.state({ kind: 'empty', text })`, also `'loading'`, and `'failed'` with a *Retry* as its `action` |
| a line that reports a result | `status-ok` or `status-error` on its element |

Labels are sentence case. A disabled button stays in its place, and its `title` says why.

**A row** of a list is a `<button>` over the whole width, so that the keyboard reaches it, with a class of your own. Buttons for a row stand beside it, not inside it:

```css
.note-tools-row {
  display: flex;
  align-items: center;
  padding: 0 var(--space-2);
}
.note-tools-open {
  flex: 1;
  min-width: 0;
  padding: var(--space-1);
  border: 0;
  border-radius: var(--radius-control);
  background: none;
  color: var(--text-primary);
  font-size: var(--fs-text);
  text-align: left;
  cursor: pointer;
}
.note-tools-open:hover {
  background: var(--hover-bg);
}
```

Show a note by its title or its file name without `.md`, and its folder in `--text-secondary`. For a list with a search field see [A list with a filter](#a-list-with-a-filter).

## Small parts

- `ui.icon(name)` draws an icon of the app's set at 18 px. `16` is for a small arrow that opens something; any other size is ignored.
- An icon name the set does not have is no error: `ui.icon` draws an empty icon, a panel shows the first letter of its title in its strip. The names are the keys of `ICONS` in `src/app/icons/icon.ts`.
- `ui.state` is the one look for *empty*, *loading* and *failed*. `ui.toast` says that a step is done, with *Undo* as its action where it can be undone; `kind: 'error'` for a refusal or a failure. There is one toast at a time, and it goes by itself, so nothing the user must decide belongs in it.
- `ui.notify` is a message of the operating system, for something that needs the user while they look elsewhere. A repeated `tag` replaces the earlier one, and `silent` leaves out the sound.
- Set only `title` for a tooltip; the app draws it. A shortcut in brackets at its end, `(Ctrl+B)`, is dimmed.
- `ui.createTagField` is the tag field with chips and completion, with `freeText` also a search field for text and tags.
- `dictation` is the operating system's. Show a microphone only while `dictation.available`. On a click, **focus your field first**, then call `dictation.start()`: Windows types into whatever has the focus.

## Text with formatting

`ui.createMarkdownView` (`MarkdownViewOptions`) gives you the app's own Markdown editor as an element: `live`, `source` or `view`, with links, tags and pictures as in a note. With `compact` it is a text field of a few lines in which Enter submits. `toolbar: true` hands you the formatting toolbar as a second element that you place yourself; do not build one. `ui.highlightCode` colours code outside an editor; it answers null for a language it does not know.

## Marks in the Files panel and the Outline

`ui.setFileDecorations(vaultId, list)` colours rows of the Files panel and puts a letter on them. Send the whole list every time; it replaces your earlier one, `null` clears it. A folder shows the strongest tone below it, also for a file that no longer exists. `plugins/git/` is the example.

`ui.setSectionStates(vaultId, path, states)` puts chips beside the headings of a document in the Outline, by heading text and occurrence. It also replaces your earlier list as a whole. When two plugins mark the same section, the later one wins.

Both are cleared when your plugin is switched off.

## A board

Never build lanes yourself: `ui.createBoard` ([`board.ts`](../../shared/plugin-api/board.ts), [ADR-0134](../../docs/09_architecture_decisions/0134-one-board-component-for-every-board.md)) already folds, filters, sorts, scrolls and drags, and remembers it.

```ts
interface Item extends BoardCard {
  readonly title: string;
}
const board = api.ui.createBoard<Item>({
  id: 'note-tools.board',
  label: 'Notes to do',
  renderCard: (card) => {
    const node = document.createElement('div');
    node.textContent = card.title;
    return node;
  },
  onDrop: ({ key, to }) => move(key, to),
});
body.append(board.element);
board.update([
  {
    id: 'todo',
    name: 'To do',
    cards: [{ key: 'a', filterText: 'Plan', title: 'Plan', drag: { lanes: ['done'] } }],
    sorts: [
      { id: 'mine', label: 'Hand order' },
      { id: 'title', label: 'Title', compare: (a, b) => a.title.localeCompare(b.title) },
    ],
    reorder: true,
  },
  { id: 'done', name: 'Done', cards: [] },
]);
```

- Call `update` with all lanes every time. While a lane's `id` stays, so do its filter text and its scroll position.
- The `id` of the board is the key under which folds and sorts are stored.
- A card moves only to the lanes in `drag.lanes`. Within a lane it can be reordered only while the lane shows a sort without `compare`, and only inside its `drag.group`.
- An empty lane stands folded until the user opens it, unless `foldedWhenEmpty` is false.
- The board changes nothing by itself: `onDrop` tells you, and your next `update` shows it.

## Question and plan cards

`ui.createQuestionCard` and `ui.createPlanCard` draw the one card for a question to the user and the one card for a plan with parts. The views and answers are in [`shared/cards/`](../../shared/cards/). In a chat you rarely call them: a card with `question` is drawn for you ([Cards](conversations.md#cards)).

**Question.** The recommended option comes first, nothing is chosen in advance, and there is always a field for an own answer. These rules are the card's. An answer holds indices into **your** `options`, not into the order on screen. With `onSend` the card has its own *Send*: return a promise to rest it meanwhile; `false` or a rejection keeps the card open. Without `onSend`, collect `onChange` from several cards and send them together. `update` keeps what the user typed while the question is the same.

**A question that waits.** `ui.createDecisionCard` draws the same thing as a page of its own: what it is about, what happens without an answer, a reason for each option. Its form is `DecisionAsk`. Read what the asker wrote into a `DecisionDraft`, check it with `askFaultsOf` and give all faults back at once ([ADR-0148](../../docs/09_architecture_decisions/0148-a-question-that-waits-is-checked-by-code.md)). Show an incomplete question after two returns with `incomplete`: it can be answered too. A pick and the words of the user go together. The card has no *Send*; it gives you `onChange`, `onSend` (Enter in the field) and `pick(n)` for the number keys.

**A change of the architecture.** `ui.createChangeReport` draws a planned change ([format](../../specs/architecture-change.md)) for somebody who confirms it: why, which sentences about the architecture become false or are missing, what is new, changed and gone, who else is affected, the decisions, and each changed page with its changes marked or as it reads afterwards. Findings stand at the entry they are about.

```ts
const change = checkChange(parseChange(text), { unread: 'there is no reader for this code' }, pageOf, allPages);
const report = api.ui.createChangeReport(
  { key: planId, change },
  { onConfirm: (key, anyway) => confirm(key, anyway), onSendBack: (key, words) => sendBack(key, words) },
);
host.append(report.element);
report.update({ key: planId, change, outcome: { kind: 'confirmed', by: 'Kim', at: new Date().toISOString() } });
```

- `pageOf` answers with the text of a page, and `allPages` names every architecture page of the project. Without `allPages` the report says of a sentence that is said to be missing only that this was not checked. The sentences stand under *Why* (`change.asks`, SDK 1.235).
- Without facts of the code the report says *Not checked*, never that all is well. `notAffected` is the caller's: leave it out when nobody has checked it. An entry of `change.affected` with `may: true` is drawn as *may use* (SDK 1.233), and calls in `change.unsure` are named instead of *Nobody*.
- An action without a callback is greyed with its reason; `closed` gives a reason of your own. No callback at all makes a report to read.
- With a third argument `{ list, part }` the report takes comments (SDK 1.236): a button at every part and every changed passage. See [Comments](documents.md#comments-and-suggested-changes). `createChangedPage` takes the same as its second.
- Every callback gets the `key` of the report that was on screen when the user pressed; `onConfirm` then gets `true` when something contradicts and the user confirms anyway. A callback that answers `false` or fails is shown as failed. After a success *Confirm* and *Send back* rest until your next `update`; what was decided comes back in its `outcome`.
- A verdict `fits` is drawn as one line only when nothing speaks against it: no decision that changes or is new, and no finding heavier than a note. Everything else is the whole report.
- On a ground other than the content surface, set `--cr-bg`: the head of an open page stays in view while the text scrolls below it.
- To show the pages beside the report, give `onShowPlace` (SDK 1.233). The report then lists no pages, and a click on a name hands you the names to look for. `ui.createChangedPage({ page, isPlanned: true })` draws one of `change.pages`, and its `goTo(names)` marks the place. Its switch and arrows stand above the page; `takeTools()` hands them to you for a row of your own. With `isPlanned: false` it draws any page as it is, from `comparePage(path, text, text)`.
- Beside `onShowPlace` the report has all points that do not fit on top. `onShowLine` gives each its line of the plan, `onOpenFile` opens a decision or somebody affected, and `onShowFunction` one of `alsoServes`. `inPicture` and `otherUsers` are numbers the report names.

**Plan.** You give the parts in order with their `state`; the card makes the counts, the grouping and *Accept all*. A callback you leave out draws no control. `below(key)` adds an element of yours under a part and is asked at every draw. `accepting` or `setBusy(true)` rests the card while you work.

## A transcript

A conversation in the chat panel is drawn by the base; you hand it messages ([Conversations](conversations.md)). For a run or an old chat in a panel or tab of your own, use `ui.createTranscript` ([`transcript.ts`](../../shared/plugin-api/transcript.ts)) and never your own. `update` takes the whole list, and an entry keeps its place and its fold by its `key`. A `custom` entry is drawn again only when its `version` changes.

- In the `chat` look, thinking and steps of a turn fold into one line before its answer (*Thought for 9s · 4 steps*). A `tool` entry joins with `step: true`, a `fold` with `steps: true`; without it the row stands alone. While the turn runs, a `notice` with `tone: 'working'` becomes that line, and its `since` starts the clock.
- A tool in the state `locked` was refused, not broken: put the reason a reader needs into `result`.

## A terminal

For output with ANSI colours or a shell, ask for a terminal instead of bundling one ([`terminal.ts`](../../shared/plugin-api/terminal.ts)). It has the app's theme, font and contrast.

```ts
const term = await api.ui.terminal.create(host, { scrollback: 5000 });
term.onData((keys) => void api.backend.invoke('write', keys));
api.backend.on('data', (chunk) => term.write(String(chunk), () => void api.backend.invoke('ack')));
new ResizeObserver(() => term.fit()).observe(host);
```

- Call `fit()` after the element changed its size. It answers the new grid and fires `onResize`; tell the process.
- The callback of `write` runs when the text was processed. Confirm there, so that a fast program does not flood the window.
- `onPaste` is asked before a text from the clipboard goes to the program, with whether the program takes it as one block (`bracketed`). `onClipboardWrite` is asked when a program wants to write to the clipboard; without it nothing is written.
- `onFind` tells you of `Ctrl+F`. `searchNext` and `searchPrevious` mark the hits, `onSearchResults` tells how many there are, a moment later in a long text, `clearSearch` takes the marks away.
- `Ctrl+C` copies while something is selected, `Ctrl+V` pastes. Nearly every other chord goes to the program; keep one for yourself with `onChord`.
- `setConpty(build)` must be called when the output comes from Windows' ConPTY.
- To run a command in the user's visible terminal instead, see [Running a command](main.md#running-a-command-in-the-terminal).
