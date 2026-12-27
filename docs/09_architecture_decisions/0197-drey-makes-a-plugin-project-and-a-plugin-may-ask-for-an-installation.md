# 0197. Drey makes the project of a new plugin, and a plugin may ask Drey to install a package

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-27 |
| **Decided by** | Owner: *New plugin…* as one dialog that asks for a name, the build tools fetched at the first *Create plugin* with their size shown before, Drey's question before each installation; the rules for the download and for the call were worked out while building |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

A plugin for Drey is a project of its own: a folder with a Git repository, a dev kit that fits the
Drey it is made for, and about 400 npm packages. Until it runs, its author unpacks the kit, copies
the example, fetches the packages, packs the plugin in a terminal and picks the file in the
settings. A plugin that writes other plugins with a model stands before the same steps, and none of
them can be taken from inside Drey.

Two borders are touched. To build a plugin, programs have to be fetched and started: Node, npm and
the Electron the plugin is tried in. Drey fetches a program only from a list it ships
([ADR-0178](0178-drey-fetches-the-voice-from-a-fixed-list.md)), and that decision says that another
program is another decision. And a package installs code with all rights of Drey
([ADR-0044](0044-runtime-plugin-system.md)); so far only a file the user picked is installed.

## Decision drivers

**Must**

- Nothing is fetched and no plugin is installed without a press by the user.
- What the question names is what is installed, also when the package comes from code a model wrote.
- An installation that fails or is refused changes nothing.

**Weighed**, most important first

- From the wish to the running plugin there is no step outside Drey.
- The kit fits the Drey that runs, in every version, also one without a release.
- Drey stays small for those who never write a plugin.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **Kit in the app, installation by a call:** the installer carries the kit, a plugin hands over a package and Drey asks | B | **Kit from the release:** fetched for the running version, the same call | C | **Kit in the app, installation by hand:** the user picks the packed file in the settings |
|---|:-:|---|:-:|---|:-:|---|
| No step outside | **★ 5** | One dialog, one question | **★ 5** | The same | 2 | Find a file in a project folder, once for each try |
| Kit fits | **★ 5** | Made from the same commit | 2 | A development version and a version of the user's own have no release | **★ 5** | As in A |
| Small Drey | 3 | About 26 MB more in the installer | **★ 5** | Nothing | 3 | As in A |
| **Total** | **★ 13** | | 12 | | 10 | |

## Decision

Recommended: A.

*Kit fits* decided against B, which would also need a second way to trust a download. *No step
outside* decided against C.

**The project**

1. The dev kit is part of the package of Drey. A Drey that runs from its source takes the kit that
   `npm run build:dev-kit` wrote.
2. *Create plugin* fetches what is missing, and the dialog shows the size before the press. Node
   comes from nodejs.org by a list that ships with Drey, with the rules of [ADR-0178](0178-drey-fetches-the-voice-from-a-fixed-list.md), and only where
   the computer has none that is new enough. The packages come through npm by the lock file of the
   kit, which names a checksum for each. The Electron comes through its own package, which checks
   it against checksums it carries.
3. Everything is made in a folder beside its place and moved there when it is whole. A stop, an
   error or a crash leaves no project and no workspace. The move replaces nothing that is there.
4. A file in the workspace, `.drey/plugin-project.json`, says what was made: the project's folder
   and its commands. A plugin that wants to go on from there reads it. It is text in a folder, so a
   plugin that starts a command from it asks the same as for any other command it did not write.

**The installation**

5. A plugin hands over the path of a package. Drey asks in a dialog of the system, which no page and
   no window part of a plugin can press. It names the package, its version, its id, who wants it and
   what it replaces. *Cancel* is the default. The window part of a plugin cannot go around the
   question: the settings install only the file the user picked in the dialog of the system.
6. The package is read once, before the question, and what was read is installed. An exchange of the
   file while the question stands changes nothing.
7. A package is refused if a path leads outside, if two entries are one file on some system, if a
   name has a colon, or if it grows beyond the limit while it is unpacked. The same holds for a file
   picked in the settings.
8. The plugin hears *installed*, *refused* or *failed* with the reason. It can ask which version is
   installed and whether a restart is waiting, and it can start Drey's own restart, which asks about
   unsaved text as ever.

## Consequences

- The installer grows by about 26 MB for everybody.
- At the first plugin about 270 MB are fetched. nodejs.org, the npm registry and GitHub see requests
  from the address of this computer.
- A plugin is code with all rights of Drey and could write into the folder of the plugins without
  asking. The call gives an honest plugin a way with a question; it does not hold back a hostile one.
- The question says what a package calls itself. It cannot say what the code does.
- The Node on the list has to be renewed with Drey, as nothing else renews it.
- On an ARM processor and on macOS no Node is on the list. There the user installs it.
