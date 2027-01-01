# How the service leaves

You close Drey. Ten seconds later the service is gone, or it stays all night. Who decides this, and what has to be written down before it goes?

[Drey Service](README.md) tells what the service is. This page tells how it goes.

## The idea

**The service asks itself.** Drey does not end it by closing. The service notices that nobody is there any more. So it makes no difference whether you closed Drey, whether Drey crashed, or whether a second Drey is still open.

**A part says whether it is needed.** The service does not know what its parts do. It asks each for a reason to stay (`keepsAlive`), and a part without one does not keep it. With background mode on, the service leaves only when no part has a reason. With background mode off, it leaves soon after Drey, and the parts end their work.

**To leave means to let go in order.** First no new work, then no more writing, then no more answers. At the very end the file goes by which others find the service.

## Who takes part

```mermaid
flowchart LR
    U["Stop, Restart,<br/>a newer Drey"] --> SH["ServiceHost<br/>asks every five seconds,<br/>lets go in order"]
    SH -->|"is a Drey there?"| DR["DreyRoutes"]
    SH -->|"may I leave?"| ST["ServiceStay"]
    ST --> IW["ServiceIdleWatch"]
    SH -->|"do you need me?<br/>end, hand over"| PA["Each part"]
```

*`ServiceHost` asks and `ServiceStay` answers. What a part does the service knows only from the part.*

| Component | Decides | Does not decide |
|---|---|---|
| `DreyRoutes` | whether a Drey is connected | |
| a part | whether it needs the service, and whether it can hand over now | when the service leaves |
| `ServiceStay` | whether the service leaves now, depending on the background mode | in which order |
| `ServiceIdleWatch` | how long nothing has needed the service | |
| `ServiceHost` | the order in which the parts end | |
| `serviceQuitGuard`, in Drey | whether you are asked before Drey closes | whether the service leaves |
| `UpdateHandover`, in Drey | whether an update may be installed now, and whether the service goes on through it | whether the parts can hand over |
| `UpdateWait` | how long the service goes on without a Drey during an update | |

## When it leaves

Every five seconds `ServiceHost` asks `ServiceStay`.

| Background mode | The service stays as long as |
|---|---|
| off | a Drey is connected, or a part waits for one that is gone without a quit (`waitsForDrey`), as the Terminal does while a terminal runs. After that it waits 10 seconds more. If it was started for a Drey that never came, it waits two minutes |
| on | a Drey is connected, or a part has a reason to stay. After that it waits 15 minutes more, or as long as you have set |

## You close Drey

With background mode off, Drey asks each part how much work would end with the service (`work`), and if there is any, it asks you before it closes (`serviceQuitGuard`). If there is none, nobody is asked, and each part that said so ends what this Drey still has in the service (`endIdle`), as the Terminal does with shells in which nothing runs. Then the service is told to leave, whatever the background mode. It is left alone if another Drey is connected, if a part waits for one (`waitsForDrey`), or if a part could not say whether it has work.

To stop it is the answer that is chosen already. Then each part ends its work while Drey is still there (`endWork`), and the service leaves on its own a few seconds later.

This question is the last one before the window closes: your unsaved text and the questions of the plugins come first. Drey waits five seconds at most for the answer of a part, and 60 seconds for the end of its work. A change you made to the settings of the service just before, *Keep running* included, has five seconds to reach it. After that Drey closes and writes into its log that the change was not stored.

If Drey crashes, nobody asks. If a part waits for the next Drey, the service stays with the work of all parts. Otherwise it leaves after ten seconds and has its parts end their work first.

## You install an update

The installer on Windows ends every program that runs from Drey's folder. `UpdateHandover` makes the service ready for that, and it has two ways:

```mermaid
flowchart TD
    U["You install an update"] --> F{"Does the service run<br/>from its own folder?"}
    F -->|no| H["It hands over and leaves.<br/>The new Drey starts it again"]
    F -->|yes| S{"Has the release<br/>the same service?"}
    S -->|"no, or it does not say"| H
    S -->|yes| W["It hears of the update and goes on"]
```

**It goes on.** The data of the release carries the stamp of its service. If the running one has the same, and its parts are those of this Drey, nothing it does is interrupted. Drey tells it that an update comes (`POST /update`), and you are not asked. From then on the service does not leave for want of a Drey, and it starts no icon, because a program that starts in Drey's folder would be in the installer's way (`UpdateWait`). The installer names its process when it starts. The wait goes on while that runs, for 30 minutes at most. It ends when the installer is gone and a Drey is there, or two minutes later without one. If no installer names itself, it ends as soon as a Drey connects, or after five minutes. Then the usual rules hold again.

**It hands over.** Drey asks the service to hand over before it closes, waits until the process is gone, and starts none after that. This takes the place of the question above: the work goes on after the update. If the service refuses or takes longer than 20 seconds, Drey asks you. If you stay in Drey after the service has left, Drey starts it again.

**A setup you start by hand** says the same to the service (`build/announce-update.ps1`). It does not know which service it brings. So one in its own folder always waits, and the new Drey has it hand over if it is another. One in Drey's folder is asked to hand over for up to a minute; if it still refuses, the installer ends it.

**On Linux an update ends no program.** The service and what its parts started run from Drey's own files there and keep them: an AppImage stays mounted while a process it started runs, and a package puts each new file beside the old one. So the service always hears of the update and goes on, and nobody is asked. If it is another in the new Drey, that one has it hand over.

[Updating Drey](../../capabilities/updating.md) shows the whole flow.

## The order of the end

```mermaid
sequenceDiagram
    participant X as Whoever wants it
    participant H as ServiceHost
    participant P as Each part
    participant L as service.lock
    X->>H: shutdown
    alt for good
        H-->>X: yes
        H->>P: end your work
    else hand over
        H->>P: can you hand over?
        alt one is in the middle of something
            P-->>H: not now
            H-->>X: refused, I stay
        else
            P-->>H: yes, all of them
            H->>P: hand over
            P->>P: write down what is to go on
        end
    end
    H->>H: icon and window end
    H->>P: stop, the last one started first
    H->>L: remove
    H->>H: restart only: start the successor
    H-->>X: after a handover: gone
```

*The parts stop one after the other, and the file goes last.*

**A handover has two steps.** The service first asks every part whether it can hand over now (`canHandOver`), and only when all agree does it tell them to. So one part is never stopped for a handover that another one refuses. If a part fails after that, it and those told before it take their work up again (`takeBack`), and the service stays. A part that does not answer within 15 seconds has refused, and the settings page names it.

**What a part leaves for its successor** is its own business. The service only takes care that the new one runs the same part and calls its `ready`.

**Who starts the successor?** After a handover to a newer Drey, Drey does. The old service would start its own old version again. With *Restart* the version stays the same, so the service starts its successor itself, after it has removed `service.lock`.

## When something hangs

| What | How long | Then |
|---|---|---|
| A handover | Drey waits 30 seconds for the old service to go | If the old one is still there and can be reached, Drey says that it hangs and starts no second one beside it. If it can no longer be reached, Drey starts a new one |
| The answer to a handover or a restart | Drey waits four minutes, more than the parts have together | It counts as a refusal, and Drey uses the service as it is |
| *Stop* in the settings | Drey waits 30 seconds | It says that the service did not stop in time |
| A part that ends its work, hands over or stops | two minutes for each | At a handover this counts as a refusal. Otherwise the service writes it into its log and goes on leaving |
| A part that takes its work up again | 90 seconds | The service serves on, and its log names the part |

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **The service leaves only when no part has a reason to stay.** | Work would be cut off in the night. | `service-stay.spec.ts`, `sleep.spec.ts` |
| **Nothing writes `service.lock` after it was removed.** | Drey would take the end for a crash and start the service again. | `lock-writer.spec.ts` |
| **Through an announced update the service stays without a Drey, and not for ever.** | Agents would be cut off, or a service nobody needs would stay. | `service-host.spec.ts` |
| **No part is told to hand over before all have agreed.** | One would be stopped for a handover that another one refuses. | `service-parts.spec.ts` |

## Where a change goes

**Another reason to stay:** in `keepsAlive` of the part that has it. Give it a name, because the state shows why the service is still there.

**Something that must be saved at the end:** in `stop` of the part. But a crash does not run through there. So the next start has to cope without it.

## Architecture decisions

- [Drey Service as a shipped background program](../../../09_architecture_decisions/0092-drey-service-the-shipped-background-process.md)
- [Drey Service is Drey's, a plugin adds its part](../../../09_architecture_decisions/0145-drey-service-is-dreys-a-plugin-adds-its-part.md)
- [Drey Service runs from a folder of its own](../../../09_architecture_decisions/0164-drey-service-runs-from-a-folder-of-its-own.md) (proposed)
