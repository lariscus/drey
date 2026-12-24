# 0145. Drey Service is Drey's, a plugin adds its part

| **Status** | Accepted |
|---|---|
| **Date** | 2026-12-23 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Drey Service is the one background process of Drey
([ADR-0092](0092-drey-service-the-shipped-background-process.md)). Crew, the
plugin that runs coding agents, is to be delivered apart from Drey. Everything
the service did was Crew's. Its shell (start, lock file, log, control port,
sleep, window) was about 2,300 lines, and behind it stood about 118,000 lines of
Crew's engine. So the question was: where does the background service belong,
and how does a plugin run work in it?

On 2026-12-13 the owner had decided that the service, its window and its icon
stay in Drey, for two reasons. The service runs on Drey's program file and would
not work without it, and local AI for the notes is to stay in Drey. The first
reason holds. The second does not depend on the service, because the Assistant
calls its model from Drey's main process. On 2026-12-23 the owner confirmed it:
the service stays in Drey, and so do the access of other programs over MCP (a
standard way for AI programs to call tools) and the connection of simple models.
Only the coding by agents, with its tickets and its phone page, goes with Crew.

[ADR-0092](0092-drey-service-the-shipped-background-process.md) decides that
there is one background process, that it is visible and how long it stays. This
record decides whose it is and how a plugin gets work into it. The tickets
engine, the Crew runner, the phone gateway and the agents' note tools are Crew's
and come in as its part. Today nothing else runs in the service. That is a fact
and not a rule.

## Decision drivers

**Weighed.** No order of importance was recorded.

- Crew changes and is released without a release of Drey.
- What belongs to an application stays with Drey: the icon next to the clock,
  the start with Windows and the uninstaller.
- Little work.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added from the recorded
arguments.

| Driver \ Option | A | **A shell in Drey:** Drey has the process, Crew brings a part | B | **All of it in Drey:** everything the service does stays | C | **All of it in Crew:** Drey only lends its program file |
|---|:-:|---|:-:|---|:-:|---|
| Crew released alone | **★ 5** | Crew's code leaves with Crew | 1 | Each change of a ticket rule needs a Drey release | **★ 5** | The whole service leaves |
| Application's business with Drey | **★ 5** | Icon, start and uninstall stay | **★ 5** | As before | 1 | They go to a plugin |
| Little work | 1 | The largest piece of work | – | not recorded | **★ 4** | Much new code is not needed |
| **Total** | **★ 11** | | 6 | | 10 | |

One score of B is not recorded. At most it would bring B level with A.

## Decision

**Drey Service is Drey's process, and a plugin runs work in it as a part**
(option A). A *part* is a file with code that a plugin brings and that runs
inside the service. The owner decided that the service stays Drey's and that the
work of the agents leaves with Crew. The rules below say how the two fit
together.

The first two drivers decided. C is the strongest other option. It needs less
work and fits what the service did, but it would hand the icon, the start with
Windows and the uninstaller to a plugin, and it would turn round what the owner
had decided before. B would keep all of Crew's engine in Drey. A also lets Drey
hand a part its access to the notes through the one place that judges it
([ADR-0141](0141-one-read-point.md)).

**Who owns what**

1. The *shell*, Drey's own code of the service, does not import any plugin. It
   starts, keeps and ends the process. It asks each part for its state, its
   reason to stay and its *handover*, which means passing its work to a newer
   service that takes its place. Crew is today the only part. It brings the
   runner of the agents
   (Crew's decision 0075),
   and the switch that lets agents start by themselves
   (Crew's decision 0077). While that switch is on, it
   is a reason to stay, if the owner lets the service outlive Drey
   ([ADR-0092](0092-drey-service-the-shipped-background-process.md)).
2. A plugin registers its part with Drey and does not run the process itself. It
   may ask Drey for a start or a handover. Nothing stops a plugin technically
   from starting a process of its own.
3. Without a part there is no service: Drey starts none and says so. A service
   that can load no part leaves and no longer starts with Windows.
4. MCP for other programs ([ADR-0021](0021-mcp-vault-server.md)) and Drey's
   connection to models belong to Drey and not to Crew. The contract allows a
   part that Drey brings itself, built in. The MCP server is to move into the
   service that way
   ([ADR-0092](0092-drey-service-the-shipped-background-process.md)). This is
   not built yet: it runs in Drey's main process, where the Assistant's calls to
   models run too.

**The contract**

5. A part has one contract with two sides, in the service and in Drey. Both are
   versioned with the plugin SDK, Drey's interface for plugins. A part built for
   another major version does not run.
6. A part's file loads only from Drey's build or its plugin folders. This guards
   against a wrong file, not against an attacker: whoever writes the start
   command names the folders, and a part runs with the user's rights.

**Versions and handover**

7. The version of a running service covers the shell and all parts, with the
   texts they ship, in Crew's case prompts, profiles and skills. A new Crew
   alone makes the whole service hand over.
8. Drey asks an older service to hand over. It also asks one that lacks a part
   of this Drey, or in which that part failed. Two services stay as they are
   while somebody needs them: a newer one, so that work never goes to older
   code, and one that runs a part this Drey does not have, because another Drey
   may use it. In a live build
   ([ADR-0140](0140-live-builds-slots-trial-accept.md)) Drey uses the service
   that runs, and the launcher decides when it changes.
9. A handover has two phases. First every part is asked whether it can. Only
   when all agree is each told. When one fails then, it and those told before it
   take their work up again. A part that does not answer in time has refused,
   and the owner reads its name.
10. A part that fails does not stop the others. It is shown as failed and tried
    again at the next start. Every wait for a part must have a limit, in the
    service and in Drey's main process. No part may hold up the end of Drey or
    of the service.

**Data**

11. The service has one home folder and one file for shared settings. Each key
    in it has one owner: the shell, the part, or the plugin that hands it over
    from Drey at every connection. The running service writes the file. When
    none runs, Drey does, and no service may start meanwhile. A part can keep
    files of its own beside it, as Crew does for accounts and models. What a
    part names as a secret never goes into the shared file. The service holds it
    in memory and gets it again from Drey.
12. A port that a part opens for Drey takes the service's password, or one that
    the part names to Drey.
13. A part gets its own folder and its own section of the settings. One part may
    own the home folder itself instead. It asks for this when it registers, and
    the home remembers its owner. Any other part that asks is refused, also
    while the owner is switched off or removed. Crew is the owner today, because
    its files are older than the parts.

**What the owner sees**

14. The icon, the service window and the settings page show of a part what the
    part says of itself: its rows, buttons, figures, sessions and menu entries,
    in its own words. The shell draws them. It leaves out what does not fit the
    contract and takes a choice back to the part.

## Consequences

- The shell holds no code of Crew's engine, so a new rule of Crew needs no
  change there.
- The contract is one more interface to keep stable across two releases.
- A new version of one part interrupts the work of all of them. Crew's agents
  are stopped and go on in the same conversation.
- A service that started without Drey, for example at sign-in, has no secrets
  until a Drey connects.
- All parts share one process. A crash or a blocking loop of one takes the
  others with it, and no time limit helps against that.
- Drey's side of the service names no plugin. Crew can change what the icon and
  the window show of it without a release of Drey, as long as the contract has a
  form for it.
