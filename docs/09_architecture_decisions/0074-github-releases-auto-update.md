# 0074. Drey updates itself from GitHub Releases and asks before it downloads or installs

| **Status** | Accepted |
|---|---|
| **Date** | 2026-10-17 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Drey's repository is public, and the build server attaches the programs to a
GitHub release for every version tag. A user learned of a new version only by
looking there. The programs are not signed, and there was no way to update.
The owner decided to build updates on GitHub Releases. Code signing stays a
separate matter.

What leaves the computer is otherwise opt-in and off by default, such as notes
sent to a hosted model ([ADR-0047](0047-llm-provider-abstraction.md)) or web
searches ([ADR-0063](0063-mcp-client-and-assistant-tool-groups.md)). This
decision also had to say whether a look for updates counts as such.

## Decision drivers

**Weighed.** No order of importance was recorded.

- Few runtime dependencies.
- Small downloads for a large program.
- Drey does not have to handle every special case of updating itself.
- Users hear about fixes.
- Nothing leaves the computer unasked.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments.

Which code finds, downloads and installs the update:

| Driver \ Option | A | **electron-updater:** the library that belongs to electron-builder | B | **A small check of Drey's own:** ask GitHub, then let the user download |
|---|:-:|---|:-:|---|
| Few dependencies | 2 | One more runtime library, about 2 to 3 MB | **★ 5** | None |
| Small downloads | **★ 5** | Loads only the changed blocks | 1 | Always the whole program |
| Few special cases | **★ 5** | Release lookup, checksum and installer are handled | 1 | Checksum, resume and installer switches are Drey's for good |
| **Total** | **★ 12** | | 7 | |

Whether Drey looks for a new version at start without being asked:

| Driver \ Option | A | **On by default:** can be switched off | B | **Off by default:** the user switches it on |
|---|:-:|---|:-:|---|
| Users hear about fixes | **★ 5** | Installed programs look by themselves | 1 | Those who need it never switch it on |
| Nothing leaves unasked | 2 | A few small requests, with none of the user's content | **★ 5** | No request |
| **Total** | **★ 7** | | 6 | |

## Decision

Drey updates from GitHub Releases with electron-updater as the transport. Drey
makes the decisions about the flow itself, and asks before it downloads or
installs anything.

The library brings small downloads and proven handling, at the price of one
dependency. The look at start is on by default: it sends none of the user's
content, much like the update check of an operating system, and an updater that
is off would not do its one job. The library sends a random number with each
request that stays the same for one installation.

What follows for everybody who builds on it:

- The exception to opt-in is narrow. The update flow does one thing by itself:
  it looks for a new version. Downloading, installing and restarting always
  ask, and a setting switches the look off.
- This look is not the only request Drey makes over the network by itself. The
  background process of Crew, the plugin that runs agents, also reads how much
  of its allowance an account at Claude, z.ai or Kimi has used
  (Crew's decision 0095). For Claude it uses the
  login that Claude Code stored, and never renews it.
- Nothing is downloaded, and nothing is installed when Drey quits, unless the
  user asked for it.
- Only the release that GitHub marks as the latest one is offered, no
  pre-release.
- A found update can be downloaded, skipped or put off. A skipped version is
  not asked about again at start. A newer one is, and a look the user starts
  always reports. Such a look answers "up to date" as text in the window, not
  as a dialog.
- Installing closes Drey the normal way, so unsaved tabs are asked about
  first. The installer runs after Drey has quit.
- A failed look at start shows no dialog. A failed look that the user started
  does, and points to the releases page.
- Where an installation cannot update itself safely, Drey does not try. An
  installation made with the Windows installer and the Linux AppImage update
  themselves. A Linux deb package only reports a new version and opens the
  releases page, because the system's package manager owns that installation.
  The Windows portable program and development runs do not look at start, and
  point to the releases page when the user asks.
- The main process contacts GitHub. The window only starts the steps and shows
  their state.
- Each release has to carry the small files that the updater reads, beside the
  programs.

This builds on the release programs of
[ADR-0023](0023-windows-packaging-electron-builder.md). The setting and the
skipped version are stored in the configuration of
[ADR-0010](0010-app-settings-storage.md). The main process writes the skipped
version there itself.

## Consequences

- Users of an installed Drey learn of fixes and can take them in two steps.
- Deleting old releases makes the next update a full download.
- While the programs are unsigned, a hash in the release files is the only
  check of a download, and Windows still warns about an unknown publisher.
- A company proxy works where the Windows proxy settings and certificate store
  are enough. Drey has no proxy settings of its own.
- A development run and the end-to-end tests never look for updates.
- One more runtime library is shipped and listed among the licences.
