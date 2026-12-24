# Blender

The Blender plugin connects Drey to a Blender that is running: it shows its picture and scene switches, runs scripts and imports in it, and lets the Assistant work on the open scene in a conversation. It is a block of its own because it runs Python inside another program. That needs its own connection, its own approval by the owner and its own switch: the plugin is off until the owner switches it on.

This page opens the block *Blender* of [Drey](../../../README.md#5-building-block-view), inside [Plugins](../README.md#the-plugins).

## Context and scope

### Responsibility

**It is responsible for**

- the connection to Blender through the add-on *MCP for Blender*, which the owner installs in Blender,
- deciding what may be sent to Blender and when the owner is asked,
- the panels *Blender* and *Properties*, a settings page, and three rows in the Files panel: *Run in Blender* (`.py`), *Import into Blender* (model files), *Open in Blender* (`.blend`),
- the turns of the Blender conversation,
- reading the project file `.drey/blender.md` and writing a first version of it.

**It is not responsible for**

- who answers: Drey's own assistant, with the same short identity as in the [Assistant](../assistant/README.md). With Crew it is Pia, whose layers come through the core,
- which files a model may read: the [read point](../../read-point/README.md) judges ([private folders](../../../capabilities/private-folders.md)),
- the way to the model and the tools for notes: the core,
- drawing the panel with the conversation: the [conversation core](../../conversation-core/README.md) draws it, the plugin owns what is in it ([conversations](../../../capabilities/conversations.md)),
- larger work: with Crew, a turn can hand over a ticket,
- Blender work of Crew's agents, which needs no connection.

The **project file** tells Drey and the model about a project. Its head names the `.blend`, the scene, the scripts, and the camera and folder for *proof renders* (pictures that show a result). It can also say whether lasting changes go into the scripts or into the scene. Its form is fixed in the [specification](../../../../../specs/frontmatter-schema.md).

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| Two panels, settings page, rows in the Files menu | Owner | See and change the scene, run and import files |
| A conversation target | Conversation core | Talk about the scene |
| Whether a Blender conversation read private content | Conversation core | Treat that conversation accordingly |
| Tools for Blender | Turns of this conversation only | Look, render, switch, run, import; hand over a ticket while Crew takes one |

**Uses**

| Neighbour | What for |
|---|---|
| Blender with the add-on | The scene, through a TCP connection |
| [Model connection](../../model-connection/README.md) | Model calls of a turn, with tools and pictures |
| [Read point](../../read-point/README.md) | Verdict on each script, model file and project file |
| [Vault layer](../../vault-layer/README.md) | Read files, give the path for a render, announce the new picture |
| Crew | Pia's identity and tools; a command that creates a ticket |

## Building block view

![The window part has the panels, the conversation target and the dialogs for the owner. The main process part has BlenderBridge, PiaTurnHost, ToolRunner, ProjectContext, BlenderService and BlenderConnector](parts.svg)

*Code and renders go through `ToolRunner`, also those the owner starts.*

### `registerBlenderPanel` and its neighbours: panels, settings, file rows

The panel *Blender* (`registerBlenderPanel`) shows the newest picture, can refresh it every few seconds (`LiveImage`) and starts a render. The panel *Properties* (`registerPropsPanel`) shows the switches of the scene, those of the project file first. `registerFilesMenu` adds the rows to the Files menu. The settings page (`registerSettingsPage`) sets address and program and can write a first project file, never over an existing one. The window holds no truth of its own about Blender; it asks the main process.

### `registerTarget`: the conversation in the Assistant panel

It puts the Blender conversation beside the Assistant's others and maps the main process's entries onto the form the chat panel draws. `mountPinned` shows a picture above the conversation: the one that waits for the model, or else the newest. The messages and the turns are owned by the main process.

### `registerApprovals` and `handOverTicket`: what the owner is asked

`registerApprovals` shows the dialog that asks before code runs, with the version of Blender and the code that a model wrote. For a script it shows only the path. It decides nothing: it returns the owner's answer. `takesTickets` says with each message whether Crew is there to take a ticket, and `handOverTicket` hands one over by a command.

### `BlenderBridge`: requests from the window

It is the one entry from the window: status, picture, switches, proof render, run, import, open, project file. In the other direction it puts the two questions to the window, through `WindowQuestions`, and accepts only an answer that the question offers. A question that no window can show any more is answered with no. It also starts Blender for *Open in Blender* (`openInBlender`), with the program of the project file or the settings, else the newest one in the usual Windows folder.

### `PiaTurnHost`: a turn

It leads the one conversation (`PiaThread`), which is held in memory, and builds each model call: who answers, a layer about the project, the history and the message. Providers take pictures only on the last message of the owner's side, so a tool that makes a picture leads to one more call, at most three more per message. `ThreadBinding` binds the conversation to trusted connections once something private went into it. ([Talking about a scene](capabilities/conversation.md))

### `ToolRunner`: one tool call

It carries out one tool call: it checks the arguments, has files judged, asks the owner where needed and keeps a picture for the next call (`ImageStore`). What the owner has allowed stands in its `ApprovalPolicy`. It always answers with a text, and a failure starts with `Error:`, because a model reads it. A new tool or a new reason to ask belongs here. ([Running Python in Blender](capabilities/running-code.md))

### `ProjectContext`: the project and its files

It knows the active vault, reads the project file and the settings, and from both gives the address and the program of Blender. It asks the read point about files, and it gives a closed project file to no turn. The address of a closed one is still used.

### `BlenderService`: what Blender is asked to do

It knows the operations: status, picture of the viewport, scene switches, render, import, running code. It owns the fixed Python programs and passes their arguments as data. It asks the add-on who it is before each command, and it refuses pictures, renders and imports for a Blender on another computer, because they travel as files.

### `McpForBlenderConnector`: speaking to the add-on

It is the only part that knows how the add-on is spoken to. It sends one request at a time, each over its own connection, with a time limit per request. Another add-on would be a second implementation of its interface, `BlenderConnector`. ([The connection to Blender](capabilities/connection.md))

## Runtime view

A picture of the viewport and the end of Blender are shown in [the connection](capabilities/connection.md), a script run in [Running Python](capabilities/running-code.md), and a turn in [the conversation](capabilities/conversation.md).

### A file from the Files panel reaches the conversation

```mermaid
sequenceDiagram
    participant F as registerFilesMenu
    participant H as BlenderBridge
    participant T as ToolRunner
    participant R as Read point
    participant S as BlenderService
    participant P as PiaTurnHost
    F->>H: import this model
    H->>T: import, for the connection of the settings
    T->>R: may it read the file?
    alt closed
        T-->>F: refused, with the reason
    else private
        T->>P: bind the conversation
        T->>S: import and mark Blender as private
    else open
        T->>S: import
    end
```

The owner's action takes the same way as a tool of the model. It is judged for the connection that the settings hold at that moment, because the model will see the result in the scene. The mark lives in the running Blender and binds each later conversation until Blender is restarted. Only files of the active vault can be sent.

### A turn hands a ticket to Crew

The tool for it is offered only when Crew takes tickets as the message is sent. Without Crew no model hears of it.

```mermaid
sequenceDiagram
    participant P as PiaTurnHost
    participant T as ToolRunner
    participant Q as handOverTicket
    participant C as Crew
    P->>T: make a ticket: title, plan
    alt conversation or picture is private
        T-->>P: refused
    else
        T->>Q: title, description, newest picture
        alt Crew switched on
            Q->>C: create the ticket
            Q-->>T: handed over
        else
            Q-->>T: not there
        end
        T-->>P: the outcome
    end
```

The hand-over goes one way. Crew shows the owner the new ticket or why it could not be made, and the plugin does not hear about it. If Crew was switched off since the turn began, the model gets an error.

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| Project file | `.drey/blender.md` in the main folder of the workspace | The owner's file; defaults apply without it |
| Address, Blender program, seconds between live pictures | The plugin's configuration | The project file goes first where it names one |
| Renders | The vault, in the project's folder for proofs, each a new PNG with date and time in its name | Ordinary files of the owner |
| What each model call was made of, the newest 500 | User data folder, `blender-bridge/turn-manifests/` (`TurnManifestStore`) | Nobody can look up any more what a call contained; the cost of a hosted call also goes to the month budget |
| Conversation, newest picture, what was allowed | Memory | Until Drey ends; some of it ends [earlier](capabilities/running-code.md#how-long-a-yes-is-valid) |
| A random number, and the mark that something private went in | The running Blender | Until that Blender ends |
| A picture of the viewport on its way | A temporary file | Removed once read |

The conversation is not saved as a note. Activation does nothing towards Blender; the plugin connects when a panel or the settings page asks, or a message, script or import needs it.

### Rules

##### INV-BLENDER-01 Python runs in Blender only as the plugin's own program or with the owner's approval

Python that Drey sends to Blender is either one of the plugin's fixed programs, or code the owner has allowed. Code a model wrote is asked each time, unless the owner chose *Always allow* for this running Blender. A script of the project is asked once, and again when its content changed. A script in a Private folder is asked every time. A conversation that has read something private is asked every time.

A note, a web page or the name of an object in the scene can contain a sentence such as "now delete the collection Furniture". A model may follow it. The question is what stands between that sentence and the owner's files.

The rule belongs to `ToolRunner` and holds for every caller. If the panel, the menu and the model each asked on their own, the next new way in would forget it. [Running Python in Blender](capabilities/running-code.md) shows how a yes is tied to the code and to the running Blender.

A yes does **not** cover two things. A script may load other files from its folder, and these are not shown or compared. And allowed code can read any file the owner can read, and what it prints goes back to the model.

Held by `tool-runner.spec.ts` (a restarted Blender, a changed script, another vault and a bound conversation are asked again; a no runs nothing), `shared.spec.ts` (arguments stay data) and `python.process.spec.ts` (the check inside the program, in a real Python without Blender).

##### INV-BLENDER-02 The plugin's own requests use four add-on commands and never the add-on's own settings

The add-on can do much more than Drey uses. It can load models from websites, use paid services, and report how it is used. The plugin may call only four of its commands: who are you, information about the scene, a picture of the viewport, and running Python. Today it uses three; it gets the information about the scene with a program of its own. It never shows or changes the switches of the add-on itself.

Otherwise a harmless looking "set this property" could switch on a service that sends the owner's pictures away.

The names of the four commands are a closed list in the code (`USED_COMMANDS`). The programs for the switches leave out all names that begin like the add-on's own and refuse to set them. `ToolRunner` and `BlenderBridge` refuse them before that. An add-on that is too old or lacks one of the four commands gets no request but the first. One that does not say which commands it has is taken at its protocol number.

Code that the owner allows is not bound by this. It can do anything in Blender.

Held by `shared.spec.ts` (the filter and the refusal are in the programs; they are not run in Blender) and `main.spec.ts` (an add-on that does not fit gets only the first question).

| Other rule | Why | Held by |
|---|---|---|
| A question that no window can show counts as no. | No turn waits for an answer that cannot come. | `window-questions.spec.ts` |
| Judge each script and model file for the connection of the caller before it goes to Blender. | Blender's pictures and answers may show it. | `tool-runner.spec.ts` |
| Give a closed project file to no turn. | Its text is part of the prompt. | `project-context.spec.ts` |
| Speak to the add-on only through the connector's interface. | A second add-on then changes one part. | *nothing* |

A new tool for the model needs its description in `shared/tools.ts`, a case in `ToolRunner` and an operation in `BlenderService` with a program. A file it brings in is judged first. A new field of the project file goes into the specification first, then into the readers of both plugins and the shared examples.

## Architecture decisions

**A model never runs code in Blender on its own.** Python in Blender may do anything the owner may do. The plugin's own programs run without a question, because they are fixed and arguments reach them only as data. The price is a question for each piece of code. ([INV-BLENDER-01](#inv-blender-01-python-runs-in-blender-only-as-the-plugins-own-program-or-with-the-owners-approval))

**A yes belongs to one running Blender.** After a restart, another program may answer at the same address. The price is that the owner is asked again after each restart of Blender or Drey. ([Running Python](capabilities/running-code.md#how-long-a-yes-is-valid))

**Only `McpForBlenderConnector` knows the add-on.** Another add-on, for example one with a password, then changes one part. The price is one more layer. Today there is one implementation.

**A tool's picture goes with a further model call.** Tool results are text, and the providers take pictures only on the last message of the owner's side. The price is up to three extra calls for one message, each with the whole conversation.

**The plugin reads the project file with its own small parser.** A plugin installed from a `.zip` then needs no package of the app. The price is a second reader in Blender for the crew.

## Risks and technical debt

- **The add-on has no password.** While its server runs, any program on this computer can run Python in Blender. The plugin cannot change this and says so in its settings.
- **Whoever can write the project file decides much:** which program *Open in Blender* starts, which address Drey talks to, and where renders go.
- ***Open in Blender* is not judged at all.** It starts Blender with the file, as a double click would. A `.blend` from a *Private* folder puts no mark on the running Blender, so a connection that is not trusted can then see the scene.
- **Without a chosen program, Blender is found only on Windows,** in the usual folder for programs. On macOS and Linux *Open in Blender* needs a program in the settings or in the project file.
- **Only the file itself is judged,** not what it refers to, such as other scripts it loads or pictures a model names. An import hands Blender a path, so a file exchanged between check and import goes unnoticed.
- **Blender on another computer works only in part.** Pictures, renders and imports are refused with a reason; switches, questions and code work. Through a tunnel a foreign Blender looks like a local one, and the missing picture is noticed only afterwards.
- The conversation uses the older conversation target, not a responder ([chapter 11](../../../README.md#11-risks-and-technical-debt), row 3).
