# Versions of your own

You build Drey and use it all day. A change is ready, and you want to try it in your real work, not in a second Drey beside it. What brings it in, and what brings you back when it was a bad one, even when it does not start any more?

[Updating Drey](../updating.md) tells how an update runs in general. This page is about the third choice, *My versions*.

## The idea

**Your version comes as an update.** Drey offers it, you say yes, it closes as always and comes back with your tabs. Only the source is another one: a folder on your computer instead of GitHub. With this choice Drey asks GitHub nothing.

**A receipt makes a file a version.** Every program can put a file into the folder, a coding agent included. So nothing in it counts by itself. The command that builds a version writes a receipt with the checksum into the home of Drey Service, which is closed to agents. A file without one is not offered.

**The last version that worked stays at hand.** You mark a version as working. Until you mark another one, *Go back* leads to it, whatever you tried in between. What you wrote stays as it is. What sets up the program returns.

## Who takes part

```mermaid
flowchart LR
    MV["make-version.mjs"] -->|installer| F["folder of versions"]
    MV -->|receipt, last| H["VersionsHome<br/>.drey-engine/versions"]
    US["UpdateService"] --> OS["OwnVersionSource"]
    OS --> OV["OwnVersions"]
    F --> OV
    H <--> OV
    OV --> KP["KeptPackages<br/>copied and checked"]
    OV --> SC["SettingsCopy"]
    OV -->|starts| PS["helper<br/>own-versions-helper.ps1"]
    PS -->|installer, start| D["the new Drey"]
    D --> CS["ChangeSettlement<br/>plugins, settings"]
    CS <--> H
```

| Component | Decides | Does not decide |
|---|---|---|
| `OwnVersionSource` | what the updater sees: which version there is, the text of the notice and of the question | when Drey closes |
| `OwnVersions` | what is offered, kept and accepted, and in which order a change is prepared | what happens after Drey has ended |
| `VersionsHome` | where receipts, copies and the state lie | |
| `KeptPackages` | whether a copy is the file the receipt names | |
| `SettingsCopy` | which files are settings | |
| the helper | when the installer runs, and when it asks | anything about plugins and settings |
| `ChangeSettlement` | what is left to do when Drey starts after a change, and what is noted when that fails | whether there is a change |
| `UpReport` | when Drey counts as up: window, plugins and Drey Service | |

## A version comes in

```mermaid
sequenceDiagram
    participant Y as You
    participant D as Drey
    participant H as Helper
    participant N as New Drey
    D->>D: newest receipt, copy the files, check them
    D->>Y: notice: what is in it, what ends
    Y->>D: Install and restart
    D->>D: questions of every close, the service is made ready
    D->>D: copy the settings, write down the change
    D->>H: start
    D-->>H: ended
    H->>H: check the installer again, run it
    H->>N: start
    N->>N: check the packages, exchange plugins, note what runs
    N-->>H: I am up
```

A version of a plugin alone has no installer: the helper only starts Drey again. A version of both is one change, and nothing of it counts until all of it is there.

**Not everything is offered.** A version has to be a step ahead for at least one program and must not take another one back. One that would stop an installed plugin is held back, and Settings says which plugin. One you went back from stays quiet at the start, but a check of your own finds it.

## You go back

*Go back* in Settings asks first. The question names the settings you changed since then, never their values, and a changed key or password in a line of its own. Then the same way runs with the kept version, and this returns:

| What | When you go back |
|---|---|
| Notes, tickets, chats, unsaved text, tabs | stay |
| Settings of Drey, of the plugins and of Drey Service | return to the copy; those of now are put aside |
| Other data of a plugin | stays as the newer version wrote it |

The settings put aside lie in `.drey-engine/versions/put-aside`, the last three times. Drey does not bring a single one back: you look it up and set it again.

## The new version does not start

The helper lies outside the installation folder and needs only what Windows has. If no report comes within three minutes, it asks: go back, wait, or show the log. It never goes back by itself. The Start menu entry *Drey, last version that worked* starts the same helper by hand.

Going back it closes Drey as its window would and has Drey Service hand over. Without that the newer service would stay, because a Drey takes a newer service for the better one. If the service does not answer, the helper ends it and says that agents were cut off.

## When something breaks off

The change stands in one file from before Drey ends until the next start has settled it. The usual cases are here, and [every state with its way on](own-versions/states.md) has a page of its own.

| What happens | What you have then |
|---|---|
| A cut before Drey has ended | the old version. The next start drops the change and says so |
| The installer is cancelled | the old version, started again |
| A cut while the new Drey exchanges plugins or settings | the next start begins again. Every step can be done twice |
| You start Drey by hand meanwhile | a short message, and it closes. The helper goes on |
| A kept file was changed | nothing is installed or unpacked, and a sentence says why |
| The installer breaks off after it removed the old version | a box: install again, go back, or close. The Start menu entry offers a way on later too |
| Going back finds the kept package of a plugin changed | the older Drey with its settings, and the newer plugin. That does not count as a version that worked |
| The start cannot finish the change: the disk is full, or a program holds a file | a box with the cause: try again, or start as it is. Then the change ends, what is really there is noted, and going back stays possible |
| A note or a kept file cannot be read | Drey says so and leaves everything as it is |

**What cannot be read is unknown.** A file that another program holds for a moment is no missing one and no changed one. So only a file that is not there counts as none, and only a checksum that was read to the end counts as another one. Otherwise nothing is deleted, overwritten or called a version that worked.

Some computers forbid scripts without a signature. There the helper cannot run, *My versions* installs nothing, and the Start menu entry says why.

## Making a version

`node scripts/make-version.mjs` copies the committed code into a throw-away folder, builds and packs it without the network, starts the packed program once, and puts the installer into the folder. The receipt comes last. The installed packages are copied as real files, because electron-builder leaves packages out when `node_modules` is a link, and they must be those of the commit's lock file. `--with` takes in the package of a plugin that another command made.

The number is `0.10.0-rc.3`: the next minor version and a counter from the receipts. So a receipt is never deleted.

## Limits

- Only an installed Drey on Windows has this choice.
- A program with your rights can change the installed Drey directly. The receipt does not protect from that.
- A plugin that came with a version for the first time stays after going back.
- The first version to go back to is the Drey that runs when you choose *My versions*. Its installer comes from the copy that Windows' setup keeps, when the version in it is the same. If there is none, Settings and the notice say so.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| Only what a receipt names is offered, and it is checked before it runs | Every program can write to the folder | `own-versions.spec.ts`, `helper.process.spec.ts` |
| Each step can be done twice, each file is written beside its place and renamed | A cut must not leave half of anything | `own-versions.spec.ts` cuts between any two steps |
| Unknown is not none: a read error stops the step | A held file must not cost the way back | `not-finished.spec.ts` |
| The helper never ends without a word | It is all there is when Drey does not start | `helper-trouble.process.spec.ts` |
| Every state of a change has a window and a way on | Holes lie between the states, not in them | `states.spec.ts`, `helper-states.process.spec.ts` |
| With another choice in Settings nothing is noted | An ordinary update would count as the version that worked, and nobody kept its installer | `states.spec.ts` |
| Nothing goes back unasked | You may only be waiting for a slow start | `helper.process.spec.ts` |
| A question names settings, never values | It may be a key | `changed-settings.spec.ts` |
| The format of a receipt is only added to | Commands of other projects write it | `receipt.spec.ts` |

## Where a change goes

- The way in and back: `electron/own-versions`.
- The helper and its box: `build/own-versions-helper.ps1`, `build/own-versions-box.ps1`.
- Folder, receipt and number: `shared/own-versions`.
- How a version is made: `scripts/make-version.mjs`.

## Architecture decisions

- [ADR-0165](../../../09_architecture_decisions/0165-own-versions-come-as-updates-with-a-way-back.md) (proposed): versions of your own come from a folder, with a way back.
- [ADR-0164](../../../09_architecture_decisions/0164-drey-service-runs-from-a-folder-of-its-own.md) (proposed): what happens to Drey Service.
