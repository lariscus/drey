# 0233. Drey offers the publisher's own plugins from a private repository

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-31 |
| **Decided by** | Owner: his plugins shown in Drey and installed with one press; the repository, the reading with Git and the checks were worked out while building |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The publisher of Drey makes plugins that are not part of Drey: Crew, Pictures, Larchitect. Each is a
package of its own with versions of its own. To get one, the user has to know that it exists, find
the package, download it and pick the file in the settings. To get its next version he does all of
that again, and nothing tells him that there is one.

These plugins are not public. Whoever may have them has access to a private repository on GitHub, and
Git on his computer is signed in there. Drey starts Git as a program of its own and holds no sign-in
([ADR-0065](0065-git-vaults-source-control-plugin.md)).

Two borders are touched. Drey looks for something by itself only at the update check
([ADR-0074](0074-github-releases-auto-update.md)). And a package installs code with all rights of
Drey ([ADR-0044](0044-runtime-plugin-system.md)): it is a file the user picked, or one a plugin hands
over and Drey asks about ([ADR-0197](0197-drey-makes-a-plugin-project-and-a-plugin-may-ask-for-an-installation.md)).

## Decision drivers

**Must**

- Drey never sees, keeps or writes down a sign-in, and never makes a window for one appear.
- What is installed is what the publisher put on the list, and only after a press by the user.
- Someone without access notices nothing: no card, no error, no question.

**Weighed**, most important first

- One press from seeing a plugin to having it, for a new version too.
- A plugin gets a new version without a new Drey.
- Little to build and to look after.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **A private repository, read with the user's Git:** a list and the packages | B | **Private releases on GitHub:** read through its web interface | C | **The plugins in Drey's installer:** switched off until wanted |
|---|:-:|---|:-:|---|:-:|---|
| One press | **★ 5** | Git is signed in already | 2 | Drey needs a key of its own, which the user makes and enters | **★ 5** | A switch |
| Own versions | **★ 5** | One commit | **★ 5** | One release | 1 | Each needs a new Drey, and everybody gets what is not public |
| Little to build | 3 | Git's answers and its progress have to be read | 2 | Keeping a key, and a loader | **★ 5** | Nothing |
| **Total** | **★ 13** | | 9 | | 11 | |

## Decision

Recommended: A.

*One press* decided against B, and a key in Drey would break the first must. *Own versions* decided
against C.

**The source**

1. The address `https://github.com/lariscus/plugins.git` is part of the program. No setting, plugin
   or message changes it. Only a Drey that is not packaged takes another one, for a test, and only on
   this computer.
2. The repository holds `plugins.json` and the packages. For each plugin the list has its id, name,
   line of description, version, what it needs, file, size and SHA-256. The form is in
   [plugin-list.md](../../specs/plugin-list.md).
3. Git is started so that it cannot ask: neither in a terminal, nor in a window, nor through its
   credential helper. A sign-in that is there is used; where one is missing, the look fails.

**The look**

4. Drey reads the list with the update check after a start, under the same switch, and when *All
   plugins* is opened. As long as there is no workspace it reads it right after the start, because
   the empty window shows it. It reads the newest commit without its files, and of these only the
   list.
5. The last list is kept, so the page is there at once. When a look fails, only the plugins of the
   list that are installed stay, without *Update*.

**The installation**

6. The press on *Install* or *Update* is the consent, and there is no second question: source and list
   are fixed in the program, it is the user's own access that reads them, and the list holds the hash
   of the package.
7. The window names only the id of a plugin. Address, file, version, size and hash come from the list
   in the main process, and an id that is not offered is refused.
8. The package is fetched only now. Its size and SHA-256 have to be those of the list, and its id and
   version too. Then it takes the way of every package, with all of its checks.
9. One at a time. *Cancel* ends Git, and nothing of it stays.

## Consequences

- One press installs code with all rights of Drey, without a question of the system.
- The hash protects against a package that was damaged or exchanged without the list. It does not
  protect against someone who can write to the repository: he changes both, and ships code to
  everybody who presses *Install* or *Update*. The repository has to be guarded like the releases of
  Drey.
- The window part of a plugin runs in the window and could make the same call. It could have a plugin
  of the publisher installed or updated without a press, but nothing that is not on the list.
- GitHub sees a request from the user's account after a start and whenever the page is opened.
- Without Git, or without access, nobody hears that these plugins exist.
- The packages stay in the history of the repository, so it grows with each version. Drey fetches only
  the newest commit and one package of it.
