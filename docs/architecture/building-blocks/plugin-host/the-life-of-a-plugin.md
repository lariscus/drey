# The life of a plugin

A folder lies on the disk. An hour later it is a panel, a command and a page in the settings, and tomorrow you switch it off and all of that is gone. What happens in between? What can a plugin rely on, and what does it owe in return?

[Plugin host](README.md) names the parts that take part here. This page follows one plugin from the first look at its folder to its removal. We take *Backlinks*, which lists the notes that link to the open one. How to write a plugin is in the [guide for authors](../../../../plugins/AUTHORING.md).

## The idea

**A plugin has two lives.** One part runs in the main process and may touch files. The other runs in the window and draws. They start one after the other and can also end at different times. Most surprises come from this: you switch Backlinks off, its panel disappears at once, and its main part goes on listening until the next start.

**Everything a plugin gives is a registration, and each one can be taken back.** The host notes every registration. So it can clean up behind a plugin that has crashed and can no longer do it itself.

**A plugin that fails takes nobody with it.** It is set aside with its error, and the next one is started. A plugin that does not finish its start is set aside too, after 30 seconds.

**What is there is decided once, at the start.** During a session no plugin is added. That is why installing, removing and switching on wait for a restart. Only [Pia](#switched-off-and-on) is switched during a session.

## The stations

```mermaid
stateDiagram-v2
    state "in the list" as Known
    state "active" as Active
    state "disabled" as Off
    state "incompatible" as Old
    state "failed" as Failed
    state "window part gone,<br/>main part runs" as Half
    [*] --> Known: folder with a valid manifest
    Known --> Off: you have switched it off,<br/>or it is off by default
    Known --> Old: built for another major version
    Known --> Active: catalog read, both parts started
    Known --> Failed: catalog or main part broken,<br/>or its start takes too long
    Active --> Failed: window part broken
    Active --> Half: you switch it off
    Half --> Off: next start
    Active --> [*]: Drey ends
```

*The words are those of `PluginStatus`. "Window part gone" is no status of its own; `PluginCatalogService` remembers it until the restart.*

A folder without a valid manifest does not appear in the list at all. So if your plugin is missing in the settings, look into the log. It says what is wrong with the manifest, or that it cannot be read. If `plugin.json` is missing, it says nothing, because Drey takes such a folder for something else.

## Who takes part

| Component | Decides | Does not decide |
|---|---|---|
| `discoverPlugins` | which plugins there are, and with which status they begin | whether they work |
| `validateManifest` | whether `plugin.json` has the right form | whether the version fits |
| `PluginHost` | the order of the main parts, and what becomes of one that fails | |
| `PluginHostService` | the same for the window parts | |
| `PluginApiFactory` | what a window part can do, and that each registration is noted | |
| `LiveSwitch` | when the main part of Pia ends and starts during a session | the same for any other plugin |
| `PluginCatalogService` | what the settings show: the list, what is switched off, whether a restart is due | |
| `PluginInstaller` | whether a package may be installed, and how it takes the place of the old one | when it runs: at the next start |
| `PluginConfigStore` | how the settings of a plugin are read and written | what is in them |

## Found

At each start `discoverPlugins` looks into up to three folders, in this order:

1. the plugins that came with Drey,
2. `plugins` in the user data folder, where you install others,
3. one more folder for development, if the variable `DREY_EXTRA_PLUGIN_DIR` names one.

If two have the same id, the one from the development folder wins, because the variable named it for this start; a packaged Drey says so in a notice when that replaces a shipped plugin. Otherwise the first wins, so an installed plugin never replaces a shipped one.

Nothing of the plugin runs yet. The host reads only `plugin.json` and checks:

- Is the form right, and does the id match the name of the folder?
- Do all paths stay inside the folder?
- Have you switched the plugin off, or is it one that starts switched off, such as Terminal?
- Does this Drey have the version of the interface (`PLUGIN_API_VERSION`) and of Drey that it needs?

After that `readPluginCatalog` reads the texts that the plugin shows. A plugin without texts of its own is fine. One with a broken catalog is set aside, because its buttons would have no labels. So is an installed one whose texts meet the area of a plugin that goes before it.

## Activated

```mermaid
sequenceDiagram
    participant H as PluginHost
    participant M as Backlinks, main part
    participant S as PluginHostService
    participant W as Backlinks, window part
    participant A as Application
    H->>H: discoverPlugins
    loop each plugin, in the order of its folder name
        H->>M: activate, with its context
        M->>H: tell me about saves, here are my methods
        M-->>H: done
    end
    S->>H: which plugins are there? (waits until all are done)
    par all at once
        S->>S: load the code of the window parts
    end
    loop each plugin, in the same order
        S->>W: activate, with its interface object
        W->>S: here is a panel
        W-->>S: done
        S->>S: add its stylesheet
    end
    S->>A: now draw the first screen
    A->>M: first refresh: read your notes
```

**The main part comes first.** `PluginHost` starts one main part after the other: the shipped ones by name, then the installed ones. A later one can therefore see what an earlier one has registered, but should not count on it, because any plugin can be switched off.

**A plugin whose main part has failed gets no window part.** Its panel would only show errors.

**The code of the window parts is loaded all at once**, which saves time, but they are activated one by one. Otherwise the order of the entries in a menu would change with each start.

**The application waits for this.** The stored layout says "Backlinks stands on the right". If Backlinks had not registered its panel yet, the layout would have a hole. For this reason a plugin should only register in `activate`, and read its data later. Backlinks builds its index when the first refresh arrives. How the start goes on is on [How Drey starts and ends](../../concepts/start-and-end.md).

After the plugins the same host activates the part of the core that draws conversations. It is built like a plugin but is none, and you cannot switch it off.

### A plugin fails

If `activate` throws, the host takes back all that the plugin has registered up to there. In the settings it stands as failed, with its error. Drey does not try it again before the next start. If only the window part fails, the main part goes on.

What the plugin did past the host stays: a clock it has started, a program it has launched. Nobody has written that down. So start such things last.

**If `activate` does not come to an end, Drey goes on after 30 seconds** (`PLUGIN_START_LIMIT_MS`), in both processes. The time counts from the loading of the code. The plugin is then treated like one that has failed, with "its start did not end within 30 seconds" as the error. Until then the window stays empty, because it waits for its plugins.

Such a start can still end later. The plugin does not come back then, because half of its registrations are gone already. The host takes back at once whatever it still registers, calls its `deactivate` once so that it can end what it has begun, and writes it into the log. If Drey ends first, `deactivate` of the main part is called then. It stays off until the next start.

The limit does not help against a plugin that computes without a pause. It holds the whole process, the clock of the host included.

## Running

**The two parts talk through the host.** A call goes to the method that the main part has registered with `ctx.ipc.handle`. If it throws, the window part gets the error. An event goes the other way and is lost if nobody listens. [A call across the two processes](README.md#a-call-across-the-two-processes) shows it.

**The host tells a plugin** when a note was saved, when a vault has changed, when another document is in front, when text was typed or selected, and when something lies over the window, so that a drawn web page has to make room. If a listener throws, this is logged, and the next one is called.

**A save waits for each save hook in turn.** This is the only place where a running plugin can hold up your work. So a hook returns at once and does its work afterwards.

**Settings** are written by `ctx.config.set`, one change after another, so that two changes do not erase each other. They lie in the user data folder, also for shipped plugins.

**A new window.** If you switch the workspace, the window loads anew. All window parts end and start again, while the main parts go on. They must therefore not assume that the window they talk to is the first one. They hear of the change of the workspace as a change of the vaults. What runs in a main part goes on: a request that a model is answering keeps the vaults it began with and gets none of the project opened meanwhile.

## Switched off and on

You take the check mark away. Settings are saved by themselves, so there is nothing more to press.

1. The choice goes into the application settings: into `plugins.disabled`, or out of `plugins.enabled` for a plugin that is off by default.
2. `PluginCatalogService` calls the host, and the **window part ends at once**. All its registrations are taken back, then its `deactivate` runs, then its stylesheets go.
3. **The main part runs on until the next start.** Backlinks keeps its index up to date for nobody. That costs a little, but does no harm. The settings say that a restart is due, and in the row of the plugin what still runs, its part in Drey Service included. [That part ends at the next start](../drey-service/starting-and-finding.md#the-plugin-of-a-part-is-switched-off).

*Why not both?* The main part of a plugin can have changed much that nobody can take back safely while others are using it: tools for models, search, running programs. A restart is certain, and it is needed rarely.

Switching on needs a restart, because activation takes place only once.

**Pia is the one exception.** Her plugin, `assistant`, follows its switch at once, off and on, in both processes. `LiveSwitch` ends or starts the main part as soon as the settings are saved, one switch after the other. A question about plugins waits until it is done. [Why](../../../09_architecture_decisions/0219-pia-is-switched-by-the-switch-of-her-plugin-at-once.md)

## Updated

**The shipped plugins come with Drey** and are replaced together with it. There is no way to update one of them alone.

**An installed plugin** is updated by installing a package with the same id. `PluginInstaller` works through this:

```mermaid
flowchart TD
    Z["Package, chosen by you,<br/>from the publisher's list<br/>or handed over by a plugin"] --> C{"Manifest right,<br/>version fits, all files<br/>there, no path that<br/>leads outside, no name twice?"}
    C -->|no| X["Refused, with a reason.<br/>Nothing has changed"]
    C -->|yes| B{"Id of a<br/>shipped plugin?"}
    B -->|yes| X
    B -->|no| Q{"Handed over:<br/>do you say yes?"}
    Q -->|no| X
    Q -->|"yes, or not handed over"| U["Unpack into a folder<br/>beside it, with what the<br/>plugin and you saved"]
    U --> R["Rename the old folder,<br/>put the new one<br/>in its place"]
    R -->|fails| K["The old folder<br/>goes back"]
    R --> N["Runs after<br/>the next start"]
```

*A step that fails is undone; what a crash cut off is settled at the next start (`plugin-exchange.ts`). A package may have 256 MB, and 1 GB unpacked.*

A program in the package gets its execute bit from the zip, which Linux and macOS need to start it. The settings show the version of an installed plugin, and the commit it was built from if its manifest says one (`build`).

The code that is running stays in memory until the restart. But what it loads later, for example a part of its page, already comes from the new folder. So restart soon.

A plugin of the publisher's list says by itself that there is a newer version: `OfferedPlugins` compares the list with what is installed, and *Update* fetches the package. For any other plugin you get the package yourself.

A package has no signature. You choose it, press *Install* in the card *From Lariscus*, where its hash has to be the one of the list, or say yes to Drey's question when a plugin hands it over (`ctx.plugins.install`), and it gets all the rights that Drey has ([plugins are trusted](README.md#architecture-decisions)).

## Removed

*Remove* moves the folder of an installed plugin to the recycle bin, together with its settings. If that does not work, for whatever reason, it is deleted. The plugin still runs until the restart. If it writes a setting in this time, a folder with nothing but `config.json` comes into being. It does no harm, because without a manifest it is no plugin.

What a plugin has made in your notes stays. That is yours.

Shipped plugins cannot be removed, only switched off.

## Drey ends

Before the window closes, each plugin may write and may object. After that the plugins end all at once, first their registrations and then `deactivate`, and Drey waits two seconds at most, counted from when all have been called. The tools of a running answer change nothing any more from then on. The order is on [Drey quits](README.md#drey-quits).

## What each side can rely on

| The host guarantees | The plugin must |
|---|---|
| Your main part is active before your window part starts. | register everything in `activate`, and end it quickly |
| What you register is taken back when you are switched off or fail. | take back in `deactivate` what it has built beside the interface: clocks, elements in the page, programs |
| Your error stops nobody else. | end `activate` within 30 seconds, or it counts as failed |
| Your settings are never overwritten because they could not be read. | cope with a setting that is missing |
| You are asked before the window closes (`flush`, `registerQuitGuard`). | save when something changes. `onWillQuit` and `deactivate` are only for ending what runs |
| The interface keeps its form within a major version. **Today** members are also removed in a minor version ([decisions](README.md#architecture-decisions)). | accept that another plugin is not there |

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **Each new registration in the interface goes through `track`**, the function with which the host notes how to take it back. | It would remain after the plugin has gone. | `plugin-disable.spec.ts` in the window, `plugin-lifetime.spec.ts` for one of the main process, for the others *nothing* |
| **A plugin that fails leaves nothing behind**, its stylesheet included. | Its rules would change the look of all others. | `plugin-disable.spec.ts` |
| **No code of a plugin runs before the checks are over.** | A plugin that is switched off would still have done something. | `plugin-discovery.spec.ts` for the checks |
| **A request from the window about plugins waits for `activationDone`.** | The window would see half of the plugins. | *nothing* |
| **Pia's main part can end and start again in one session.** | Her switch does it. | `live-switch.spec.ts` |
| **An update stops before it replaces the folder if the settings cannot be read.** | They would be gone. | `plugin-installer.spec.ts` |

## What is not good yet

- **On Windows a plugin whose own program is running can be neither updated nor removed.** The folder cannot be renamed then. Drey says so and changes nothing; you have to end the program yourself.

## Architecture decisions

- [Plugins at run time](../../../09_architecture_decisions/0044-runtime-plugin-system.md)
- [Pia's switch holds at once](../../../09_architecture_decisions/0219-pia-is-switched-by-the-switch-of-her-plugin-at-once.md)
- [The window comes first](../../../09_architecture_decisions/0061-window-first-startup.md)
