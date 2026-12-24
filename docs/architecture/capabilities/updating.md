# Updating Drey

Some seconds after a start a box says that a new version is there. You are in the middle of a note. What happens if you say yes, what stays as it was, and what did Drey tell anybody to find this out?

## The idea

**Drey looks by itself, and does nothing else by itself.** It may ask once after a start whether there is a newer release. Downloading, installing and restarting each need your word.

**The releases on GitHub are the only source.** The library `electron-updater` finds, downloads and checks the file. Drey decides everything around it: when to look, what to ask, when to install.

**Installing is a normal close.** Drey asks about unsaved documents as it always does, and only when the window is really gone does the installer run.

## What your installation can do

| Installed as | What an update does |
|---|---|
| Windows setup | downloads, installs, starts Drey again |
| Linux AppImage | the same |
| Linux `.deb` | tells you, and opens the releases page. Your package manager owns this installation |
| Windows portable, macOS, a development run | cannot update itself and never looks. If you ask, a box says so; Settings has a button to the releases page |

## Who takes part

```mermaid
flowchart LR
    W["Settings, Help menu,<br/>status bar"] -->|IPC| US["UpdateService<br/>main process"]
    T["10 s after start"] --> US
    US --> EU["electron-updater<br/>transport"]
    EU --> GH["GitHub releases"]
    US --> D["system dialogs"]
    US --> AC["AppConfigStore<br/>switch, skipped version"]
    US --> MW["main window<br/>close, then install"]
```

| Component | Decides | Does not decide |
|---|---|---|
| `UpdateService` in the main process | the whole flow, its questions and its state | how a file is fetched |
| `electron-updater` | how releases are read, the download and its check | anything unasked: automatic download and install at quit are switched off |
| `UpdateService` in the window | what the status bar and Settings show | |
| `AppConfigStore` | keeps the switch for the look at start and the skipped version | |

## The flow

```mermaid
sequenceDiagram
    participant Y as You
    participant U as UpdateService
    participant G as GitHub
    participant W as Window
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
    W-->>U: closed
    U->>U: at quit, run the installer
    U-->>Y: Drey starts again
```

**Only a newer version counts.** Version numbers are compared part by part. A release with an unexpected name is not offered, and neither is a pre-release.

**Three answers.** *Remind me later* keeps nothing: the next start asks again. *Skip this version* silences the question at start for this version only. A newer one is asked about again, and a check that you start always tells you.

**The download is small when it can be.** Only the changed parts of the installer are fetched; if that does not work, the whole file is. The file is compared with the checksum of the release.

**Later means later.** Nothing is installed when you simply quit. Settings offers the installation as long as Drey runs; after a restart the flow begins with a new look.

**Cancel at the question about unsaved documents** and Drey stays open.

**The installer is visible.** It is the same one that installed Drey, so Windows may warn that the publisher is unknown: the programs are not signed.

## When it goes wrong

| What fails | What you see |
|---|---|
| The look at start (no network, a proxy) | no box. Settings shows that the check failed, and the log has a line |
| A check that you started | a box with the reason and a hint to the releases page |
| The download | the Updates section in Settings, under *About*, shows the error |
| This installation cannot update itself | a box that says so, when you ask |
| The installer cannot be started at quit | nothing. A line in the log |

A check that you start and that finds nothing new shows a short line in the status bar, no box. A check is not started while one runs or a download is under way. The state of the flow is held in memory: what Drey knows about a found version is gone after a restart, and the next check finds it again.

## What survives

An update replaces the program. Your notes are in your folders, and everything Drey keeps about you is in its user data folder: settings, versions of notes, the session with unsaved text, installed plugins. Both are apart from the program. A newer Drey reads what an older one wrote ([When a stored format changes](../concepts/stored-formats.md)).

Drey Service may still run the old version. The new Drey asks it to hand over, and [How the service leaves](../building-blocks/drey-service/leaving-and-handing-over.md) tells how that goes. Running agents of Crew go on in the new service, in the same conversation.

## What is sent

The check and the download are requests to GitHub for the releases of Drey. No note, no setting and nothing about your vaults goes with them. The requests name no installation either: the library writes a random number to a file in the user data folder (`.updaterId`), and Drey keeps it out of the requests (`withoutStagingId`).

The look at start is the one thing in this flow that happens without you, and *Check for updates on start* switches it off. It is on unless you do.

Crew's part of Drey Service is another matter: it reads how much of its allowance an account at a model provider has used.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| Nothing is downloaded or installed unasked | It is your computer and your connection | `update-service.spec.ts` |
| Installing goes through the ordinary close | No unsaved text may be lost to an update | `update-service.spec.ts` |
| A failed look at start stays quiet | It must not disturb a start without network | `update-service.spec.ts` |
| A new request that leaves the computer unasked needs a decision of the owner | Nothing leaves unasked | *nothing* |

## Where a change goes

- The flow and its questions: `UpdateService` in `electron/updater`.
- Comparing versions and the releases address: `shared/updates.ts`.
- What is built and published: `electron-builder.yml`.

## Architecture decisions

- [ADR-0074](../../09_architecture_decisions/0074-github-releases-auto-update.md): updates from GitHub Releases, asked before download and install.
- [ADR-0023](../../09_architecture_decisions/0023-windows-packaging-electron-builder.md): how the programs are packaged.
