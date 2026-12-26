# 0165. The owner's own versions come as updates, with a way back

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-26 |
| **Decided by** | Owner; the order of the steps and what a cut in between leaves were worked out while building |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The owner changes Drey and its plugin Crew while he works in them all day. To try a
change he has to run it in his real work. A second Drey beside the first does not have
that work in it.

The updater installs only what is published on GitHub
([ADR-0074](0074-github-releases-auto-update.md),
[ADR-0157](0157-development-states-are-pre-releases.md)). It never goes back to an older
version, because an older Drey may not read what a newer one wrote. A plugin installed on
its own replaces the one before, which is then gone.

Drey is installed in the user's folder and is not signed. Coding agents run on the same
computer with the user's rights, but Crew closes `~/.drey-engine` to them.

## Decision drivers

**Must**

- Nothing is installed, taken back or sent unasked.
- What somebody wrote is never lost: notes, tickets, chats, unsaved text.
- There is a way back when the new version does not start.
- A cut at any step leaves the old version or the new one, never half of one.
- A file that an agent puts into the folder is not offered.

**Weighed**

- The way of an own version is the way of an update.
- Drey and Crew can come and go together.
- There is little to build and to run.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **A folder** as a second source of the updater | B | **Pre-releases** on GitHub, as for *Development* | C | **A web server** on the computer that `electron-updater` asks | D | **Live builds** beside the installation ([ADR-0140](0140-live-builds-slots-trial-accept.md)) |
|---|:-:|---|:-:|---|:-:|---|:-:|---|
| The way of an update | **★ 5** | The same questions, installer and settings | **★ 5** | The same, but every trial is public | 4 | The same, and any program can speak to the server | 2 | Another program folder with its own start |
| Both together | **★ 5** | One receipt names both | 2 | A release has only Drey | 2 | A feed has only Drey | 3 | Crew comes from its checkout |
| Little to build and run | 3 | A source, a helper, a command | **★ 4** | A plugin still needs a way | 2 | The same as A, and a server | 2 | It has to be repaired since the repositories were split |
| **Total** | **★ 13** | | 11 | | 8 | | 7 | |

B also fails the first *must*: each trial would be sent to GitHub. The way back has to be
built for each option except D.

## Decision

*My versions* is the third choice beside *Stable* and *Development*. With it Drey offers
versions from a folder the owner chooses, keeps the last one that worked, and can go back
to it. It then asks GitHub nothing.

This continues [ADR-0074](0074-github-releases-auto-update.md) and
[ADR-0157](0157-development-states-are-pre-releases.md). Their rules stay valid for the
other two choices. For this one, "nobody an older version" becomes: only on the owner's
word, and only to a version whose settings were kept.

**A version**

1. A version is Drey, a plugin, or both. What was made together is offered, installed and
   taken back together.
2. Only a command that builds from a clean copy of committed code makes one, without the
   network. It puts the files into the folder and writes a receipt last.
3. The receipt lies in `~/.drey-engine/versions/receipts`, not in the folder. It names each
   file with its checksum and commit. A file without a receipt is not offered. The format
   stands in `shared/own-versions`, and the commands of all projects use it.
4. The number is `x.y.0-rc.n`. The counter comes from the receipts, which are never deleted.
5. A version that would stop an installed plugin is not offered, and Settings names the plugin.

**Bringing it in**

6. Drey copies the file to its own place and checks the copy. The copy is checked again
   directly before it runs or is unpacked, on the way back too.
7. Drey asks once, and names what ends with it. Then it closes as for every update.
8. Before that the settings of Drey, of the plugins and of Drey Service are copied.
9. A plugin alone needs no installer: the next start exchanges it before plugins are loaded.

**Going back**

10. It leads to the last version the owner has marked as working, not to the one before.
11. What he wrote stays. The settings return to the copy, and those of now are put aside.
    The question names the changed settings, and never shows a value.
12. A helper outside the installation starts with each change. If Drey, its plugins and its
    service have not reported after three minutes, it asks whether to go back. It never goes
    back by itself. The Start menu has an entry that starts it by hand.
13. The helper makes a service of the version that is left hand over, and ends it when it
    does not answer.
14. At most three versions are kept: the running one, the one that worked and one offered.

**One change at a time**

15. A change is written down before Drey ends, and the Drey that starts settles it. Each step
    can be done again, and each file is written beside its place and renamed. So a cut is made
    good by the next start.
16. Only one helper runs. A Drey started by hand during a change does not take it over and
    closes again.
17. What cannot be read is unknown. Then nothing is deleted, overwritten or marked as working,
    and Drey or the helper says why. A start that cannot finish the change asks: try again, or
    start as it is.

This is for an installed Drey on Windows. Elsewhere the choice does not appear.

## Consequences

- The owner tries a change in his real work minutes after it was made, and nothing is
  published.
- A program with the user's rights can still change the installed Drey directly. The receipt
  says "this was built on request". It does not say that the code is good.
- A sealed key stays sealed in the copies, because the files are copied as they are. What
  stood in the clear in a settings file stands so in its copy, in a folder closed to agents.
- Other data of a plugin does not return. A new version that writes it in another form can
  leave an older one with data it cannot read.
- A plugin that first came with a version stays after going back.
- The first version that worked can only be gone back to when its installer is still on the
  computer. The notice says so when it is not.
- `rc` sorts above `dev`: whoever changes from *My versions* to *Development* is offered
  nothing until a release is newer.
- Whether the running version works is said in Settings, until Crew says it with *Accept*.
