# Tutorial: your first Drey plugin

A plugin for Drey lives in a repository of its own and is written against one dev kit: the folder, or the `.tgz`, that
this page came in. You start from the kit's `example/`, a plugin that lists the web links of the open note, build it, look
at it in the kit's Drey, package it and install it. Once you are under way, look things up in the
[plugin guide](AUTHORING.md).

## What a plugin is

Drey is an application for Markdown notes (window, editor, files, connection to language models) plus plugins that are
loaded when it starts. A plugin adds panels, settings pages, commands, editor extensions, tab kinds and more. It is a
folder with a manifest and up to two programs:

- The **main side** runs in Drey's main process, with Node. Its `ctx` reads and writes the notes, calls a model, keeps the
  plugin's settings and answers calls of the window side.
- The **window side** runs in Drey's window, as plain DOM without Node. Its `api` gives panels, commands, settings pages
  and the open document.
- **Trust:** a plugin runs with all rights of the user. There is no sandbox.

## Step 1: the folder

*File → New plugin…* in Drey makes a project with an empty plugin and does all of this step. By hand, to start from the example,
you need Node 24: copy the content of the kit's `example/` into a new folder, and the kit's `use-drey.mjs` into its
`tools/`. Then:

```
git init
npm run use:drey -- <kit> --take
npm install
npm run use:drey
```

The first `use:drey` links the kit as `.drey-kit`, puts the `@drey/*` packages into `node_modules` and writes
`drey-version.json`, the one line that says which Drey your plugin is made for. It also copies this guide into
`.drey-docs/`, which Git ignores, so that an agent that may read only the project has it. `npm install` fetches what `package.json`
lists, at the versions of the kit. npm removes packages it did not install itself, so `use:drey` runs once more, and after
every later `npm install`.

```
package.json          the commands below and what npm installs
AGENTS.md             what a coding agent has to know about the project
docs/architecture/    the parts of the plugin, for a reader, for Drey's Architecture view and for Crew
drey-version.json     the Drey of this project (commit it)
tools/use-drey.mjs    links a kit (commit it)
plugin/
  plugin.json         manifest: id, name, built files, needed versions
  strings.en.json     the texts on screen
  main/index.ts       main side
  renderer/index.ts   window side, with its .css files
  shared/             types and pure code of both sides
e2e/                  one Playwright spec against the kit's Drey
try/                  the notes `npm run try` starts with
dist/<id>/            the built plugin (not committed)
.drey-docs/           this guide (not committed)
```

## Step 2: check and build

```
npm run typecheck
npm run lint
npm test
npm run build
```

`npm test` builds the plugin and runs the specs beside the sources, with a fake host in place of Drey. `npm run build`
writes `dist/weblinks/`, the folder Drey loads. It refuses everything Drey's installer would refuse, and says the rule and
an allowed example. A text key in the wrong form, for instance:

```
Drey would refuse this plugin:
- Web links: the text key weblinks.copyAll is not allowed. Each part between the dots consists of small letters and
  digits, begins with a letter and may join words with single underscores. Allowed is weblinks.copy_all.
```

Two commands show you the plugin in a real Drey. `npm run try` (step 3) is for looking: nothing is installed.
`npm run package` (step 6) makes the file that is installed.

## Step 3: see it

```
npm run try
```

builds the plugin and starts the kit's Drey with it. Home folder, settings and vault are new for this start and are deleted
when you close the window; your own Drey and notes are not touched. The vault holds a copy of the notes in `try/`, and the
first of them is open. The panel *Web links* stands at the right.

Drey keeps the code it started with. After a change, close the window and run `npm run try` again.

## Step 4: make it yours

The manifest, `plugin/plugin.json`:

```json
{
  "id": "weblinks",
  "name": "Web links",
  "version": "1.0.0",
  "requires": { "sdk": "1.210" },
  "description": "Lists the web addresses of the open note.",
  "main": "main/index.js",
  "renderer": "renderer/index.js",
  "css": ["renderer/weblinks.css"]
}
```

- `id` is small letters, digits and hyphens. It is the built folder's name and the prefix of your CSS classes, text keys
  and command ids. Change it in every place at once.
- Texts stand in `plugin/strings.en.json`. A key begins with the id, and its parts are small letters, digits and single
  underscores: `weblinks.copy_all`.
- `requires.sdk` is the lowest version of the plugin SDK your plugin needs. A Drey that is older does not load it.

The main side answers the window side. `plugin/main/index.ts`:

```ts
import type { MainPluginModule } from '@drey/plugin-sdk';
import { webLinks } from '../shared/links';

const plugin: MainPluginModule = {
  activate(ctx) {
    ctx.ipc.handle('linksInFile', async (payload) => webLinks(await ctx.vault.read(String(payload))));
  },
};
export default plugin;
```

The window side registers what the user sees. `plugin/renderer/index.ts`, shortened:

```ts
const plugin: PluginRendererModule = {
  activate(api) {
    api.ui.registerWidget({ id: 'weblinks', title: api.i18n.t('weblinks.title'), icon: 'link', defaultDock: 'right', defaultOpen: true, defaultFlex: 150, order: 5, mount: (host) => mount(api, host) });
  },
};
export default plugin;
```

Buttons take Drey's look from a class: `btn` for one with a text, `icon-btn` for one with an icon. An empty panel shows
`api.ui.state`. The example has all three, and
[Buttons, rows and the empty state](authoring/ui.md#buttons-rows-and-the-empty-state) lists them:

```ts
  button.className = 'btn';
  button.className = 'icon-btn';
```

`mount` fills the panel's element and returns what undoes it; `api.documents.onChange` draws it anew. The window side
reaches the main side with `api.backend.invoke('linksInFile', path)`; the e2e spec does that.

Rules that surprise newcomers:

1. **Prefix every CSS class** with your plugin id: your stylesheet applies to the whole window.
2. **Take colours, sizes and spacing from Drey's tokens** (`--text-*`, `--fs-*`, `--space-*`), never literal values.
3. **No `alert()` and no `confirm()`:** they break the keyboard focus on Windows. Use `api.ui.showMessage`,
   `api.ui.confirm` or `api.ui.showModal`.
4. **The window side imports no npm package.** Only its own files and `@drey/*`; the build refuses the rest.
5. **The user's notes may lie in several folders.** `ctx.vault` without a `vaultId` means only the main folder of the open
   project. Before you list or read notes, read [Which notes a plugin sees](authoring/main.md#which-notes-a-plugin-sees).

## Step 5: test it in Drey

```
npm run e2e
```

builds the plugin and runs `e2e/weblinks.spec.ts`: Playwright starts the kit's Drey with a home and a vault of its own for
every test.

## Step 6: package it

```
npm run package
```

builds the plugin, writes `dist/weblinks-1.0.0.zip` and prints its path. Run it in any terminal in your project's folder. Drey has one itself: switch on *Terminal* in **Settings → Panels and plugins**, restart, and open one with ``Ctrl+Shift+` `` (`cd` to the project if it starts elsewhere). It needs no other program, and the file is the
same on Windows, Linux and macOS: programs in `plugin/vendor/` are marked as programs in it.

## Step 7: install it

In the Drey you work with: **Settings → Panels and plugins → Install…**, choose the `.zip`, restart. Installing again
upgrades and keeps the settings; *Remove* in the same place takes it out. For a new version raise `version` in
`plugin/plugin.json`, then package and install again.
