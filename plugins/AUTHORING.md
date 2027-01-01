# Writing a Drey plugin

This guide is for a person or an agent who writes or changes a plugin. It says what the types cannot say: how the parts work together, who decides, what the user sees, and where the traps are. The members themselves and their details are in the types under [`shared/plugin-api/`](../shared/plugin-api/), which are the contract; the guide points to them by name.

Look up one thing and read only that section. If you have never written a plugin, start with the [tutorial](TUTORIAL.md).

| You want to | Read |
|---|---|
| lay out the folder, build, write the manifest, know the version | [Folder and build](#folder-and-build), [Manifest](#manifest), [SDK version](#sdk-version) |
| know when your code runs and what is removed for you | [Lifecycle](#lifecycle) |
| draw anything: imports, styles, the page's security policy | [Renderer rules](#renderer-rules) |
| show text | [Texts](#texts) |
| call your main side, or another plugin | [Between the two sides](#between-the-two-sides), [Between plugins](#between-plugins) |
| test | [Testing](#testing) |
| add a panel, a view, a rail or status item, a command, a dialog, a menu, a board, a transcript, a terminal | [authoring/ui.md](authoring/ui.md) |
| add a settings page or card | [authoring/settings.md](authoring/settings.md) |
| read or change documents, add a tab kind or a file opener, extend the editor, claim files, use links and comments, take notes about an element of a web page | [authoring/documents.md](authoring/documents.md) |
| know which folders and notes your plugin sees, *Private* ones included | [authoring/main.md](authoring/main.md#which-notes-a-plugin-sees) |
| install a plugin your plugin made, go on from a project of *New plugin…* | [authoring/main.md](authoring/main.md#installing-a-plugin) |
| work in the main process: vault files, an index, search, tasks, quitting, commands in the terminal | [authoring/main.md](authoring/main.md) |
| let work go on after Drey has closed, in Drey's background service | [authoring/main.md](authoring/main.md#work-that-outlives-the-window) |
| call a model, offer it tools, respect *Private* folders | [authoring/models.md](authoring/models.md) |
| let the Assistant do something with your plugin | [authoring/models.md](authoring/models.md#abilities) |
| read or change what Pia remembers | [authoring/models.md](authoring/models.md#pias-memory) |
| tell a model how to work with your plugin and its files | [authoring/models.md](authoring/models.md#guides) |
| take part in a chat: a conversation of your own, cards, composer, context, chat notes | [authoring/conversations.md](authoring/conversations.md) |

Why the system is built this way is in the architecture: [Plugin host](../docs/architecture/building-blocks/plugin-host/README.md) (start, channels, quitting, trust, installing), [Plugins](../docs/architecture/building-blocks/plugins/README.md) (what each plugin does) and [ADR-0044](../docs/09_architecture_decisions/0044-runtime-plugin-system.md).

In the examples `api` is the `DreyPluginApi` of the renderer side and `ctx` the `MainPluginContext` of the main side.

## Folder and build

```
plugins/<id>/
  plugin.json       manifest
  strings.en.json   your texts (optional)
  main/index.ts     main side, Node (optional)
  renderer/index.ts renderer side, plain DOM (optional), with its .css files
  shared/           types and pure code both sides use (optional)
  prompts/          prompt files for the main side (optional)
  vendor/           files to ship as they are (optional)
```

`npm run build:plugins` builds every plugin into `dist-electron/plugins/<id>/`, and that folder is what loads:

- `main/` and `shared/` become CommonJS, file by file. `renderer/index.ts` becomes one ES module that holds everything it imports.
- Every `.css` file under `renderer/` is copied to the same place. A file named in the manifest's `css` that is not there fails the build.
- `prompts/` is copied beside `main/`. The content of `vendor/` lands at the plugin's root, so `vendor/webapp/` is `plugin://<id>/webapp/`.

`npm run dev` rebuilds and restarts Electron by itself. Run in any other way, the app keeps the previous build until you build and restart; `grep -r <new-symbol> dist-electron/plugins/<id>` shows which one it has.

`plugins/sample/` is the reference that runs. It is not in the default build: `DREY_BUILD_SAMPLE_PLUGINS=1 npm run build:plugins` adds it.

## Manifest

```json
{
  "id": "note-tools",
  "name": "Note tools",
  "version": "1.0.0",
  "requires": { "sdk": "1.210" },
  "description": "Counts the words of the open note.",
  "main": "main/index.js",
  "renderer": "renderer/index.js",
  "css": ["renderer/note-tools.css"]
}
```

`PluginManifest` and `validateManifest` in [`shared/plugin-api/manifest.ts`](../shared/plugin-api/manifest.ts) hold the fields and the check. Beyond them:

- The `id` is your name everywhere: the folder, the IPC channel, the config file, the prefix of your CSS classes, of your texts and of every registered id that must be unique. Changing it later loses the user's settings.
- `main` and `renderer` name the **built** files. Leave out the side you do not have.
- `requires.sdk` is the lowest [SDK version](#sdk-version) you need. `requires.drey`, such as `"0.9"`, is the lowest Drey, for something the SDK version does not tell.
- `build`, `{ "commit": "bdc71a31e", "date": "2026-12-23T08:52:38.000Z" }`, is for the script that builds your package. Settings shows the commit beside the version of an installed plugin, so two builds of one version can be told apart.
- `manual`, such as `"manual/manual.md"`, is your user manual: one Markdown file, with its pictures in the same folder or below. Drey's Help menu and the palette open it while the plugin runs. Put it into `vendor/manual/`.
- `licenses`, such as `["LICENSE", "THIRD-PARTY-LICENSES.txt"]`, names your own licence and those of the code you bundle. Settings → About shows them, also while the plugin is off. A file `scripts/bundled-licenses.mjs` wrote is listed package by package; any other file is one entry. Put the files into `vendor/`.
- `textAreas` names the areas of text keys you own beside your id, see [Texts](#texts).
- A plugin is trusted code: it runs inside Drey with all rights of the user, and nothing in the manifest restricts it.
- `"defaultEnabled": false` is for a plugin that should run only when the user asks for it, because it runs programs, for example. It is then listed in Settings → All plugins with its switch off and is not loaded.

## SDK version

The version is `PLUGIN_API_VERSION` in [`shared/plugin-api/versions.ts`](../shared/plugin-api/versions.ts), and that file also lists what each minor step brought.

- **A member that is removed or changed raises the major, a member that is added raises the minor.** Changed means: it takes, answers or means something else.
- A plugin names the lowest version it needs as `requires.sdk`, major and minor. It runs in every Drey with the same major and at least that minor. Any other Drey refuses it, at the installation and at the start, and says which version is there and which is needed.
- Name the version that brought the newest member you use; its comment says `SDK <major>.<minor>`. A higher number only locks out Dreys that would do.
- A manifest without `requires` names the major alone, as `"apiVersion": 1`, and runs with every minor of it.
- When you change the SDK, raise the number, add a line to the list and write `SDK <major>.<minor>` into the member's comment. `versions.spec.ts` fails when the number and the newest mark differ. After a new major, raise `requires.sdk` of every plugin in this repository; `plugin-requirements.spec.ts` names one that was missed.

## Lifecycle

Each side is a module with a default export: `MainPluginModule` or `PluginRendererModule`, with `activate` and an optional `deactivate`.

- **Main starts first.** A plugin whose main side throws gets no renderer. All renderer sides are activated before the first screen is drawn, one after another, so keep `activate` short: register, and load data later. An `activate` that has not ended after 30 seconds counts as failed; what it registers later is taken back at once.
- **Register in `activate`.** Stored layouts and tabs name your panels and tab kinds, and they are restored right after activation. What you register later is missing then.
- **Another plugin may be absent.** It can be switched off, or activate after you. Ask for a provider when you need it, never once at the start.
- **Switching off** removes the renderer side at once: every registration made through `api` is undone, then your `deactivate()` runs, then your stylesheets go. What you built beside `api` is yours to undo in `deactivate()`: an element on `document.body`, an interval, a listener on `window`. The main side runs on until the next start, and switching on also waits for it.
- **An id counts once.** A second registration under an id that is taken is refused and logged, the first stays, and the undo you get does nothing.
- **Every registration returns its undo.** You need it only to take something back earlier, for example a panel that comes and goes.
- **A workspace switch reloads the window.** Your renderer starts anew and your main side runs on, so the main side must not assume one window for life.
- **Save when something changes, not at the end.** At the end `deactivate` gets two seconds, for all plugins together, enough to end a program and too little to rely on for a file. See [Before the window closes](authoring/main.md#before-the-window-closes).

A plugin that fails is taken out and shown as failed in Settings; the app and the other plugins go on.

## Renderer rules

**Plain DOM.** The host gives you an element, you fill it and return a function that cleans up. No Angular, no Node.

**What you may import at runtime:** your own folder, the repository's `shared/`, and the pure packages `packages/tickets-engine/src/` and `packages/workspace/src/`. The build bundles it into your one file and refuses the rest with the importing file named:

- A package. Take CodeMirror from `api.editor.cm` and import only its types; a second copy of a CodeMirror module breaks the editor silently.
- A `shared/` module that needs a package itself, for example `shared/frontmatter.ts`. Do that work in your main side.
- `src/`, `electron/` or another plugin. What two plugins need belongs in `shared/`. Do not copy a shared function, import it.

**Styles.**

1. Prefix every class with your plugin id. Your stylesheet applies to the whole window.
2. Take colours, sizes, spacing and radii from the tokens in `src/styles.css`: `--text-*`, `--bg-*`, `--fs-*`, `--space-*`, `--radius-*`, `--accent*`, `--font-*`. Themes, type size and accent then follow the user's settings. A literal colour or font size does not.
3. Use the app's classes for controls: `.btn` for a button with a text, `.icon-btn` for an icon button, `.seg` for a segmented switch. A bare `<button>` looks like the browser's. [Buttons, rows and the empty state](authoring/ui.md#buttons-rows-and-the-empty-state) shows them.
4. Never `window.alert()` or `confirm()`: after them the keyboard focus is broken on Windows. See [Dialogs and menus](authoring/ui.md#dialogs-and-menus).

The rules for the look itself are in [docs/agents/ui.md](../docs/agents/ui.md).

**Content security policy.** Your module runs inside the main window's page, so its policy applies to you:

- no inline `<script>`, no `eval` or `new Function`, no string passed to `setTimeout`;
- no `fetch`, `XMLHttpRequest` or `WebSocket` to the network. Do network work in the main side;
- scripts, styles, fonts, pictures and framed pages may come from your own folder (`plugin://<id>/`);
- inline styles are fine.

The e2e fixture fails a test on any violation in the console.

## Texts

Everything on screen is English and comes from a catalog ([ADR-0091](../docs/09_architecture_decisions/0091-i18n-catalog-for-the-new-surfaces.md)). Yours is `strings.en.json` beside `plugin.json`, with ICU messages:

```json
{
  "note-tools.count.title": "Words",
  "note-tools.count.words": "{n, plural, one {# word} other {# words}}"
}
```

```ts
const line = api.i18n.lookup('note-tools.count.words', { n: 12 });
```

- A key starts with your plugin id, followed by segments of small letters, digits and underscores, joined by dots: `note-tools.count.no_words`, not `note-tools.count.noWords` or `note-tools.count.no-words`. A key of another owner, or a message that is not valid ICU, makes the whole plugin fail to load; Settings says which key it was.
- Keys that start otherwise need their area in the manifest: `"textAreas": ["drawer.menu"]` covers `drawer.menu` and every key under it. An area has one owner. Drey refuses a plugin whose id or area meets the area of a plugin that Drey ships or that was installed before, and an area that holds a key of the core. The areas of Crew are reserved for it ([`reserved-text-areas.ts`](../electron/plugin-host/reserved-text-areas.ts)). Installing such a package fails with a sentence that names the area. Prefer your id: a later Drey may use any other area itself.
- `lookup` takes any key; `t` takes a `MessageKey` and is checked by the compiler; a small `shared/message-keys.d.ts` adds the keys of your plugin to that type (copy the one of `plugins/tasks/`). A missing key never throws: the key itself is shown, and the console names it once.
- Fill every placeholder. For numbers, dates, durations and money use the helpers of `I18n` (`formatNumber`, `formatDate`, `formatDuration`, `formatCurrency` and others) and put the result in as a parameter.
- The base catalog `shared/i18n/catalog/en.json` is loaded as well. You may use its messages, but your own go into your file.
- Never import `shared/i18n` at runtime; the host owns the one instance. `import type` is fine.
- `test-support/look/literal-guard.spec.ts` fails on a literal text in a guarded folder. A new file outside of them joins with `// i18n: catalog` in its first lines. `i18n-ignore` in a comment exempts one line, for a product name.
- `setNames` sets a name that messages use without being given it: `{pia}`, who answers in the conversation. Without a plugin that sets it, it is *Assistant*. The name holds while your plugin runs; set it in `activate`, before the first `await`. Word a message so that it reads with either name.

## Between the two sides

The renderer calls a method, the main side answers. The main side pushes an event, the renderer listens.

```ts
// main
ctx.ipc.handle('count', async (payload) => {
  const { path } = payload as { path: string };
  return (await ctx.vault.read(path)).split(/\s+/).length;
});
ctx.vault.onChanged(() => ctx.ipc.emit('changed'));
```

```ts
// renderer
const words = (await api.backend.invoke('count', { path: 'inbox.md' })) as number;
api.backend.on('changed', () => refresh());
```

- Names are your own; they cannot collide with another plugin's. The prefix `drey.` is reserved.
- Data is copied, not shared: plain data only, no functions. An error in the method reaches the caller with its message.
- Treat the payload as untrusted and check it.
- An event that nobody listens to is lost. Let the renderer ask for the state when it starts.
- `emit` goes to the main window. To reach the window that asked, use `emitTo` with the window id that a `handle` function gets as its second argument.

`api.settings` in the renderer and `ctx.config` in the main side read and write the same file, your plugin's own `config.json`. `api.appConfig.get()` and `ctx.appConfig.get()` answer the few settings of Drey a plugin may read (`AppSettings`, `MainAppSettings`); only the main side gets keys. A plugin does not write them. The one it can change is the model of the Assistant's connection, with `api.llm.chooseModel`. In main, `ctx.appConfig.onChange` tells you when to read again.

What a `get` answers was not checked against your type: `get<T>` only names what you hope for. The file holds JSON that an older version of your plugin or the user may have written, so check the shape where you read it and fall back to your default. Store plain JSON values only: a `Date` or a `Map` is not one after a restart. `get` answers `undefined` for a key that was never set.

Drey looks after the file, so build none of this yourself: it is replaced as a whole or not at all, saves run one after another, and a damaged file is set aside as a copy and the user is told. While another program holds the file Drey tries again for a moment; after that a `get` answers `undefined` and a `set` rejects. A key you asked for in vain stays closed to `set` if the file has a value for it, until a `get` on the same side has read it. So when a `set` rejects, call `get` again and put your change on what it answers. If you keep a value in memory from the start on, do this there too, or nothing you change in it is saved until you are started again.

## Between plugins

A plugin never imports another one. What it offers goes through a registry of the base (search, tasks, companion, command runner and so on), or through a command:

```ts
if (api.commands.has('assistant.newNoteChat')) {
  api.commands.run('assistant.newNoteChat', { path: 'projects/plan.md' });
}
```

The command's payload is plain data; a command that has something to answer takes a function `answer` in it. Name it in the command's comment and check it like any foreign data. An unknown id does nothing, so the caller keeps working while the other plugin is off; `commands.has` lets you leave out a button that would do nothing. Set `hidden: true` on a command that only code runs.

`assistant.newNoteChat` opens a new chat about a note (`path`, default the open one) and sends `opening` as the user's first message. It does not interrupt a running turn, and it never switches the web on.

## Testing

- A spec sits beside its file and runs with `npm run test:plugin -- <id or path>`. One that needs a DOM opens with `// @vitest-environment jsdom`. The other rules of the test machinery are in [docs/agents/toolchain.md](../docs/agents/toolchain.md).
- Keep logic in functions without `api` or `ctx`; the wiring around them is then thin enough for a fake. The fake hosts are `fakeMainContext` and `fakePluginApi` in `test-support/plugin-host/`: they keep settings (`holdSettings(true)` is a file another program holds), events and registrations, draw settings, states and boards with the real builders, and name a member you did not give them.
- A plugin in its own repository is written, built and tested with Drey's dev kit, `npm run build:dev-kit` ([README of the kit](../scripts/dev-kit/kit-readme.md)).
- `e2e/plugins.spec.ts` shows how a plugin is discovered from a folder and how its settings page is reached. For a run by hand, `DREY_EXTRA_PLUGIN_DIR` names a development folder that holds plugin folders. A plugin in it wins over the built-in or installed one with the same id and uses the same settings; the log and Settings say so, and a packaged Drey shows a notice at every start when it replaces a built-in one. A plugin that is only installed never replaces a built-in one.
- Give an element that a test looks for a `data-*` attribute, not a styling class.
