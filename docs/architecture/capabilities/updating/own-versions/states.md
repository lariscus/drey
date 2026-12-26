# The states of a change of versions

A change of versions can break off at any point: the power goes, the disk is full, an installer is cancelled, another program holds a file. This page lists what can lie on the disk then, and what each way to start does with it. [Versions of your own](../own-versions.md) tells how a change runs when nothing goes wrong.

**The rule.** Whatever lies there, you see a window, and it has a way on. Nothing that cannot be read is deleted, overwritten or called a version that worked.

## Who starts

- **Drey**: you or the helper start it. `ChangeSettlement` looks for `change.json` before anything else is read.
- **The helper**: Drey started it and ended. It installs, starts Drey and waits for its report.
- **The entry**: *Drey, last version that worked* in the Start menu starts the same helper by hand.

## What lies there

| File below `.drey-engine/versions` | Says | Written by |
|---|---|---|
| `state.json` | which version runs, and which one worked last | Drey |
| `change.json` | a change is not finished | Drey; the helper on the way back |
| `order.json` | what the helper does for the change that Drey began, and its words | Drey |
| `way-back.json` | what the entry does, and its words | Drey |
| `up-<change>.json` | the Drey of this change is up | Drey; the helper removes it |

## No change is under way

| State | What lies there | Drey starts | The entry |
|---|---|---|---|
| `never-chosen` | nothing, and *My versions* was never chosen | runs, and notes nothing | there is none |
| `worked` | the version that runs is the one that worked | runs | starts Drey. Without a window after three minutes: install again, or close |
| `worked-gone` | the same, but the program is gone | | install again, or close |
| `worked-gone-no-installer` | the same, and no installer is kept | | says that Drey has to be installed |
| `newer` | another version runs than the one that worked | runs | asks whether to go back |
| `newer-gone` | the same, but the program is gone | | asks whether to go back |
| `notes-unreadable` | `state.json` cannot be read | runs, and says that your own versions rest | asks whether to go back: it does not need these notes |
| `way-back-unreadable` | `way-back.json` cannot be read | runs, and writes it again | says which file, and changes nothing |

## A change is not finished

| State | What lies there | Drey starts | The helper goes on |
|---|---|---|---|
| `install-not-begun` | the old program, and no helper works | drops the change, and says that nothing was installed | |
| `install-underway` | the helper works | says so, and closes | |
| `install-ran` | the new program | puts the plugins in place, notes the version, and reports | waits for the report. Without one after three minutes: go back, wait, or the log |
| `install-cancelled` | the installer ended with an error, the old program is there | runs | drops the change and starts Drey |
| `install-broke-off` | the installer left no program | | install again, go back, or close |
| `drey-stays-open` | Drey did not end | | drops the change, and says that Drey is still open |
| `package-changed` | the new program, and the kept package of a plugin is another one | notes what is there, and says which plugin did not come | |
| `back-ran` | the older program | puts the plugins and the settings back, and reports | |
| `back-package-changed` | the older program, and the kept package of a plugin is another one | returns the settings, does not call it a version that worked, and says so | |
| `stuck` | a file is held, or the copy of the settings is gone | asks: try again, or start as it is. Then the change ends, what is there is noted, and Drey reports | |
| `stuck-disk-full` | nothing can be written | asks the same. As it is: the change stays, your own versions rest, and the report is tried until it is written | |
| `stuck-then-space` | the start after `stuck-disk-full`, with settings changed meanwhile | puts the settings of now aside, finishes the change, and reports | |
| `change-and-notes-unreadable` | `state.json` cannot be read | asks the same. As it is: nothing is touched, and Drey reports | |
| `change-unreadable` | `change.json` cannot be read | asks the same. As it is: the change ends, and Drey reports | says which file, and starts Drey |
| `order-unreadable` | `order.json` cannot be read | drops the change when nothing was installed | says which file |

The entry can also be chosen while a change is not finished. When a helper works, it says that a version is being installed. Otherwise it does what `way-back.json` says: ask whether to go back, or start or install the version that the change brings.

Some computers allow no scripts without a signature. Then *My versions* begins no change at all, and the entry says why, in a box or in a text file.

## Where a change goes

Every state has a row in `electron/own-versions/states.spec.ts` or `electron/own-versions/helper-states.process.spec.ts`. They read the names of this page: a new state without a test fails, and so does a test without a row here.
