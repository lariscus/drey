# The connection to Blender

Two programs, each with a life of its own: you can close Blender at any time, start it anew, or let it render for ten minutes. How does Drey talk to it, and what happens when one of the two ends in the middle?

## The idea

Drey treats Blender like someone in the next room whose door may be shut. It does not hold a line open. For each request it knocks, says one thing, waits for the answer and leaves.

"Give me a picture of the viewport" goes like this: Drey opens a connection to `localhost:9876`, where the add-on listens, and sends one line of JSON. The add-on makes the picture, writes it to a file and answers "done". The connection is closed. Drey reads the file.

So there is no state "connected" that could be wrong. What the panel shows as *connected* means: a moment ago it answered.

Before each request that does something, Drey asks the add-on who it is. An old or foreign one gets nothing more. This costs a second connection for each request, but you may have changed the add-on since the last one.

## Who takes part

```mermaid
flowchart LR
    BS["BlenderService<br/>operations"] --> CO["McpForBlenderConnector<br/>one after another"]
    PC["ProjectContext<br/>address"] --> CO
    CO -->|"JSON over a<br/>local connection"| AD["Add-on in Blender"]
    AD --> BL["Blender's<br/>main thread"]
    BL -->|"picture"| F[("File on disk")]
    F --> BS
```

*Commands and answers go through the connection, pictures through the disk.*

| Component | Decides | Does not decide |
|---|---|---|
| `McpForBlenderConnector` | when a request is sent, when an answer is complete, how a failure is called | what is asked |
| `BlenderService` | how long to wait, whether the add-on fits, whether files can be exchanged | whether something is allowed |
| `ProjectContext` | which address counts: the project file goes before the settings | |
| Add-on | when Blender does it: on its main thread, one thing after another | |

## The flow

### A picture of the viewport

```mermaid
sequenceDiagram
    participant S as BlenderService
    participant C as McpForBlenderConnector
    participant A as Add-on
    participant D as Disk
    S->>C: get_addon_info
    C->>A: connect, send, read, close
    A-->>S: version 2.0, protocol 16
    S->>S: does it fit?
    S->>C: get_viewport_screenshot, into this file
    C->>A: connect, send, read, close
    A->>D: write the picture
    A-->>S: success
    S->>D: read the picture, remove the file
```

*Two short connections. Nothing stays open between them.*

### Blender ends in the middle

```mermaid
sequenceDiagram
    participant R as ToolRunner
    participant S as BlenderService
    participant C as McpForBlenderConnector
    participant A as Add-on
    R->>S: run this code
    S->>C: execute_code
    C->>A: connect, send
    Note over A: Blender is closed or crashes
    A--xC: the connection breaks
    C-->>S: closed before answering
    S-->>R: failed
    R-->>R: answer "Error: ..." to the model or to you
```

*Drey knows that no answer came. It does not know how much of the code had run.*

### Step by step

1. **The address** is read anew before each refresh of the panel and each turn: from the project file, otherwise from the settings, otherwise `localhost:9876`. If you work on two projects with two Blenders, each project file names its own port.
2. **The add-on is asked who it is.** It answers with its protocol number and the commands it knows.

   | Answer | What follows |
   |---|---|
   | the protocol this plugin was tested with | go on |
   | a newer one | go on, and the panel says that it was not tested |
   | an older one, or its list of commands lacks one | nothing more is sent; panel and settings say why |
   | none | *offline* |

   `compatibilityOf` makes this decision from the answer.

3. **The request waits its turn.** Blender does everything on one thread. `McpForBlenderConnector` therefore sends the next request only when the last one is answered or has failed. The time in this queue does not count as waiting for Blender. So while Drey itself renders, the panel shows no new state until the render is done.
4. **The answer is complete when it can be read as JSON.** The add-on sends no length before it, so the connector tries after each piece (`decodeReply`).
5. **There is a limit for waiting:** 15 seconds for questions and pictures, 10 minutes for a script, 30 minutes for a render. A render can take long, and Blender answers nothing else meanwhile.
6. **A picture is read from the disk.** This works only if both programs see the same disk. Drey compares the address with the names of this computer (`isThisComputer`). For another computer it refuses pictures, renders and imports before Blender is asked.

## When one side ends in the middle

**Blender ends, or its server is stopped.** The request that is running fails, and so does each later one, with "Couldn't connect to Blender at ...". A turn of the conversation goes on: the model reads the error and can tell you. The next time the panel asks for the state, or you send a message, Drey shows *offline* and forgets everything you had allowed. What the code had done in the scene is gone with Blender, unless it saved. What it did to files stays.

**Blender is started again.** Drey finds it by itself with the next request or the *Retry* in the panel. It is a new one: you are asked again before code runs, even if nobody had noticed the restart ([how](running-code.md#a-yes-belongs-to-one-running-blender)).

**A request takes longer than the limit.** Drey stops waiting, but it cannot stop Blender. The code or the render goes on there. Until it is done, each further request fails after its own limit, and the panel shows *offline*. A render may still write its picture into the vault; you see it in the Files panel after the next refresh.

**You start a long render in Blender yourself.** Blender does not answer for that time. If Drey asks for its state meanwhile, for example because you open the panel, it waits 15 seconds, shows *offline*, and forgets what you had allowed. Nothing is lost by this but a few clicks.

**Drey ends.** The connection breaks, and nobody reads the answer. The plugin sends nothing like "stop" first. The conversation, the newest picture and what you had allowed were only in memory. In Blender remain the scene as it is, the random number, and the mark for private content, so that a new Drey still knows about it.

**Only the window ends or reloads.** Main process and turn go on. A question that was open on the screen counts as a no ([why](running-code.md#who-can-answer)).

## What is written where

| What | Where |
|---|---|
| Picture of the viewport | a temporary file with a random name, removed also after a failure |
| Render | by Blender directly into the vault, afterwards announced to the core |
| Requests that got no answer | the log of Drey |

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **Everything but the first question goes through `command`, which asks it first** ([INV-BLENDER-02](../README.md#inv-blender-02-the-plugins-own-requests-use-four-add-on-commands-and-never-the-add-ons-own-settings)). | Otherwise an add-on that does not fit gets a request it understands differently. | `main.spec.ts` |
| **One request at a time.** | Blender answers on one thread, and a second connection would only wait there. | No test |
| **An incomplete answer is no error.** | A character can be cut in two between two pieces. | `shared.spec.ts` |
| **A missing answer ends the request, never the plugin.** | Blender may go away at any time. | `main.spec.ts` |
| **Check for "another computer" before a request that needs the disk.** | Blender would render for minutes, and the picture would lie somewhere else. | `main.spec.ts` |

## Where a change goes

- **Another way to speak to Blender:** implement `BlenderConnector`, and choose it in `ProjectContext.connectorNow`.
- **Stopping a render:** this needs a command in the add-on. Today's has none that the plugin uses, and closing the connection does not stop it.
- **A newer version of the add-on:** try it, then raise `TESTED_PROTOCOL`.

## Architecture decisions

- [Plugins and the core](../../../../../09_architecture_decisions/0044-runtime-plugin-system.md)
