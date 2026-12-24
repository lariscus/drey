# Plugin host

## Building block view

### `DocKindRegistry` and its neighbours: the lists of the window

These are the lists that the plugin host keeps itself. The most important ones are `DocKindRegistry` for the kinds of tabs, `EditorExtensionRegistry` for extensions of the editor, `MenuContributionsService` and `ToolbarContributionsService` for menu and toolbar entries, and `ConversationTargetsService` for conversation partners. Smaller ones of the same kind hold frontmatter views, status items, section marks, the line above a note, and the hand-over of a document to a builder. A list attaches no meaning to its entries; whoever draws or asks does. Most hold only entries of plugins; the core adds a few kinds of tabs and status items of its own. The lists of panels, commands and settings pages belong to the Shell.

### `PluginHost`: plugins in the main process

`PluginHost` imports each main part, calls its start function and measures the time. If that throws, or does not end within 30 seconds, it removes what the plugin had registered and marks it failed, and the others go on ([A plugin fails](the-life-of-a-plugin.md#a-plugin-fails)). It routes each call from the window to the method the plugin registered, and it serves a few methods of its own, under a reserved prefix, for settings, model calls, search, budgets and saving a picture. At quit it asks the plugins' guards, which may cancel, and then starts their cleanup ([Drey quits](#drey-quits)).

### Parts of the core that start like a plugin

Search is a part of the core, but it is started by `PluginHost` and `PluginHostService`, before the first plugin (`baseParts`). So it gets a `MainPluginContext` and a `DreyPluginApi` and reads and writes through the same guards as a plugin. It is in no list of plugins, has no folder and cannot be switched off. As the first to register, it holds the one place for a `SectionSearchProvider`; a plugin that wants it is refused.

### `buildVaultContext` and `buildLlmContext`: what a main part may do

For each plugin, `PluginHost` builds a `MainPluginContext`, the object that the main part receives. The two largest parts of it have functions of their own: `buildVaultContext` for files and `buildLlmContext` for model calls. They bind file access, model calls and history entries to the plugin's id. When a plugin asks for all notes, it can say whether it wants to search them (`searchable`): then what git ignores is left out, and it learns which folders could not be read. Before a plugin's model call gets tools (`callTools`), the read point is asked. For a file that the plugin wants to hand to a model itself, the context offers the plugin the same question (`judgeRead`). A model call stays on the connection it was judged for.

### `DocumentRoutes` and its neighbours: what plugins share

This is what plugins put into the main process for others: one provider for tasks, save and change hooks, the companion provider, the command runner (`CommandRunnerSlot`), claims on documents (`DocumentRoutes`) and on managed vaults (`ManagedVaults`), and each plugin's settings file (`PluginConfigStore`). `PluginHost` itself holds the ones without a class of their own. As in the lists of the window, a second registration under a taken id is refused and logged, and the first stays (`refuseTaken`). The host is the go-between, so the plugin that offers and the plugin that asks do not know each other ([where plugins meet](../plugins/README.md#where-plugins-meet)).

## Runtime view
