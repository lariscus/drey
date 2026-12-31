# The main side

Part of the [plugin guide](../AUTHORING.md). `MainPluginContext` is in [`shared/plugin-api/main-plugin-api.ts`](../../shared/plugin-api/main-plugin-api.ts).

- [Which notes a plugin sees](#which-notes-a-plugin-sees)
- [Reading and writing vault files](#reading-and-writing-vault-files), [reacting to changes](#reacting-to-changes), [an index over the notes](#an-index-over-the-notes)
- [Search and tasks for others](#search-and-tasks-for-others)
- [Before the window closes](#before-the-window-closes)
- [Running a command in the terminal](#running-a-command-in-the-terminal), [leaving it to the user](#leaving-the-command-to-the-user)
- [Files outside the vaults](#files-outside-the-vaults)
- [Installing a plugin](#installing-a-plugin), [the project of a new plugin](#the-project-of-a-new-plugin)
- [Tools for programs outside](#tools-for-programs-outside)

```ts
const plugin: MainPluginModule = {
  activate(ctx) {
    ctx.save.onNoteSaved((event) => {
      if (!event.applyingAction) {
        ctx.log(`saved ${event.path}`);
      }
    });
  },
};
export default plugin;
```

Do not call the export `module`: that hides the name CommonJS needs, and the file does not load.

## Which notes a plugin sees

The user's files lie in one or more folders; the SDK calls each one a **vault**. The Files panel shows those of the open workspace: its main folder, further folders and repositories, and the **notes folder**, a folder the user has chosen for the notes of every project. `ctx.vault.listVaults()` answers exactly these, `api.vault.listVaults()` the same in the window.

**A call without `vaultId` means the active vault only.** That is the main folder of the open workspace, often a project and not the place where the notes are. A plugin about the user's notes goes through the list:

```ts
/** Every note the user sees in Files, except what lies in a Private or Deny folder. */
async function openNotes(ctx: MainPluginContext): Promise<{ vaultId: string; path: string; changed: number }[]> {
  const found: { vaultId: string; path: string; changed: number }[] = [];
  for (const { id: vaultId, exists } of await ctx.vault.listVaults()) {
    if (!exists) continue; // its drive is not connected, for example
    const changed = new Map<string, number>();
    await ctx.vault.sweepNotes({
      vaultId,
      wants: (path, stamp) => {
        changed.set(path, stamp.mtimeMs);
        return false; // true: read this note and hand its text to `take`
      },
      take: () => undefined,
    });
    for (const [path, time] of changed) {
      const verdict = await ctx.vault.judgeRead?.(path, { vaultId, mayReadPrivate: false });
      if (verdict?.closed === null) found.push({ vaultId, path, changed: time });
    }
  }
  return found;
}
```

| You want | Take from the list |
|---|---|
| everything the user sees in Files | every entry whose `exists` is true |
| the notes folder | the entry with `notes: true`. There is none when the user has chosen none: then take the active one |
| the main folder of the open workspace | the entry with `active: true` |
| only what may be written | entries whose `kind` is not `'reference'`, a read-only folder |

- **Name a note by `vaultId` and `path` together.** The same path can exist in two folders. Pass the id on to every call: `ctx.vault.read(path, { vaultId })`, `api.documents.open(path, undefined, { vaultId })`.
- A folder that lies inside another one of the list is listed on its own and left out of the outer one, so no note comes twice.
- The list changes when the user opens another workspace or changes its folders. Ask again when you need it, and draw anew on `ctx.vault.onChanged`.
- A folder that cannot be reached now, on a network drive or a disk that is unplugged, is not a deleted one. It is listed with `exists: false`, calls that read it reject, and the folders of a workspace that is not open are not listed at all. Keep what you store about its notes; forget a note only when its folder is there and the note is not.
- `ctx.vault.listAllVaults()` adds the folders of workspaces that are not open. The user does not see them in Files, so use it only for work that spans all workspaces.
- Folders whose name begins with a dot are never listed, and `sweepNotes` leaves out what Git ignores.

**Private and Deny.** The user marks folders as *Private* or *Deny* to say what a **language model** may read. No call of `ctx.vault` holds back their files from your code, and `sweepNotes` lists them too, so it is up to you. Ask `ctx.vault.judgeRead(path, { vaultId, mayReadPrivate })` for each file and leave it out unless `closed` is null:

- before its text goes to a model ([Private folders](models.md#private-folders));
- before you show its name or text where the user does not expect it, such as in a list of suggestions.

With `mayReadPrivate: false` both kinds are closed. With `true` only *Deny* is, and `private` says whether the file is *Private*.

**When a note was used.** `stamp.mtimeMs` is the last change of the file, by any program. Drey does not keep when a note was last opened. A plugin that needs it notes it down itself, from the day it is installed: in the window `api.documents.onChange` tells `active-changed` with `path` and `vaultId`, also for a note opened from Files.

## Reading and writing vault files

Paths are relative to a vault, with forward slashes. Without `vaultId` a call means the active vault, which may change between two calls. Pass the id when you mean a certain one.

| You want to | Use |
|---|---|
| change a file from the text it holds | `ctx.vault.rewrite` |
| write a file, whatever it holds | `ctx.vault.writeAnnounced` |
| ask the user about a change first | `ctx.vault.confirmWrite`, then write |
| delete | `ctx.vault.delete`: into the recycle bin where there is one |
| rename or move a note with its links | `ctx.vault.moveNote`, only on a click of the user |
| the daily note, created if needed | `ctx.vault.ensureDailyNote`; it answers the vault too, which may be the notes folder and not the active one |
| where a day's note is or would be | `ctx.vault.dailyNotePlace` |
| write an attachment | `ctx.vault.saveAsset` |

- `rewrite` is the safe one. It keeps the line ends, notices when the file changed in between and tries once more; `conflict` means that nothing was written. A read followed by a write overwrites whatever came between.
- Prefer the open tab where there is one: `openTab` gives its text and whether it is dirty. `unsavedTabs()` lists all open files with unsaved text. Ask it right before a command rewrites many files, and stop on null: nobody could answer then.
- A model that gets a note's text does not see what is proposed beside it. `ctx.vault.waitingProposals(path, { vaultId, text })` says it in a few lines, or `null`. Ask `judgeRead` for the note's comment file first, with the same reader.
- `confirmWrite` writes nothing. Set `mode: 'create'` for a new file, so that the dialog does not speak of overwriting, `mode: 'reply'` for words added to a comment thread, and `vaultId` so that the dialog names the vault.
- **A write that a model asked for** passes `insideOnly: true`: it is refused when the file would really land outside the vault, all links followed. Ask `landingRefusal` before you show the change to the user; it answers the sentence for the model. More on this in [Models and tools](models.md#private-folders).
- Some members of `ctx.vault` and `ctx.conversations` are marked optional. They are always there in Drey; the mark is for test doubles.

## Reacting to changes

- `ctx.save.onNoteSaved` runs after each save of a note in the editor. Your hook may return a new `content`, and the editor takes it over. Leave a save with `applyingAction` alone, or your own rewrite calls you again.
- `ctx.vault.onChanged` (`VaultChangeEvent`) reports writes, deletions and renames of single files, and `refresh` for the whole vault. `force` on a refresh means that the user asked for it: read everything again, also what looks unchanged.
- When **your** plugin changed files behind the app's back, with a git command for example, call `ctx.vault.announceChanges`. With paths, exactly those are indexed again and their clean tabs reload; without, the whole vault is read again and open tabs are left alone. List a moved file in `movedPaths` so that its open tab follows with its unsaved text, and also as deleted and changed. For files outside the vaults use `announceFileChanges` with absolute paths.
- `ctx.app.onMainWindowCreated` is also called for a window that is already there. A workspace switch loads the page again, so the renderer's state is gone while yours is not.

## An index over the notes

Do not list all notes and read each one. `ctx.vault.sweepNotes` lists the vault once with size and time of every note, asks you which ones you want and reads those, one at a time. Plugins that ask at the same moment share the round, so each note is read once for all.

`SweptNoteIndex` in [`shared/swept-note-index.ts`](../../shared/swept-note-index.ts) keeps the records and reads again only what changed; the indexes of tags, tasks and backlinks use it:

```ts
const index = new SweptNoteIndex<number>({
  vaultId,
  sweep: (request) => ctx.vault.sweepNotes(request),
  parse: (_path, content) => content.split(/\s+/).length,
  includes: (path) => !path.startsWith('templates/'),
});
await index.ready();
ctx.vault.onChanged((event) => {
  if (event.kind === 'refresh') {
    void index.requestRebuild({ force: event.force === true });
  }
});
```

Say in an answer when the first round is not through yet. An empty result from an index that is still being built reads like "nothing found".

The round leaves out notes that git ignores, as every search does. `listMarkdownFiles({ under })` walks a single folder and lists them too; with `searchable: true` it leaves them out, and `gaps` tells what is missing in it, such as folders that could not be read. `vault.list` builds the whole tree and is dearer.

## Search and tasks for others

The base searches the notes by section, a plugin offers the tasks (`tasks`). The host holds the provider, so nobody needs to know the plugin:

- Read the tasks with `ctx.tasks.queryProvider()`, in the renderer the sections with `search.searchSectionsPage`: it answers one page, at most 500 hits, with the totals. Ask when you need it and handle null and a rejection, for the plugin of the tasks may be off.
- Let the provider filter and sort (`TaskQueryOptions`); do not sort again.
- A second provider is refused and logged.
- A plugin that gives tags their colours registers them with `ctx.search.registerTagStyles` and calls `ctx.search.notifyChanged()` when they changed.

## Before the window closes

What happens at the end, in which order and what is waited for is described in [Drey quits](../../docs/architecture/building-blocks/plugin-host/README.md#drey-quits). For you it means:

- Save when something changes. A crash asks nobody.
- What must still be written at the end goes into `flush` of a [tab kind](documents.md#a-tab-kind-of-your-own) or into `ctx.app.registerQuitGuard`. The guard may finish a write and answer true, or ask the user with `ctx.app.ask`, and answer false to keep Drey open. A later guard can still say no, so what it does must also be right if Drey goes on.
- `deactivate` is for ending what runs. Drey waits for it, two seconds at most for all plugins together. Of `onWillQuit`, only what happens before its first `await` is certain.
- For a system dialog use `ctx.app.pickFile` and `ctx.app.ask`; hand on the window id of the `handle` call that asked, so that the dialog belongs to that window.
- `ctx.app.userRoot` is the place for data of the app that is not the user's notes. Never write notes there. Keep yours in one folder, `<userRoot>/<your id>/data`. An upgrade carries over every file in `<userRoot>/<your id>` that did not come with your package, so never ship a file under a name that you also write: the package's one wins, except for `config.json`. *Remove* deletes them all.

## Files outside the vaults

`ctx.files` (SDK 1.284) is for files the user chose that lie in no vault, such as a folder of photos. For a file of a vault use `ctx.vault` and the vault's own addresses.

```ts
ctx.ipc.handle('openFolder', async (_payload, windowId) => {
  const [folder] = await ctx.app.pickFile({ kind: 'folder', windowId });
  return folder === undefined ? null : ctx.files.show(folder).address;
});
```

- The window side appends the path below the folder, each segment through `encodeURIComponent`, and gives it to an `<img>` or a `<video>`. A video plays at once and can be sought in, whatever its size. To read the pixels of either from a canvas, set `crossOrigin = 'anonymous'` on the element first.
- An address holds until `end()`, or until the plugin or Drey ends. Never store it.
- `moveToBin` moves one file into the recycle bin. Where there is none, on a network drive for example, the file stays and `reason` says why: show it to the user. It never removes a file for good. Ask the user before you call it.

## Installing a plugin

`ctx.plugins` (SDK 1.264) hands Drey a packed plugin. Drey asks the user in a dialog of its own and installs what it read before the question.

```ts
ctx.ipc.handle('install', async (_payload, windowId) => {
  const answer = await ctx.plugins.install(zip, { windowId });
  if (answer.status === 'failed') return answer.message; // a sentence for the user
  return answer.status; // 'installed' or 'refused'
});
```

- `zip` is a full path, for example the one `npm run package` prints. Install does not raise the version: do it before you pack, so the question can say what replaces what.
- Settings and data of the plugin stay. What is installed runs from the next start.
- `ctx.plugins.installed(id)` answers `{ name, version, running, restartWaiting }`, or null when the user has not installed it. Show *Restart now* while `restartWaiting` is true, and let it call `ctx.plugins.restart()`: Drey asks about unsaved text first, and the user can still stay.
- *Refused* is an answer, not an error. Do not ask again by yourself.

### The project of a new plugin

*File → New plugin…* makes a workspace with a project in it. When `ctx.vault.onNewWorkspaceFolder` tells you of a new workspace, `origin.byNewPlugin` says whether it is one, and `.drey/plugin-project.json` in its main folder describes the project:

```json
{
  "id": "revisit",
  "name": "Revisit",
  "folder": "revisit",
  "check": "npm run check",
  "launch": "npm run try",
  "package": "npm run package",
  "linkedFolders": ["node_modules", ".drey-kit", ".drey-docs"],
  "node": "C:\\Users\\you\\AppData\\Local\\Drey\\plugin-tools\\node-v24.20.0-win-x64"
}
```

- The commands are for a shell in `folder`. `linkedFolders` is what Git ignores and a second worktree needs from the first.
- `node` is there when Drey fetched the Node, because the computer has none: put it on PATH for the commands.
- When `byNewPlugin` is false, or you read the file later, or in a workspace that was opened, it is text from a folder that may come from somebody else. Ask before you run a command from it.

## Running a command in the terminal

`ctx.terminal.commandRunner()` runs a command as a session of the Terminal plugin and hands you its output (`CommandRunner` in [`command-runner.ts`](../../shared/plugin-api/command-runner.ts)). It is null while the Terminal is off.

- **You check what is run.** Never pass on a command that the renderer sent. `plugins/tickets/main/try/try-runs.ts` takes it from the ticket itself.
- Output can arrive before `run` has answered. There is no time limit; `stop()` ends the whole process tree, and closing the window ends the run.
- The user can take the run into the Terminal panel: your renderer calls the command `terminal.takeRun` with `{ runId }`. From then on you hear `moved` and `exit`, but no more output.

Only the Terminal plugin may register a runner.

### Leaving the command to the user

To show a command that only the user may run, let your renderer put it at the prompt of a new terminal. It is not run: the user reads it there and presses Enter. This needs no main side.

```ts
const offered = api.commands.has('terminal.typeCommand'); // false: leave the button out
api.commands.run('terminal.canTypeCommand', { command, cwd, answer: (reason) => showButton(reason) });
// later, on the click
api.commands.run('terminal.typeCommand', { command, cwd });
```

- `answer` is called once, with null or with a sentence that says why it is not possible: grey the button and show the sentence. `terminal.canTypeCommand` starts nothing. `terminal.typeCommand` takes an `answer` too, but tells the user itself when something went wrong.
- `command` is one line of at most 2000 characters. A line break, a tab, a control character or one that cannot be seen is refused, never removed.
- `cwd` is an existing folder, as an absolute path, in the open workspace or in the user's home folder.
- The terminal starts with the user's default profile, so you do not know the shell. Only cmd, PowerShell, bash, zsh, fish and WSL can take a command; the check says so for another one.
- The user's own profile script can change the folder or add keys of its own. What stands at the prompt is what counts.

## Showing a planned change

If your plugin has a planned change of an architecture, the Architecture plugin draws it into the picture of the function it touches, or shows the components it names with their neighbours, with the report above and the changed page beside it. The command wakes that plugin, also when its setting is off.

```ts
if (api.commands.has('architecture.showChange')) { // false: leave the action out
  api.commands.run('architecture.showChange', { text, root, answer: (why) => why !== null && tell(why) });
}
```

- `text` is the planned change in the form of [`specs/architecture-change.md`](../../specs/architecture-change.md), at most 400,000 characters. It is read as data: nothing in it is run, and it names no folder that is read.
- `root` is the absolute path of the repository, which has to be a folder of the open workspace. Left out, it is the workspace's first repository.
- `answer` is called once: with null when the picture's view is open, else with a text that says why not, with the lines that do not keep the form. It does not wait for the code to be read.
- Nothing comes back about the picture, and confirming a change stays yours.

## Work that outlives the window

Drey has one background process, [Drey Service](../../docs/architecture/building-blocks/drey-service/README.md). A plugin puts a part into it and never starts a process of its own for lasting work. A part has two halves: `ctx.service.register` takes the one in Drey (`PluginServicePart` in [`plugin-service.ts`](../../shared/plugin-api/plugin-service.ts)) with the path of a file that exports the other one as `servicePart` (`ServicePart` in [`service-part.ts`](../../shared/plugin-api/service-part.ts)).

- Your part has the folder `parts/<id>` and settings under `part.<id>.`. `ownsHome` gives one part the folder of the service itself and keys without a prefix. It is there for files older than the parts. The home remembers the one part that has it, and any other that asks stays out of the service with an error. Leave it out.
- Every call has a limit, an action on a component (`control`) and a choice in the menu included. After it the service goes on without your answer.
- A process that you start and that outlives the service keeps its files with `keepFiles(pid, files)` of the part's context (SDK 1.240, so name it as `requires.sdk` in the manifest). `files` holds its program and every script. Ask right after its start, and again when your part meets the process at a later start of the service. An update would clean the files away otherwise. With the answer false they are not safe: end that process and do without one. It writes nothing into the folder it runs from.
- `words` on the registration says two things in your own sentences: `work(count)` in the question when Drey quits while your work runs, and `stays()` under *Settings > Drey Service* (the page is there while a plugin brings a part), what keeps the service running. Without them Drey uses its own.

**What the owner sees of it** your part says itself, from its own catalog. The service draws it in the icon's menu, the service window and *Settings > Drey Service* (`ServicePartView` in [`service-view.ts`](../../shared/plugin-api/service-view.ts)). `view()` on the running part answers with:

| Member | What it is |
|---|---|
| `rows` | each component in the order it is drawn: name, line, buttons, whether the log can be narrowed to it, and its row in the settings or none |
| `blocks` | titled lines below the components, with places, a bar and a mark where they are gauges |
| `menu` | entries of the icon's menu, with choices or a question before it is done. The service asks it, and tells `choose(entry)` the id only after a yes |
| `gone` | what stands there while the service is gone |
| `sessions` | the words around the list of sessions |
| `waiting` | how many things wait for the user: above 0 the icon's dot is amber |
| `notices` | your news (`ServiceNotice`), each shown once as a notification by its `id` |

It is asked every few seconds while somebody looks and has five seconds to answer, so do no work in it. When it takes longer or fails, your last good answer stands, and one that hangs is asked again after a minute. The service checks the answer: what is not as the contract says, over its limits (they stand in `service-view.ts`) or a component of another part is left out, and the log says so once. The state of a component, and with it the colour of its dot, comes from `components()` and not from here. All of it is optional: without `view` the components are shown by their names.

List a notice as long as it stands, the newest first, and only what no window of Drey has told: what one has shown stays out also after Drey closes, or it comes a second time. Return an empty list while there is none. Of more than three new ones at once only the three newest are shown. Without the icon next to the clock there are no notifications, nor in a Drey that was not installed. `id`, `tag` and `open` are keys and hold no words of the user. The words of `title` and `body` can be read by everyone who sees the screen, so nothing of a private note goes into them. A click opens Drey, and your plugin gets the notice's `open` in `ctx.app.onOpenRequest`. Subscribe in `activate`. After a start of Drey the page may still be loading when it comes, so keep it until your panel asks. Look the word up among what you know: any program can write one on Drey's command line.

A part with `sessions` answers `GET /status?view=window` on its own port with `ServiceSession` records. What only you know about a session goes into `title`, `tags`, `facts` and `process` in finished words.

## Tools for programs outside

Drey's own MCP server offers tools to programs the user connects. Put yours there with `mcp: true` on a [tool group](models.md#tool-groups), and the same tools serve chats too. With `chat: false` they serve the server alone. Name the tools after your plugin; the earlier of two equal names stays.
