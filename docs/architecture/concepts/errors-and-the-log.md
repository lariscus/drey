# Errors and the log

**Decision:** an error is contained in the building block where it happens, reported to whoever can act on it, and written into one log file. These are three separate duties with separate owners.

**Problem it solves:** plugins run in the same process as the core, and Drey depends on files and programs it does not control. Without containment one failing plugin would keep Drey from starting ([quality goal 5](../README.md#quality-goals)). Without one place for traces, an error in the installed program could not be examined afterwards.

## Who does what

| What fails | Contained by | Reaction | Reported to |
|---|---|---|---|
| A plugin while it starts, also one that is not done after 30 seconds | Plugin host (`PluginHost`, `PluginHostService`) | Removes what the plugin had registered; the others start. | The owner, in the settings, with the reason |
| A part of Drey Service while it starts, also one that is not done after 90 seconds | Drey Service (`ServiceParts`) | Runs on without this part; the others start. | The owner, in the settings and in the window of the service, with the reason |
| A tool that a model calls | Model connection, in the tool loop (`runToolLoop`) | Gives the error text to the model, which can try something else. | The model |
| A save | Shell (`DocSaveService`) | Keeps the text in the tab, marked as unsaved. | The owner, at once |
| Reading a settings file, of Drey or of a plugin | The store of these settings (`AppConfigStore`, `PluginConfigStore`) | Uses the defaults. Sets a damaged file aside. Leaves one that cannot be read where it is, and copies it before writing over it. What a plugin asked for in vain is not written over until it has read it. | The owner, by a dialog with the place of the copy, or the news that the file was left or could not be kept |
| Reading the list of open tabs | Shell (`SessionService`) | Brings back every tab and every unsaved text it can still read, and keeps a copy of the list. | The owner, at the start |
| A move or rename that broke off | Vault layer (`VaultManager`) | Gives the file its name back when it next lists the vault. | The owner, by a dialog that names the file |
| Something unexpected in the main process | Main process | Continues. | The owner, by a dialog that names the log file, once per session. A failed task that nobody awaited is only logged. |
| Something unexpected in the window | Shell (`LoggingErrorHandler`) | Continues. | Only the log |

The dialogs of the main process are all built in one place, `startup-reports.ts`: `reportMainProcessError` for something unexpected, `reportUnreadableConfigFiles` for settings, `reportBrokenMoves` for a move that broke off, `reportDevelopmentStandIns` for shipped plugins that a development folder replaces.

## Where the traces are

```mermaid
flowchart LR
    W["Window:<br/>messages and<br/>uncaught errors"] --> L
    M["Main process and<br/>plugins there"] -->|"warnings, errors,<br/>steps of the start"| L["Log file in Drey's<br/>user data folder"]
    S["Drey Service"] --> SL["Files of its own,<br/>per part and day"]
    LL["Requests to models"] --> MEM["Memory only"]
```

*Requests to models contain notes. Therefore Drey does not write them to the disk. A program such as Claude Code, used as a model, may keep records of its own.*

- **The log file** is written by one function, `logLine`. The core and the plugins in the main process reach it through `createConsoleLog`, which decides which level goes into the file. The window sends its messages to it with `LogService`. The file is limited to one megabyte. Then it is renamed, and a new one begins; one old file is kept. The duration of each step of the start is always written (`startupMark`).
- **A trace for slowness** is off by default. The environment variable `DREY_PERF_TRACE=1` turns it on. Then `PerfTrace` writes a line for each burst of work with the time that files, plugins and git needed.
- **Requests to models** are held by `LlmDebugLog`: only the newest ones, and only in memory.
- **Drey Service** has its own files (`DailyLogFiles`), because it also runs without Drey. It keeps the files of single days for 14 days, and one common file of up to a megabyte.

## What a building block must do

- In the main process, log through the context of the plugin (`ctx.log`), and give the level: a message without `warn` or `error` does not reach the file.
- Never write the content of a note, a prompt or a key into the log.
- Say in an error message what the owner can do. Put the technical part into the log.
- Do not swallow an error silently. If it is harmless, say in the code why.

## Rules

| Rule | Why | Held by |
|---|---|---|
| **A failing plugin does not stop the others.** | Drey must start even if one plugin is broken. | [Plugins](../building-blocks/plugins/README.md) explains the mechanism |
| **Of what a plugin logs in the main process, only warnings and errors reach the file.** | The one interesting line would otherwise drown. | `console-log.spec.ts` |
| **No note content in the log.** | People send log files to others. | *Nothing holds this.* Lines do contain the paths of notes. |

## Deviations and debts

- **An error in the window is only logged.** The owner sees that a button does nothing, but not why.
- **No rule says what the log may contain.** Paths of notes are in it, and the raw text of an error may contain more.
- **The window part of a plugin has no way to log.** Only errors that it does not catch itself arrive in the file.
