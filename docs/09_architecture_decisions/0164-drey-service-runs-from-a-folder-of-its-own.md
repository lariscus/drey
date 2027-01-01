# 0164. Drey Service runs from a folder of its own

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-25 |
| **Decided by** | Owner; the layout of the folder and the rules for removing it were worked out while building |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Drey Service is shipped with Drey and runs on Drey's own program file
([ADR-0092](0092-drey-service-the-shipped-background-process.md)). A plugin puts its
part into it, and the part of Crew starts coding agents, which are child processes of
the service ([ADR-0145](0145-drey-service-is-dreys-a-plugin-adds-its-part.md)).

On Windows the installer ends every program that runs from Drey's folder and then
replaces the folder. So the service has to hand over its work and leave before each
update, and each agent pauses until the new Drey has started a new service. The owner
wants an update to leave running agents alone when nothing changes in the service.

Whether something changed is told by the *build stamp*, a hash over the files of the
service and of its parts. It covered every file the service reached by an import, and
the minor version of the plugin SDK. From 0.9.0 on it changed with 40 of 243 commits,
most of which changed nothing the service does.

## Decision drivers

**Must**

- Nothing the service runs is interrupted by an update that does not change it.
- The service never loads a file of a version it was not started with.
- Nothing of another place is loaded as a part, and nobody gains rights by it.
- When it cannot be done, the service still runs.

**Weighed**

- No path into Drey's folder is left over.
- One Node to test the service with.
- Little room on the disk.
- Little new code.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **A copy** of Electron's program, the service and its parts in the service's home | B | **Hard links** there to the files in Drey's folder | C | **A Node of its own** for the service, installed beside Drey | D | **Drey's folder**, and a handover before each update |
|---|:-:|---|:-:|---|:-:|---|:-:|---|
| No path left over | **★ 5** | Runs with Drey's folder gone, a test holds it | 2 | Link and original are one file: what is overwritten in place changes for the running service | 4 | The same, if the code lies there too | 1 | All of it lies there |
| One Node | **★ 5** | Electron's, as before | **★ 5** | The same | 1 | Two versions to test and to keep up to date | **★ 5** | The same |
| Little room | 2 | About 260 MB and the plugins with a part | **★ 5** | Nothing until the original goes | 3 | About 90 MB and the plugins | **★ 5** | Nothing |
| Little new code | 3 | Copying, removing, waiting | 3 | The same | 2 | The same, and an installation of its own | **★ 5** | It is there |
| **Total** | 15 | | 15 | | 10 | | **★ 16** | |

The total does not decide here. D fails the first *must*: every update interrupts the
work. B fails the second: a file overwritten in place changes under the running service.

## Decision

An installed Drey on Windows copies what the service needs into `runtime` in the
service's home, and starts it from there.

**What lies there**

1. `electron-<version>/` holds Electron's program as `drey-service.exe` and the two
   files it does not start without. The folder is named by Electron's version, because
   the firewall of Windows knows a program by its path. The program has another name
   than Drey's, because the installer may end programs by that name.
2. `service/<hash>/` holds the service as one file, bundled when Drey is built.
3. `parts/<id>/<hash>/` holds the whole plugin a part came with. A part finds the files
   beside it as before. The settings that Drey keeps in the plugin's folder are not copied.
4. `users/<pid>.json` names the versions the service runs from, and `users/<pid>.<hash>.json`
   those of a process that a part started, with the Drey whose service noted it last.

**How it is kept**

5. Drey writes a version under another name, checks it and renames it. A version is not
   changed afterwards. One that is no longer whole is replaced.
6. The running service removes a version when no process is noted as its user, the start
   with Windows does not name it and it is older than an hour. If it cannot note itself as a
   user, it removes nothing. A part says which files a process of its own needs that outlives
   the service (`keepFiles`), and hears when they cannot be kept. Noting and removing take turns.
7. Copied is only a plugin from Drey's plugin folders, without links and without a file
   from outside. The service takes a copied part only from `runtime/parts`, and only when no
   link leads there. It loads the copy only while the plugin it came from is there.
8. If something cannot be copied or the copied program does not run, the service starts from Drey's folder as
   before, and the log says so.

**At an update**

9. The build stamp of the shell covers the one bundled file, so only what the service uses
   counts. Of the plugin SDK only the major version is in it, because only that is
   checked. Of a plugin's part everything in the folder of its entry counts, and the
   folders the plugin names. The plugin's window side does not, because it runs in Drey.
10. The data of a release carries the stamp of its service. If the running service has the
    same one, Drey announces the update (`POST /update`) and leaves it alone. Otherwise, also
    when the release does not say, the service hands over as before.
11. An announced update lets the service go on without a Drey while the installer runs, for
    at most 30 minutes. The installer names its process, so the wait ends soon after a setup
    that was cancelled. The service starts no icon and no window meanwhile, because they
    need the whole of Drey.
12. The installer announces the update itself, so a setup started by hand is covered. A
    service that runs from Drey's folder is asked to hand over.
13. The uninstaller asks the service of the Drey it removes to leave, ends it when it has not
    left in time, and deletes `runtime`. Before that it ends the processes that parts of
    this Drey's service noted and that run a program from there, unless another Drey's service
    is there. While anything else runs from `runtime`, the folder stays. The rest of the home stays. An update does none of this.

On Linux nothing ends the running service at an update, so it needs no copy. It runs from
Drey's files and keeps them: an AppImage stays mounted while a process it started runs, and
a package puts each new file beside the old one. Drey announces every update to it, and the
new Drey asks it to hand over when it is another one. The service of a checkout runs from
its files too.

## Consequences

- An update that does not change the service or a part leaves the agents alone. Measured from
  0.9.0 on, 6 of 243 commits changed the new stamp, where 40 changed the old one.
- A new version of a plugin with a part is a change when something in the folder of the part's
  entry or in a folder it names is different, and the service hands over. A file the part uses
  elsewhere in its plugin has to be named, or the running service keeps the old one.
- A service can run for a long time on an older Electron, because Electron is not in the
  stamp. It changes with the next handover.
- The home needs about 260 MB more, and the size of each plugin with a part. After a new
  Electron it is twice that until the old version is removed.
- A file that a part uses must lie in its plugin. A part that uses one from outside makes
  the service start from Drey's folder.
- A process that a part started and that outlives the service keeps its versions, over updates
  too. If the service runs from Drey's folder, a part cannot have such a process.
- The first start after an update of Electron copies the program and takes some seconds longer.
