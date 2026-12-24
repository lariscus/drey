# 0157. Who chooses Development is offered pre-releases, and nobody an older version

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-24 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Drey offers only the release that GitHub marks as the latest one, and no
pre-release ([ADR-0074](0074-github-releases-auto-update.md)). The owner works
with Drey every day and wants new states of it without copying an installer by
hand. He asked on 2026-12-24 for a choice in Settings between *Stable* and the
newest development state.

electron-updater, which finds and downloads the updates, looks either at the
latest release or at the newest pre-release of one name. Asked for a pre-release,
it no longer sees a release that came out since.

A plugin installed on its own, such as Crew, needs a certain version of the
plugin SDK ([ADR-0044](0044-runtime-plugin-system.md)). A development state can
have a newer SDK than the plugin was made for.

## Decision drivers

**Must**

- Somebody on *Stable* is never offered a development state.
- Nothing is downloaded or installed unasked.
- Data written by a newer Drey is not opened by an older one because of an update.

**Weighed**

- The way of a development state is the way of a release, tests included.
- There is little to build and to run.
- A release that is newer than the development state reaches everybody.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **Pre-releases in the same repository** | B | **A repository of their own** for development states | C | **A server of Drey's own** with a feed for each choice |
|---|:-:|---|:-:|---|:-:|---|
| Same way as a release | **★ 5** | The same jobs, another mark on GitHub | 3 | The same build, another place and a further token | 2 | Another way to publish |
| Little to build and run | **★ 4** | One look more, one tick in the workflow | 3 | A second address in the program | 1 | A server |
| A newer release reaches all | 4 | Drey asks for both and compares | 3 | Drey asks two repositories | **★ 5** | The server answers with the newest |
| **Total** | **★ 13** | | 9 | | 8 | |

## Decision

Development states are GitHub pre-releases of Drey's own repository. An
installation is offered them only after its user chose *Development* in Settings.

This replaces one rule of [ADR-0074](0074-github-releases-auto-update.md), that no
pre-release is offered. Everything else there stays valid.

1. *Stable* is the default. It gets only the release GitHub marks as the latest,
   and never a pre-release, even one that is marked so by mistake.
2. *Development* gets the newer of the newest development state and the latest
   release.
3. Versions follow SemVer: `0.10.0-dev.20261224.57` comes before `0.10.0`.
4. Drey never offers an older version. Who returns to *Stable* keeps the
   development state until a newer release is out, and Settings says so.
5. The data of a release names its plugin SDK. Before a download Drey names the
   installed plugins that would stop. If the data does not name it, Drey says
   nothing about plugins.
6. A development state is built and published only when a person starts it, by the
   jobs of a release.
7. Where Drey cannot update itself, only stable versions are looked for.

## Consequences

- The owner gets a new state in two steps, on Windows and with the Linux
  AppImage.
- Everybody can choose *Development*: the states are public, as the code is.
- The look for *Development* sends a few more requests to GitHub. They carry no
  more than those for *Stable*.
- A release for an older line, such as `0.9.1` after a state of `0.10.0`, is not
  offered to somebody on that state.
- Drey names the plugin that would stop, but cannot update it.
- Pre-releases pile up until a person deletes them, each with its tag.
