# Tutorial: writing a Drey plugin

A step-by-step walkthrough of your first plugin. The running example is the **sample plugin** in `plugins/sample/`, which uses every kind of surface a plugin can add: a panel, a command, a settings page, a tab kind, views and a main side.

This is how to get started. Once you are underway, look things up in the [plugin guide](AUTHORING.md), which is ordered by topic. Why plugins work this way is in [ADR-0044](../docs/09_architecture_decisions/0044-runtime-plugin-system.md).

The sample is **not part of the default build**: it exists as an example and for the e2e tests. [Run the sample](#run-the-sample) shows how to load it.

## What a plugin is

Drey is a **base application** (window, editor, vault files, connection to models) plus **plugins** that are loaded when it starts. A plugin fills registries of the base: panels, settings pages, commands, editor extensions, tab kinds, save hooks. It is a folder:

```
plugins/my-plugin/
  plugin.json       manifest: id, name, entries, needed versions
  strings.en.json   its texts (optional)
  main/             the side in the main process (optional)
  renderer/         the side in the window, plain DOM and CSS (optional)
  shared/           types and pure code for both sides (optional)
```

- The **main side** gets a `ctx` with Node access: read and write the vault, call a model, keep its own configuration, answer calls from its renderer.
- The **renderer side** gets an `api` for the screen: panels, commands, settings pages, the active document. It is plain DOM, without Angular and without Node.
- **Trust:** a plugin runs inside Drey with full rights. It is trusted code; there is no sandbox.

## Step 1: the manifest

`plugins/sample/plugin.json`:

```json
{
  "id": "sample",
  "name": "Sample plugin",
  "version": "1.0.0",
  "requires": { "sdk": "1.210" },
  "description": "Exercises every plugin-API surface: a dock widget, a command, a settings page, document access, and the backend roundtrip.",
  "author": "Drey",
  "main": "main/index.js",
  "renderer": "renderer/index.js"
}
```

- `id` consists of small letters, digits and hyphens and is also the folder name. It is the prefix of your CSS classes, texts and command ids.
- `requires.sdk` is the lowest version of the plugin SDK the plugin needs. If Drey has another major version or an older minor one, the plugin is shown as incompatible and is not loaded.
- `main` and `renderer` name the built files, relative to the plugin folder.

## Step 2: the main side

A main entry has a default export with `activate(ctx)` and, if needed, `deactivate()`. This is `plugins/sample/main/index.ts`, shortened:

```ts
import type { MainPluginContext, MainPluginModule } from '../../../shared/plugin-api';

const plugin: MainPluginModule = {
  async activate(ctx: MainPluginContext) {
    // A method the renderer side can call. No other plugin can reach it.
    ctx.ipc.handle('ping', (payload) => {
      ctx.ipc.emit('pong', { echo: payload, at: Date.now() });
      return { ok: true, appVersion: ctx.app.appVersion };
    });

    // Runs after every save of a note in the editor.
    ctx.save.onNoteSaved((event) => {
      ctx.log(`note saved: ${event.path} (${event.content.length} chars)`);
    });

    // The plugin's own configuration.
    const activations = ((await ctx.config.get<number>('activations')) ?? 0) + 1;
    await ctx.config.set('activations', activations);
  },
};

export default plugin;
```

Do not call the export `module`: that hides the name CommonJS needs, and the file does not load. Everything else `ctx` offers is in `shared/plugin-api/main-plugin-api.ts`.

## Step 3: the renderer side

The renderer entry also has a default export with `activate(api)` and registers what it adds:

```ts
import type { DreyPluginApi, PluginRendererModule } from '../../../shared/plugin-api/renderer';

const plugin: PluginRendererModule = {
  activate(api: DreyPluginApi) {
    // A panel: `mount` fills its body and returns the cleanup.
    api.ui.registerWidget({
      id: 'sample',
      title: 'Sample',
      icon: 'layers',
      defaultDock: 'right',
      defaultOpen: true,
      defaultFlex: 100,
      mount: (body) => {
        const line = document.createElement('p');
        line.className = 'sample-line';
        body.append(line);
        const off = api.documents.onChange(() => {
          line.textContent = api.documents.active()?.path ?? 'no document';
        });
        return () => {
          off();
          line.remove();
        };
      },
    });

    // A command in the palette, with a default shortcut.
    api.commands.register({
      id: 'sample.stamp',
      label: 'Sample: insert timestamp',
      keybinding: 'Mod+Alt+J',
      run: () => api.documents.insertAtCursor(`\n${new Date().toISOString()}\n`),
    });

    // Calling the main side.
    void api.backend.invoke('ping', { from: 'renderer' });
  },
};

export default plugin;
```

The rules that surprise newcomers:

1. **Prefix every CSS class** with your plugin id. Your stylesheet applies to the whole window.
2. **Take colours and sizes from the tokens** in `src/styles.css` (`--text-*`, `--bg-*`, `--fs-*`, `--space-*`), never as literal values.
3. **No `alert()` and no `confirm()`**: they break the keyboard focus on Windows. Use `api.ui.showMessage`, `api.ui.confirm` or `api.ui.showModal`.
4. **At runtime you may import only your own folder and the repository's `shared/`.** Types may come from anywhere. The build stops on anything else.

For a settings page, build cards with `api.ui.settings`; see [Settings](authoring/settings.md). For a setting that is kept per workspace, see [A card on the Workspace page](authoring/settings.md#a-card-on-the-workspace-page).

## Step 4: build and run

```
npm run build:plugins
```

The build compiles the main side file by file and bundles the renderer side into one file. The result is in `dist-electron/plugins/<id>/`. Every folder there is a built-in plugin of your checkout.

`npm run dev` rebuilds and restarts by itself while you work. Started in any other way, Drey keeps the old code until you build and restart.

How to test is in the guide under [Testing](AUTHORING.md#testing).

### Run the sample

The sample is built only on request:

- PowerShell: `$env:DREY_BUILD_SAMPLE_PLUGINS = '1'; npm run build:plugins`
- `npm run e2e` sets the variable itself.

Restart Drey afterwards; it looks for plugins when it starts.

## Step 5: package it

The built folder **is** the package. Zip the *content* of `dist-electron/plugins/my-plugin/`, so that `plugin.json` is at the top of the archive:

```powershell
Compress-Archive -Path dist-electron\plugins\my-plugin\* -DestinationPath my-plugin.zip
```

or with the `tar` of Windows:

```powershell
tar -a -c -f my-plugin.zip -C dist-electron\plugins\my-plugin plugin.json strings.en.json main renderer shared
```

Name every file and folder your plugin has at its top, and leave out what it does not have. A plain `.` instead of the names writes paths the installer refuses.

A program in your package needs its execute bit on Linux and macOS. The installer takes it from the archive, so make the archive with `zip` on one of these systems; the two commands above write none.

The installer refuses what could not load anyway:

- `plugin.json` is missing at the top or invalid;
- the plugin needs another SDK or a newer Drey (`requires`);
- a file the manifest names is not in the archive;
- a path leads out of the plugin folder;
- the id belongs to a built-in plugin.

If you build a package without Drey's build script, the main side must be CommonJS and the renderer side one ES module. Do not put a `package.json` into it: with `"type": "module"` Node would read the main side as an ES module and fail.

## Step 6: install, upgrade, remove

Open **Settings → Panels and plugins → Install…**, choose the `.zip` and restart.

- **Install** puts the plugin into Drey's own data folder. It runs from the next start on.
- **Upgrade** by installing again. The files of the package are replaced; the settings and every other file the plugin wrote into its folder stay. Stop programs that run from the folder first, or Drey refuses.
- **Remove** in the same place moves the folder to the recycle bin and takes effect at the next start.

## Where to go next

- The [plugin guide](AUTHORING.md): its table at the top says where each topic is.
- `plugins/sample/`: this tutorial as running code. `e2e/plugins.spec.ts` shows a plugin in plain JavaScript.
