# 0230. Terminals run in a host of Drey Service and outlive Drey

| **Status** | Proposed |
|---|---|
| **Date** | 2027-01-01 |
| **Decided by** | The owner asked for it and set the rules about what may run unseen; the way was worked out while building |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The shells of the terminal run in a process of their own, the PTY host, because `node-pty` is native
code and a crash of it must not take unsaved notes along
([ADR-0122](0122-terminal-plugin-node-pty-pty-host-and-shell-trust-boundary.md)). That process was a child of
Drey. So a crash, a restart or an update of Drey ended every terminal with everything that ran in it, a build
or an agent of several hours included.

The owner wants such a terminal to appear in Drey again and go on. He also set limits: no process that he
cannot see, no shell left behind, and at a quit he is asked whether Drey Service ends too, with *yes* as the
answer that is chosen already; then the terminals end as well.

Drey Service already outlives the window
([ADR-0092](0092-drey-service-the-shipped-background-process.md)), shows what runs in it, and a plugin can bring a
part into it ([ADR-0145](0145-drey-service-is-dreys-a-plugin-adds-its-part.md)). On Windows it runs from copies, so
that an update of Drey can leave it alone
([ADR-0164](0164-drey-service-runs-from-a-folder-of-its-own.md)).

## Decision drivers

**Must**

- What runs in a terminal goes on when Drey crashes, is ended or is updated.
- The owner can see and end each of them while no Drey is open, and none is left after he ended the service.
- Only windows of Drey that this user started reach a terminal: no port, nothing for the phone, nothing for a model.
- A crash of `node-pty` ends neither the notes in Drey nor the agents in the service.

**Weighed**

- The terminals also go on when the service itself is restarted or replaced.
- Little memory.
- Little new code.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **A host beside the service:** a part of the service starts it, shows it and ends it | B | **In the service:** the part loads `node-pty` itself | C | **A host Drey starts** and leaves behind | D | **New shells** with the old text above them |
|---|:-:|---|:-:|---|:-:|---|:-:|---|
| Goes on when the service changes | **★ 5** | The next service meets the host again | 1 | They end with each new version of the service | **★ 5** | It does not know the service | 1 | Nothing goes on |
| Little memory | 3 | About 40 MB for the host, and the service | 4 | The service alone | 4 | The host alone | **★ 5** | Nothing |
| Little new code | 2 | A part, a host for several Dreys, a connection | 3 | A part and a connection | 3 | A host and a connection, and a place to show it | **★ 4** | The text has to be stored |
| **Total** | 10 | | 8 | | **★ 12** | | 10 | |

The total does not decide. C fails the second *must*: nothing shows such a process once Drey is gone, unless it
gets an icon and a window of its own beside those of the service. B fails the fourth: the agents run in that
process. D fails the first.

## Decision

A part of the terminal plugin in Drey Service starts the *terminal host*, the process that holds the shells.
Drey connects to the host directly.

**The host**

1. There is one for each home of the service. It starts with the first terminal. It ends when the last terminal ends
   without a Drey, or the last Drey leaves without a terminal. If the Drey it was started for never comes, it ends
   within a minute.
2. Typed text and output go between Drey and the host alone. The service only hears which terminals there are. So
   a service that restarts or is replaced disturbs none, and the next one meets the host again.
3. The host keeps the newest 512 K characters of each terminal in memory, with its folder, its program and the
   layout of the tabs of each Drey. None of it is written to disk. While no Drey is there, it takes the output itself, so that
   no program stands still. It forgets a terminal that ended only when a Drey has put it up.
4. A host that runs and does not answer the service is asked again every five seconds; only the note of one whose
   process is gone is removed. If neither a service nor a Drey is connected for ten minutes, the host ends its shells and itself: nothing
   would show them any more.

**Who reaches it**

5. The host listens on a named pipe with a random name, on Linux on a socket in a folder that only this user may
   enter. Who connects has to say a random key first. Name and key lie in the folder of the part in the service's home.
6. A Drey gets only the terminals of its own data folder, and only while no other connection shows them. If it finds them
   after its panel was put up, they come beside the tabs there are.
7. The key keeps out other users of the computer and web pages. It does not keep out a program that runs with the rights of
   the user: that one can read the file, and could start a shell anyway.

**When it ends**

8. A Drey that quits ends its own terminals and none of another Drey, unless the owner keeps the service. One that
   crashes, or closes for an update, ends none. So a terminal without a Drey waits for one, and the service stays as
   long as it runs, also when it is set to follow Drey (`waitsForDrey` of the plugin SDK). A Drey that quits leaves the
   service running while another Drey is connected or has a terminal there.
9. At a quit the one question about Drey Service names the terminals in which a program runs. *No*, they end with
   the service, is the answer that is chosen already. If it is not known in four seconds what runs, every terminal counts.
   Without a running program nobody is asked, and they end (`endIdle` of the plugin SDK), also when another part cannot
   say whether it has work.
10. The service window lists the terminals with their folders and a button to end them, the menu of the icon has *End terminals*.

**Over an update**

11. On Windows the host runs from the copies of Drey Service, and the service keeps them until it has ended (`keepFiles`). For
    that a part of a plugin that Drey ships is copied as well, with the native packages it names. On Linux no update ends a
    running program or takes its files, so the host runs from Drey's files there.
12. If the copies cannot be kept, or the service is off or does not come up in time, the terminals run in the host
    that Drey starts itself. A part whose copy failed stays out of the service for as long as that Drey runs. They end with Drey then, and the question at the quit is the plugin's own.

## Consequences

- A terminal outlives a crash, an end in the Task Manager, a page that crashed or was loaded anew, a restart and an update of
  Drey. It does not outlive a restart of the computer.
- The first terminal starts Drey Service, if it does not run yet: about 70 MB, and its icon.
- Each terminal costs up to 1 MB more, because the host and Drey both keep the newest output.
- Drey can find a host from before the last update, so the messages between them carry a version. A change
  of that version breaks off the terminals that run: nobody connects to the old host any more, and it ends ten minutes later.
- The service stays with Crew's agents too when Drey crashed while a terminal runs.
- All that was started from a shell ends with its terminal, a window on Windows and a program behind `nohup` on Linux included,
  and the questions count it. On Linux only what opened a session of its own and lost its parent (`setsid`) goes on: nothing
  proves that it came from the shell.
- After a crash of the host itself nothing of this helps: the shells are then lost. On Windows the next start of Drey cleans up,
  on Linux they end with the host.
- Another Drey of the same user with its own data folder uses the same host. Each ends its own terminals when it quits.
- The terminal does not keep the start of the service with Windows: a part says so with `startsWithWindows`.
