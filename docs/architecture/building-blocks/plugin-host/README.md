# Plugin host

The plugin host is the part of the core that finds plugins, starts them, and gives each one a limited interface to the core. It is a block of its own because it is the one point where code that the core does not know enters Drey. Without it, each core part would have to know the features built on it, and switching one off would break the others.

This page opens the block *Plugin host* of [Drey](../../README.md#5-building-block-view). The same subject from the side of the plugins is on [Plugins](../plugins/README.md). How one plugin is found, started, switched off, updated and removed is told on [The life of a plugin](the-life-of-a-plugin.md).

## Context and scope

### Responsibility

**It is responsible for**

- finding plugin folders, checking their manifests and the SDK version,
- activating the two parts of a plugin and setting aside a plugin that fails,
- building the interface that each plugin gets, and remembering what it registered,
- the two fixed channels between the two parts of a plugin,
- installing and removing plugin packages, also one a plugin hands over,
- making the project a new plugin is written in.

**It is not responsible for**

- what a plugin does: the [plugin](../plugins/README.md) itself,
- the files, models and tools behind the interface: the vault layer, the model connection, the vault toolset and the conversation core,
- deciding what may be read: the read point, which the host asks,
- drawing panels, commands and settings pages: the [Shell](../shell/README.md), whose registries the host fills,
- containing a plugin: plugins are trusted code with the rights of the process they run in.

A plugin lives in up to two **parts**: one in the main process and one in the window. The host therefore exists twice, as `PluginHost` in the main process and as `PluginHostService` in the window, with the **SDK** between them as the shared contract.

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| `MainPluginContext`, the context of the main part | Main part of each plugin | Notes, models, settings, hooks, registries |
| `DreyPluginApi`, the interface object of the window part | Window part of each plugin | Documents, vaults, panels, commands, editor |
| Call and event channels | Both parts of a plugin | A request from the window, news from main |
| Save and change notices | Vault layer | Plugins react to a saved note or a changed vault |
| Providers for search, tasks and drawings | Vault toolset, MCP server, Shell | Ask a plugin without knowing it |
| Plugin list and packages | Shell settings page | Show state, install, remove |
| `ctx.plugins` | Main part of each plugin | Have a package installed after the owner's yes, see what is installed, restart Drey |
| *New plugin…* | Shell, for its dialog | Say what a name would become, make the project, tell how far it is, stop |

**Uses**

| Neighbour | What for |
|---|---|
| Vault layer | File operations on behalf of a plugin, with the plugin's id as origin |
| Read point | Verdict before content goes to a model for a plugin |
| Model connection | Model calls of plugins |
| Vault toolset | Tools offered inside a plugin's model call |
| `createSkills` | Hand the versions of the owner's skills that are in use to a plugin (`ctx.skills`), under the read point |
| `createAgentSkills` | Hand the same versions to a plugin for its agents, and keep who has which skill (`registerUsers`) |
| `GuideRegistry` | Keep the guides of the plugins (`ctx.guides`) and read one, inside a model call or for a tool loop a plugin runs itself |
| `Abilities` | Keep what plugins let the Assistant do (`ctx.abilities`), hold each call to its rule, run a waiting call after the owner's click, and tell each plugin in which chats of its things something waits |
| `ModelSources` | Keep the models plugins bring for the Assistant (`ctx.models`, [Model connection](../model-connection/README.md#pluginmodelclient-a-model-a-plugin-brings)) |
| `PiaMemory` | What Pia remembers about the owner and the project, for a chat or a plugin (`ctx.memory`, [Pia's memory](../../capabilities/pias-memory.md)) |
| Conversation core | Responders, tool groups, chat notes |
| `DreyService`, Drey's side of [Drey Service](../drey-service/README.md) | A plugin's part in the background process (`ctx.service`). The part leaves with the plugin |
| `WorkspaceManager` of the vault layer | Make the workspace a new plugin's project lies in |
| [Shell](../shell/README.md) | The registries of panels, commands, settings pages and views |

## Building block view

![The plugin host in three layers: four parts in the window, the plugin SDK between them, and five parts in the main process](parts.svg)

*The part in the window and the part in the main process share the SDK and talk over two fixed channels.*

### `PluginHostService`: plugins in the window

`PluginHostService` asks the main process for the plugin list, loads the window part of each active plugin and activates them one after another, so that registrations land in a fixed order. The application does not build its first screen before this ends. During work it sends document, selection and visibility events to the plugins, and it takes a switched-off plugin's contributions away. The conversation panel of the core is activated by the same route and gets the same interface object with calls of its own added, and a few parts of the core that no plugin gets.

### `PluginApiFactory`: what a plugin may do in the window

For each plugin, `PluginApiFactory` builds one object, `DreyPluginApi`, with all that the plugin may do in the window. It translates each call into a call of a core service or of the bridge, so a plugin gets no reference to a service. Each registration is recorded for later removal. A menu that a plugin draws itself, or its dialog, holds the pages of the Browser plugin back through it while it is shown. The object also carries the host's own instances of the editor library (`HOST_CODEMIRROR`), because a second copy would break the editor. A new ability for window parts starts here and in the SDK.

### `DocKindRegistry` and its neighbours: the lists of the window

These are the lists that the plugin host keeps itself. The most important ones are `DocKindRegistry` for the kinds of tabs, `EditorExtensionRegistry` for extensions of the editor, `MenuContributionsService` and `ToolbarContributionsService` for menu and toolbar entries, and `ConversationTargetsService` for conversation partners. Smaller ones of the same kind hold frontmatter views, status items, section marks, the line above a note, the hand-over of a document to a builder, and who takes notes about an element of a web page (`ElementNotesService`). A list attaches no meaning to its entries; whoever draws or asks does. Most hold only entries of plugins; the core adds a few kinds of tabs and status items of its own. The lists of panels, commands and settings pages belong to the Shell.

### `PluginWidgetHost` and its neighbours: a place to draw

A plugin draws with plain elements, not with the core's framework. Four classes give it an element to draw in: `PluginWidgetHost` in a panel, `PluginSettingsHost` on a settings page, `PluginDocHost` in a tab, and `PluginViewHost` in a view of its own. They call its mount function, and run its cleanup when the element goes away. They keep a throwing plugin from breaking the frame around it.

### `shared/plugin-api`: the plugin SDK

The SDK is the contract: the manifest and its check (`PluginManifest`, `validateManifest`), the interface of the main part (`MainPluginContext`), the interface of the window part (`DreyPluginApi`), the message shapes of the two channels (`PLUGIN_IPC_CHANNELS`), and the version (`PLUGIN_API_VERSION`). It holds types and a few pure functions, and both processes import it. Its main part is free of browser types. A change here is a change of the contract: a member that is added raises the minor version, one that is removed or changed raises the major.

### `discoverPlugins`: which plugins there are

`discoverPlugins` reads three places: the plugins shipped with Drey, the folder of installed plugins and an optional folder for development. It checks each manifest, and rejects entry paths that leave the folder. When two plugins have one id, the folder for development wins, and an installed plugin never replaces a shipped one; both are logged, and Settings marks a plugin of the development folder. Each plugin gets a status: active, disabled or incompatible. Incompatible is one that needs another major version of the SDK, a newer minor one or a newer Drey (`unmetRequirement`); the reason names the version that is there and the one that is needed. It runs no plugin code.

The texts of an active plugin are read next (`readPluginCatalog`). A broken catalog, a key outside the plugin's areas, or an area that is taken (`TextAreas`) marks the plugin as failed. Areas go first to what is reserved, then to the plugins Drey ships, then to the installed ones, so it is always the installed newcomer that is refused. The areas of Crew are reserved for it (`RESERVED_TEXT_AREAS`), also while it is not there.

In a packaged Drey a notice at the start names the development folder and the shipped plugins it replaces (`developmentStandIns`).

### `PluginInstaller`: packages

`PluginInstaller` takes a zip package that the owner picked or that `AskedInstalls` or `OfferedPlugins` hands it, and checks it by the rules of `discoverPlugins`. It refuses a path that would leave the plugin folder, a name with a colon, with which Windows writes into a hidden part of another file, and two entries that are one file, because one of them would be judged and the other installed. It stops unpacking at a size limit. It unpacks into a staging folder, checks the texts there against the plugins on the disk (`textRefusal`) and then exchanges the folders. An update keeps everything in the folder that is not part of the old package: the settings, the copies of damaged or unread ones, and what the plugin wrote (`carryOver`). A list of the package's files, which the installer leaves in the folder, tells the two apart. An update stops if one of these files cannot be read.

The exchange (`exchange`) renames the old folder aside, copies once more what the running plugin saved meanwhile, puts the new one in its place and only then removes the old one. While a program runs from the folder it cannot be renamed; the install then stops, says so and changes nothing. A step that fails is undone. What a crash cut off is finished or undone at the next start, before plugins are looked for (`settleExchanges`), so the settings are never without a whole copy. A second Drey on the same user data leaves that to the first (`ownsUserData`).

The installer refuses the id of a shipped plugin, also while a folder for development stands in for it. Removing renames the folder out of the way first, so it fails as a whole or not at all, and then moves it to the recycle bin where possible. Both take effect at the next start. The installer makes one change at a time, whoever asks for it. The window, where the window part of any plugin runs too, can have it install only the file that the owner picked in the dialog of the system, once for each pick, or a plugin of the publisher's list.

### `AskedInstalls`: a plugin hands over a package

`AskedInstalls` is behind `ctx.plugins`. A plugin names a package, for example one it had a model write. `AskedInstalls` has `PluginInstaller` read it, then asks the owner in a dialog of the system, which no page and no window part can press: what the package is, its version, its id, which no other plugin can have, who wants it and what it replaces. What was read before the question is what is installed, whatever happens to the file meanwhile. Questions come one at a time. The plugin hears the outcome, and can ask which version of a plugin is installed and whether a restart is waiting. Its call for a restart takes the same way as the one of the settings.

### `OfferedPlugins`: the publisher's own plugins

`OfferedPlugins` is behind the card *From Lariscus*, on *All plugins* and in the window without a workspace. It knows the list of the publisher, compares it with what is installed, and says for each plugin whether it can be installed, updated or neither, and why. The window sends it only an id. Pia's tool `drey_install` puts up a card from the same list, and the click on it takes the same way. The package is fetched after the press, compared with the size, hash, id and version of the list and given to `PluginInstaller`; one at a time, and a stop leaves nothing.

`ListRepository` reads the repository with the owner's Git, which is started so that it cannot ask for a sign-in. It fetches the newest commit without its files, then only the one it needs. `readOfferedList` takes a list from outside and leaves out what breaks a rule of [the format](../../../../specs/plugin-list.md). `KeptList` keeps the last one for the next start. A look that fails leaves only what is installed.

### `PluginProjects`: the project of a new plugin

`PluginProjects` makes what *File → New plugin…* promises: a workspace with a project that builds. The project comes from the dev kit, which lies in the package of Drey (`KitArchive`), so it fits the running version. A Node that is missing is fetched by `NodeStore` with the loader of `shared/node/file-loader.ts`, which takes only listed files and checks each; the packages come through npm by the kit's lock file. `ProjectMaker` does all of it in a folder beside its place and moves it when it is whole, without replacing anything that is there by then. A stop or an error leaves nothing. What a crash left is cleared at the next start: only folders with the name Drey gives them, and no links. The workspace is made last, by the same call as any other; if that fails, the project goes too. A file in it, `.drey/plugin-project.json`, names the project's folder and commands. A plugin finds it there when it hears of the new workspace (`ctx.vault.onNewWorkspaceFolder`), and hears with it that *New plugin…* made it: a folder from elsewhere can hold the same file. So the host needs to know no plugin that goes on from there.

### `PluginHost`: plugins in the main process

`PluginHost` imports each main part, calls its start function and measures the time. If that throws, or does not end within 30 seconds, it removes what the plugin had registered and marks it failed, and the others go on ([A plugin fails](the-life-of-a-plugin.md#a-plugin-fails)). It routes each call from the window to the method the plugin registered, and it serves a few methods of its own, under a reserved prefix, for settings, model calls, search, budgets and saving a picture. At quit it asks the plugins' guards, which may cancel, and then starts their cleanup ([Drey quits](#drey-quits)).

### Parts of the core that start like a plugin

Search is a part of the core, but it is started by `PluginHost` and `PluginHostService`, before the first plugin (`baseParts`). So it gets a `MainPluginContext` and a `DreyPluginApi` and reads and writes through the same guards as a plugin. It is in no list of plugins, has no folder and cannot be switched off. As the first to register, it holds the one place for a `SectionSearchProvider`; a plugin that wants it is refused.

### `buildVaultContext` and `buildLlmContext`: what a main part may do

For each plugin, `PluginHost` builds a `MainPluginContext`, the object that the main part receives. The two largest parts of it have functions of their own: `buildVaultContext` for files and `buildLlmContext` for model calls. They bind file access, model calls and history entries to the plugin's id. When a plugin asks for all notes, it can say whether it wants to search them (`searchable`): then what git ignores is left out, and it learns which folders could not be read. Before a plugin's model call gets tools (`callTools`), the read point is asked. For a file that the plugin wants to hand to a model itself, the context offers the plugin the same question (`judgeRead`). A model call stays on the connection it was judged for.

### `DocumentRoutes` and its neighbours: what plugins share

This is what plugins put into the main process for others: one provider for tasks, save and change hooks, the companion provider, the command runner (`CommandRunnerSlot`), claims on documents (`DocumentRoutes`) and on managed vaults (`ManagedVaults`), and each plugin's settings file (`PluginConfigStore`). `PluginHost` itself holds the ones without a class of their own. As in the lists of the window, a second registration under a taken id is refused and logged, and the first stays (`refuseTaken`). The host is the go-between, so the plugin that offers and the plugin that asks do not know each other ([where plugins meet](../plugins/README.md#where-plugins-meet)).

## Runtime view

### Start of the plugins

```mermaid
sequenceDiagram
    participant D as discoverPlugins
    participant A as PluginHost
    participant C as MainPluginContext
    participant L as PluginHostService
    participant W as PluginApiFactory
    D->>A: plugins with their status
    A->>C: context for one plugin
    A->>A: import and activate, one after another
    Note over A: a failure removes its registrations
    L->>A: list the plugins (waits for activation)
    L->>L: load all window parts at once
    L->>W: interface object for one plugin
    L->>L: activate one after another
```

The window is created while the main parts still start. Each request from the window about plugins waits until activation is done, so the window cannot see a half built host. A plugin whose main part failed gets no window part. A plugin whose window part fails is removed from the window and shown as failed there, but its main part keeps running. What else can go wrong is on [The life of a plugin](the-life-of-a-plugin.md#activated).

### A call across the two processes

```mermaid
sequenceDiagram
    participant P as Plugin, window part
    participant W as DreyPluginApi
    participant A as PluginHost
    participant M as Plugin, main part
    participant L as PluginHostService
    P->>W: invoke a method with data
    W->>A: call channel: plugin id, method, data
    A->>M: the method this plugin registered
    M-->>P: result or error text
    M->>A: emit an event
    A->>L: event channel: plugin id, event, data
    L->>P: listeners of this plugin
```

There are two channels for all plugins, and the plugin id travels as data. An unknown plugin or method is refused. A call needs no method name that is unique across plugins. An event is not stored: if the window is not there, or the plugin has no listener, it is lost.

### Drey quits

```mermaid
sequenceDiagram
    participant S as Shell
    participant W as Plugin, window part
    participant A as PluginHost
    participant M as Plugin, main part
    S->>W: flush: write what your tabs still hold
    W-->>S: how many tabs could not (5 seconds at most)
    S->>S: ask about unsaved text, store the session
    S->>A: the window may close
    A->>M: quit guard, one plugin after another
    M-->>A: yes, or no: Drey stays open
    A-->>S: yes
    S->>S: ask about work that ends with Drey Service
    S->>S: close the window
    A->>M: onWillQuit, one plugin after another
    A->>M: deactivate, all plugins at once
    M-->>A: done (2 seconds at most)
```

After the window has closed, `onWillQuit` of every plugin is called. Nobody waits for what it does behind its first wait. Then the tools of the models and of the MCP clients stop changing anything, and the host takes back all registrations and calls `deactivate` of every plugin at the same time, and Drey waits for them, two seconds at most for all together (`PLUGIN_END_LIMIT_MS`), counted from when all were called. What guards files against the tools goes last: the document routes, the managed folders and the companion's files. So one that hangs costs the others nothing. That is long enough to end a program, which on Windows takes a call of its own. It is no place to save: whoever is not done after two seconds is cut off, and the log names it. A plugin whose start is not over, or that was given up, is ended as well, once its code is loaded.

So **what must be saved is saved before the window closes.** A plugin can rely on three places:

- **`flush` of a tab kind**, in the window part, for tabs that save by themselves. The Shell calls it at the exit and before a workspace switch, and waits up to five seconds. If a tab could not write, the owner is asked at the exit, and a switch does not take place.
- **`drafts`**, in the window part, for text the user typed and has not saved, such as a half-written field. The plugin hands it over at each change, so it is not asked at the exit. `PluginDraftsService` writes it beside the [session copies](../../capabilities/saving/restart.md) of unsaved text and gives it back after a quit, a reload, a crash or a workspace switch. Only if it cannot be written does Drey ask at the exit, or stay in the workspace.
- **`ctx.app.registerQuitGuard`**, in the main part, for everything else. The host waits for the guard without a time limit, so it can finish a write and then answer yes. A later guard can still say no, so whatever it does must also be right if Drey stays open. A guard that throws does not hold the end back. A second function may say what of the plugin's would end with Drey, without asking: the notice before [a version of your own](../../capabilities/updating/own-versions.md) comes in names it.

A crash asks nobody. What the owner would miss is therefore better written when it changes. Before a workspace switch the main part goes on running, and only the window starts anew. For that, the window part has `ui.registerLeaveGuard`; it is not asked at the exit. A switch ends nothing that runs in the main part, so a plugin whose work goes on hands it over in this guard and answers yes, as Terminal does.

A plugin may say that something of its own runs or waits in a workspace (`ui.reportWorkspaceStates`). The host keeps the last report of each plugin (`WorkspaceStatesService`), and the Shell draws it on the workspace's icon. The host does not know what it is about, and the report goes with the plugin.

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| Discovered plugins and their status | Memory, both processes | Built again at each start |
| Registrations of each plugin, with their removal calls | Memory, both processes | Until the plugin is switched off, fails or Drey ends |
| Settings of a plugin | A file per plugin in the user data folder | A missing file reads as empty. A damaged one is set aside first, as `config.json.corrupt-` and the time. One that another program holds stays as it is: it reads as empty for now, and nothing is saved while that lasts. A value that a side of the plugin asked for in that time is not saved over until that side has read it. The owner is told |
| Installed plugin packages | The user data folder | Lost ones must be installed again; shipped ones are unaffected |
| What was fetched for building plugins | The computer's folder of Drey, not the roaming one | Fetched again at the next new plugin |
| Which plugins are off, or on against their default | The application settings | If lost, each plugin follows its default |

### Rules

| Rule | Why | Held by |
|---|---|---|
| Plugins and the core meet through registries and the SDK ([INV-SYS-04](../../README.md#inv-sys-04-the-core-and-the-plugins-meet-only-in-registries-and-the-sdk)). | Each plugin can be switched off. | `eslint.config.mjs` |
| Use the host's editor library instances in a plugin. | A second copy breaks the editor silently. | `eslint.config.mjs` |
| Each registration returns a way to remove it, and the host records it. | A failed or switched-off plugin must leave nothing behind. | `plugin-disable.spec.ts` for the window, `plugin-host.spec.ts` for tools on the MCP server; *nothing* for the other registries of the main process |
| A new ability in the SDK raises its minor version. From 2.0 on, a removed or changed one raises the major; until then the minor. | A plugin is released on its own, and its manifest names the version it needs. | `versions.spec.ts`, only that the version matches the newest one described in the comments; for a removal *nothing* |
| A text area belongs to one owner: the core or one plugin. | Two plugins would overwrite each other's texts. | `plugin-catalog.spec.ts` |
| An installed plugin does not replace a shipped one. | The owner would run other code than Drey's without knowing. | `plugin-discovery.spec.ts`, `crew-package.spec.ts` |
| An interrupted installation loses no settings. | They lie in the folder that is replaced. | `plugin-exchange.spec.ts` |
| The plugin with the id `tickets` alone may name the route of a harness for the repository tools (`ROUTE_CLAIM_PLUGIN`). | The claim can open repositories marked *Private*. The id stands in the code and not in a manifest, because any plugin could declare it there. | `released-repo-tools.spec.ts` |
| Save nothing in `onWillQuit` or `deactivate`. | Drey waits two seconds at most, then the writing is cut off. | *nothing* |
| The start and the end of a plugin have a limit. | One plugin that hangs would hold up Drey. | `plugin-lifetime.spec.ts` of both processes |
| A second registration under a taken id is refused, never put in the place of the first. | Which one counts would depend on the order of the start. | the spec of each list |
| Do not write over a settings file of a plugin that could not be read, unless a copy exists. | The plugin would replace good settings with defaults. | `plugin-config-store.spec.ts` |
| The terminal plugin alone may register a command runner. | It owns the shells. | `command-runner-slot.spec.ts` |
| One provider answers search, and one answers tasks. | Two answers would contradict each other. | `plugin-host.spec.ts` |
| What Drey's question names is what is installed, and no plugin can answer it. | The package may come from code a model wrote. | `asked-installs.spec.ts` for the package, `plugin-installer.spec.ts` for the file picked in the settings; for the answer *nothing* but the form of the dialog |
| A project that is not finished leaves nothing. | A half made workspace looks like a whole one. | `plugin-projects.process.spec.ts` |
| An entry path or a package path does not leave the plugin folder. | A package must not write elsewhere. | `plugin-discovery.spec.ts` for entry paths, `plugin-package.spec.ts` for package paths |

## Architecture decisions

**Plugins run inside Drey's processes and are trusted.** The owner chose this model over an isolated process, which keeps the interface simple and fast. The price is that a faulty or hostile plugin is not contained; nothing in a manifest restricts it. ([ADR-0044](../../../09_architecture_decisions/0044-runtime-plugin-system.md))

**Two fixed channels instead of channels per plugin.** Free channel names through the bridge would be a security risk for no gain. The price is that the host has to route and check each call itself. ([ADR-0044](../../../09_architecture_decisions/0044-runtime-plugin-system.md))

**The version gate is the version a plugin needs.** Plugins are released on their own, so a manifest names the lowest major and minor version of the SDK, and if need be of Drey, and the host refuses the rest in words. The price is that every removal is a new major version, for which each plugin must be released again, and that nothing checks whether a removal was counted ([chapter 11](../../README.md#11-risks-and-technical-debt), row 13).

**Window parts are activated before the first screen.** Stored layouts and tabs name what plugins register, so the registries have to be complete first. The price is that each plugin's start delays the window. ([ADR-0044](../../../09_architecture_decisions/0044-runtime-plugin-system.md), [ADR-0061](../../../09_architecture_decisions/0061-window-first-startup.md))

**Installing, removing and switching on need a restart.** Discovery and activation run once at start, and a live round would touch each registry for a rare action. Switching off takes the window part away at once, while the main part runs until the next start. ([ADR-0044](../../../09_architecture_decisions/0044-runtime-plugin-system.md)) Pia is the exception: her switch holds at once in both processes. ([ADR-0219](../../../09_architecture_decisions/0219-pia-is-switched-by-the-switch-of-her-plugin-at-once.md))

**A plugin may ask for an installation, and only the owner says yes.** A plugin that writes plugins would else send him to look for a file at each try. The price is a question that names a package but cannot say what its code does. ([ADR-0197](../../../09_architecture_decisions/0197-drey-makes-a-plugin-project-and-a-plugin-may-ask-for-an-installation.md))

**One press installs a plugin of the publisher, without a question.** Address and list are fixed in the program, and the owner's own access reads them. The price is that whoever can write to that repository ships code to everybody who presses. ([ADR-0233](../../../09_architecture_decisions/0233-drey-offers-the-publishers-own-plugins-from-a-private-repository.md))

**The dev kit is part of the package.** A development version and a version of the owner's own have no release to fetch it from. The price is about 26 MB more in the installer. ([ADR-0197](../../../09_architecture_decisions/0197-drey-makes-a-plugin-project-and-a-plugin-may-ask-for-an-installation.md))

## Risks and technical debt

- Plugins are not contained ([chapter 11](../../README.md#11-risks-and-technical-debt), row 1), and a shipped plugin cannot be updated alone (row 12).
- For a failing main part, a unit test covers only that it is marked failed and that its tools leave the MCP server, not its other registrations.
- `PluginHost`, `PluginApiFactory` and the two contract files (`plugin-api.ts`, `main-plugin-api.ts`) are very large, and no size rule holds for them ([guards](../../concepts/guards.md#deviations-and-debts)).
- The interface object of the window grows with each feature that a plugin needs, so the SDK mirrors much of the core.
