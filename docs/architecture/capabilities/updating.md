# Updating Drey

Some seconds after a start a box says that a new version is there. You are in the middle of a note. What happens if you say yes, what stays as it was, and what did Drey tell anybody to find this out?

## The idea

**Drey looks by itself, and does nothing else by itself.** It may ask once after a start whether there is a newer release. Downloading, installing and restarting each need your word.

**The releases on GitHub are the source for everybody.** The library `electron-updater` finds, downloads and checks the file. Drey decides everything around it: when to look, what to ask, when to install.

**Installing is a normal close.** Drey asks about unsaved documents as it always does, and only when the window is really gone does the installer run. Before that, Drey Service is made ready: if the new Drey has the same service it goes on, otherwise it hands over its work and leaves.

## What your installation can do

| Installed as | What an update does |
|---|---|
| Windows setup | downloads, installs, starts Drey again |
| Linux AppImage | the same |
| Linux `.deb` | tells you, and opens the releases page. Your package manager owns this installation |
| Windows portable, macOS, a development run | cannot update itself and never looks. If you ask, a box says so; Settings has a button to the releases page |

## Stable or Development

Settings offers one choice, *Versions*. Its third value, *My versions*, is for whoever builds Drey: [versions of your own](updating/own-versions.md) tells it, with its way back. This page is about the other two. *Stable* is the default and gets releases. *Development* gets the newest state there is: a pre-release of the same repository, with a version such as `0.10.0-dev.20261224.57`, or a release that is newer than it. The choice changes only what the look finds. The questions stay the same.

`electron-updater` asks GitHub either for the release marked as the latest, or for the newest pre-release of one name, and then no longer for a release. `ReleaseLookup` therefore asks both for Development and takes the newer. For Stable it never asks for a pre-release, and refuses one that is marked as the latest by mistake.

**Drey never goes back to an older release.** Whoever returns to Stable on a development state keeps it until a newer stable version is out, and Settings says so. An older Drey may not be able to read what a newer one wrote. A development state that was found or downloaded, but not installed, is dropped with the choice.

Where Drey cannot update itself, the choice is greyed; a `.deb` hears of stable versions only.

**A plugin that would stop is named first.** A plugin installed on its own, such as Crew, says which plugin SDK it needs. The data of a release says which SDK its Drey has. If a plugin runs now and would not run then, the question before the download and Settings name it. If the release does not say its SDK, Drey says nothing about plugins.

## Who takes part

```mermaid
flowchart LR
    W["Settings, Help menu,<br/>status bar"] -->|IPC| US["UpdateService<br/>main process"]
    T["10 s after start"] --> US
    US -->|"Stable, Development"| RL["ReleaseLookup<br/>which release"]
    US -->|"My versions"| OS["OwnVersionSource<br/>your folder"]
    RL --> EU["electron-updater<br/>transport"]
    US --> PH["PluginHost<br/>plugins that would stop"]
    EU --> GH["GitHub releases"]
    US --> D["system dialogs"]
    US --> AC["AppConfigStore<br/>switch, choice, skipped version"]
    US --> MW["main window<br/>close, then install"]
    MW --> UH["UpdateHandover<br/>Drey Service goes on<br/>or hands over"]
```

| Component | Decides | Does not decide |
|---|---|---|
| `UpdateService` in the main process | the whole flow, its questions and its state | how a file is fetched |
| `ReleaseLookup` | which release is offered: the newest one the choice allows | whether the user is asked |
| `OwnVersionSource` | which version of your own is offered, and how it comes in and goes back | when Drey closes |
| `electron-updater` | how releases are read, the download and its check | anything unasked: automatic download and install at quit are switched off |
| `UpdateService` in the window | what the status bar and Settings show | |
| `UpdateHandover` | how Drey Service is made ready for the installer, and whether you are asked | when the installer runs |
| `PluginHost` | which installed plugins would stop with another SDK | |
| `AppConfigStore` | keeps the switch for the look at start, the choice of versions and the skipped version | |

## The flow

```mermaid
sequenceDiagram
    participant Y as You
    participant U as UpdateService
    participant G as GitHub
    participant W as Window
    participant S as Drey Service
    U->>G: is there a newer release?
    G-->>U: version
    U->>Y: Download, Skip this version, Remind me later
    Y->>U: Download
    U->>G: the files
    G-->>U: downloaded and checked
    U->>Y: Install and restart, or Later
    Y->>U: Install
    U->>W: close
    W->>Y: unsaved documents?
    alt the release has the same service
        W->>S: an update comes, go on
    else
        W->>S: hand over and leave
        S-->>W: the process is gone
    end
    W-->>U: closed
    U->>U: at quit, run the installer
    U-->>Y: Drey starts again
```

**Only a newer version counts.** Versions are compared in the order of SemVer: a development state comes after the one before it and before the release it leads to. A release with an unexpected name is not offered.

**Three answers.** *Remind me later* keeps nothing: the next start asks again. *Skip this version* silences the question at start for this version only. A newer one is asked about again, and a check that you start always tells you.

**The download is small when it can be.** Only the changed parts of the installer are fetched; if that does not work, the whole file is. The file is compared with the checksum of the release.

**Later means later.** Nothing is installed when you simply quit. Settings offers the installation as long as Drey runs; after a restart the flow begins with a new look.

**Cancel at the question about unsaved documents** and Drey stays open.

**The service comes last.** It is asked after your documents and the plugins, so nothing is handed over for an update you cancel there. Then `UpdateHandover` keeps Drey from starting one. On Linux nothing ends the running service: it hears of the update and stays, and the new Drey asks it to hand over if it brings another one.

**The installer is visible.** It is the same one that installed Drey, so Windows may warn that the publisher is unknown: the programs are not signed.

## When it goes wrong

| What fails | What you see |
|---|---|
| The look at start (no network, a proxy) | no box. Settings shows that the check failed, and the log has a line |
| A check that you started | a box with the reason and a hint to the releases page |
| The download | the Updates section in Settings, under *About*, shows the error |
| This installation cannot update itself | a box that says so, when you ask |
| Drey Service refuses to hand over, or has not left after 20 seconds | a box with the reason: *Wait*, *Install anyway*, which cuts its work off, or *Cancel*. *Wait* asks again, and the box comes back after 20 seconds |
| The installer cannot be started at quit, or you cancel it | nothing. A line in the log. The work that was handed over goes on at the next start of Drey |

A check that you start and that finds nothing new shows a short line in the status bar, no box. A check is not started while one runs or a download is under way. The state of the flow is held in memory: what Drey knows about a found version is gone after a restart, and the next check finds it again.

## Where a development state comes from

A person starts the workflow `CI` by hand and ticks *development*. Nothing else starts it. It is the build of a release, with the same jobs and tests, and three differences:

- The version is made from the commit and the run: `0.10.0-dev.<day of the commit>.<number of the run>`. It leads to the next minor version, or to the version in `package.json` while that one is not released.
- The packages go on a pre-release at once, not on a draft.
- The text of the release is one fixed sentence.

Old states are not deleted by themselves. Whoever deletes one deletes its tag too (`gh release delete v<version> --cleanup-tag`). A missing old state costs those who run it one full download instead of a small one.

## What survives

An update replaces the program. Your notes are in your folders, and everything Drey keeps about you is in its user data folder: settings, versions of notes, the session with unsaved text, installed plugins. Both are apart from the program. A newer Drey reads what an older one wrote ([When a stored format changes](../concepts/stored-formats.md)).

On Windows Drey Service runs from a folder of its own, which the installer does not touch. The data of a release says which service it has. If it is the one that runs, with the same parts, the service goes on and running agents of Crew notice nothing. The new Drey connects to it.

If the new Drey has another service, the running one hands over its work before the installer runs. The new Drey starts it again, and the agents go on there, in the same conversation. In between they pause: as long as the installer is open and Drey starts. [How the service leaves](../building-blocks/drey-service/leaving-and-handing-over.md#you-install-an-update) tells both ways.

The service of a development checkout is not touched. The new Drey treats it as at any start.

## What is sent

The check and the download are requests to GitHub for the releases of Drey. No note, no setting and nothing about your vaults goes with them. The requests name no installation either: the library writes a random number to a file in the user data folder (`.updaterId`), and Drey keeps it out of the requests (`withoutStagingId`).

The look at start is the one thing in this flow that happens without you, and *Check for updates on start* switches it off. It is on unless you do.

With the look at start, and under the same switch, goes one for the publisher's own plugins ([`OfferedPlugins`](../building-blocks/plugin-host/README.md#offeredplugins-the-publishers-own-plugins)). Your Git asks GitHub for their list, with the account it is signed in with. No note and no setting goes with it, and nothing is installed without a press.

Crew's part of Drey Service is another matter: it reads how much of its allowance an account at a model provider has used.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| Nothing is downloaded or installed unasked | It is your computer and your connection | `update-service.spec.ts` |
| Installing goes through the ordinary close | No unsaved text may be lost to an update | `update-service.spec.ts` |
| The installer runs only after a service that has to go has left, or on your word | Its work would be cut off | `update-handover.spec.ts`, `main-window.spec.ts` |
| Stable is never offered a pre-release, and GitHub never leads to an older version | Data of a newer Drey may be unreadable for an older one | `release-lookup.spec.ts` |
| A failed look at start stays quiet | It must not disturb a start without network | `update-service.spec.ts` |
| A new request that leaves the computer unasked needs a decision of the owner | Nothing leaves unasked | *nothing* |

## Where a change goes

- The flow and its questions: `UpdateService` in `electron/updater`.
- What happens to Drey Service before an update: `UpdateHandover` in `electron/service`, the one place.
- Which release is offered: `ReleaseLookup` in `electron/updater`.
- Versions of your own: `electron/own-versions`.
- Comparing versions and the releases address: `shared/updates.ts`.
- What is built and published: `electron-builder.yml`, `.github/workflows/ci.yml`.
- The version of a development state: `scripts/development-version.mjs`. The SDK and the service's stamp in a release's data: `scripts/release-info.mjs`.

## Architecture decisions

- [ADR-0074](../../09_architecture_decisions/0074-github-releases-auto-update.md): updates from GitHub Releases, asked before download and install.
- [ADR-0233](../../09_architecture_decisions/0233-drey-offers-the-publishers-own-plugins-from-a-private-repository.md) (proposed): the publisher's own plugins come from a private repository, looked for with the update check.
- [ADR-0157](../../09_architecture_decisions/0157-development-states-are-pre-releases.md) (proposed): the owner may choose development states, which are pre-releases.
- [ADR-0165](../../09_architecture_decisions/0165-own-versions-come-as-updates-with-a-way-back.md) (proposed): versions of your own come from a folder, with a way back.
- [ADR-0164](../../09_architecture_decisions/0164-drey-service-runs-from-a-folder-of-its-own.md) (proposed): an update leaves a service alone that it does not change.
- [ADR-0023](../../09_architecture_decisions/0023-windows-packaging-electron-builder.md): how the programs are packaged.
