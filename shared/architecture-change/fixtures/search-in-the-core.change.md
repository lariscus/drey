# Search is a part of the core

### Architecture change

- verdict: changes
- why: Search belongs to the plugin Tags today. Who switches Tags off has no search and no list of tasks.
- asks: block; missing: "Search is a part of the core, but it is started by PluginHost and PluginHostService, before the first plugin."
- gone: TagIndex: SectionIndex takes its place
- new: SectionIndex in electron/search; decides: which sections of the notes are found; not: what is done with a hit
- gone: SearchSession
- new: SearchSession in src/app/search; decides: which hits the panel shows for what you typed
- gone: FindModeRegistry: Tasks has a panel of its own, so no list is hung into the search any more
- gone: createTasksFindMode
- new: TasksPanel in plugins/tasks/renderer; decides: which tasks are shown and in which order
- change: plugin in plugins/tags/main/index.ts: does not bring the index any more
- change: plugin in plugins/tasks/renderer/index.ts: gives its list a panel of its own
- change: PluginHost.discoverAndActivate: starts Search before the first plugin
- change: PluginApiFactory: a plugin cannot add a mode to the search any more
- decision: ADR-0044 fits: Search registers through the same lists as a plugin
- decision: new: Search is a part of the core, and Tasks a panel of its own

<!-- page: docs/architecture/building-blocks/plugin-host/README.md -->

```markdown
### `DocKindRegistry` and its neighbours: the lists of the window

These are the lists that the plugin host keeps itself. The most important ones are `DocKindRegistry` for the kinds of tabs, `EditorExtensionRegistry` for extensions of the editor, `MenuContributionsService` and `ToolbarContributionsService` for menu and toolbar entries, and `ConversationTargetsService` for conversation partners. Smaller ones of the same kind hold frontmatter views, status items, section marks, the line above a note, and the hand-over of a document to a builder. A list attaches no meaning to its entries; whoever draws or asks does. Most hold only entries of plugins; the core adds a few kinds of tabs and status items of its own. The lists of panels, commands and settings pages belong to the Shell.
```

<!-- page: docs/architecture/building-blocks/plugin-host/README.md; before: ### `buildVaultContext` and `buildLlmContext`: what a main part may do -->

```markdown
### Parts of the core that start like a plugin

Search is a part of the core, but it is started by `PluginHost` and `PluginHostService`, before the first plugin (`baseParts`). So it gets a `MainPluginContext` and a `DreyPluginApi` and reads and writes through the same guards as a plugin. It is in no list of plugins, has no folder and cannot be switched off. As the first to register, it holds the one place for a `SectionSearchProvider`; a plugin that wants it is refused.
```

<!-- page: docs/architecture/building-blocks/plugin-host/README.md -->

```markdown
### `DocumentRoutes` and its neighbours: what plugins share

This is what plugins put into the main process for others: one provider for tasks, save and change hooks, the companion provider, the command runner (`CommandRunnerSlot`), claims on documents (`DocumentRoutes`) and on managed vaults (`ManagedVaults`), and each plugin's settings file (`PluginConfigStore`). `PluginHost` itself holds the ones without a class of their own. As in the lists of the window, a second registration under a taken id is refused and logged, and the first stays (`refuseTaken`). The host is the go-between, so the plugin that offers and the plugin that asks do not know each other ([where plugins meet](../plugins/README.md#where-plugins-meet)).
```

<!-- end of pages -->
