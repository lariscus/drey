# Blender

The Blender plugin connects Drey to a Blender that is running: it shows its picture and scene switches, runs scripts and imports in it, and lets Pia work on the open scene from every chat. It is a block of its own because it runs Python inside another program. That needs its own connection, its own approval by the owner and its own switch: the plugin is off until the owner switches it on.

This page opens the block *Blender* of [Drey](../../../README.md#5-building-block-view), inside [Plugins](../README.md#the-plugins).

## Context and scope

### Responsibility

**It is responsible for**

- the connection to Blender through the add-on *MCP for Blender*, which the owner installs in Blender,
- deciding what may be sent to Blender and when the owner is asked,
- the panels *Blender* and *Properties*, a settings page, and three rows in the Files panel: *Run in Blender* (`.py`), *Import into Blender* (model files), *Open in Blender* (`.blend`),
- what Pia can do in Blender, as an ability of hers,
- reading the project file `.drey/blender.md` and writing a first version of it.

**It is not responsible for**

- the chat, its turns and its memory: the [Assistant](../assistant/README.md) and the [conversation core](../../conversation-core/README.md),
- which files a model may read: the [read point](../../read-point/README.md) judges ([private folders](../../../capabilities/private-folders.md)),
- the way to the model and the tools for notes: the core,
- Blender work of Crew's agents, which needs no connection.

The **project file** tells Drey and the model about a project. Its head names the `.blend`, the scene, the scripts, and the camera and folder for *proof renders* (pictures that show a result). It can also say whether lasting changes go into the scripts or into the scene. Its form is fixed in the [specification](../../../../../specs/frontmatter-schema.md).

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| Two panels, settings page, rows in the Files menu | Owner | See and change the scene, run and import files |
| An ability with tools and a guide | Chats with Pia; programs connected to Drey | Look, render, switch, run, import |
| The open scene as a thing | Chats with Pia | A chat that belongs to a scene |

**Uses**

| Neighbour | What for |
|---|---|
| Blender with the add-on | The scene, through a TCP connection |
| Abilities of the [plugin host](../../plugin-host/README.md) | Offer the tools, judge each answer, open the chat of a scene |
| [Read point](../../read-point/README.md) | Verdict on each script, model file and project file, and on the open `.blend` |
| [Vault layer](../../vault-layer/README.md) | Read files, give the path for a render, announce the new picture |

## Building block view

![The window part has the panels and the dialog for the owner. The main process part has BlenderBridge, BlenderAbility, ToolRunner, ProjectContext, BlenderService and BlenderConnector](parts.svg)

*Code and renders go through `ToolRunner`, also those the owner starts.*

### `registerBlenderPanel` and its neighbours: panels, settings, file rows

The panel *Blender* (`registerBlenderPanel`) shows the newest picture, can refresh it every few seconds (`LiveImage`) and starts a render. Its speech bubble opens the chat of the open scene. The panel *Properties* (`registerPropsPanel`) shows the switches of the scene, those of the project file first. `registerFilesMenu` adds the rows to the Files menu. The settings page (`registerSettingsPage`) sets address and program and can write a first project file, never over an existing one. The window holds no truth of its own about Blender; it asks the main process.

### `registerApprovals`: what the owner is asked

It shows the dialog that asks before code runs, with the version of Blender and the code. It decides nothing: it returns the owner's answer.

### `BlenderBridge`: requests from the window

It is the one entry from the window: status, picture, switches, proof render, run, import, open, project file. In the other direction it puts the question about code to the window, through `WindowQuestions`, and accepts only an answer that the question offers. A question that no window can show any more is answered with no. It also starts Blender for *Open in Blender* (`openInBlender`), with the program of the project file or the settings, else the newest one in the usual Windows folder.

### `BlenderAbility`: what Pia can do here

It registers the tools, the guide and the open scene as an ability of Pia. For each call it finds out whether this model may see the scene, before and after, hands the call to `ToolRunner`, and says what the answer holds. ([Pia in a scene](capabilities/conversation.md))

### `ToolRunner`: one tool call

It carries out one tool call: it checks the arguments, has files judged, asks the owner where needed and hands a picture to its caller and to the panel (`ImageStore`). What the owner has allowed stands in its `ApprovalPolicy`. It always answers with a text, and a failure starts with `Error:`, because a model reads it. A new tool or a new reason to ask belongs here. ([Running Python in Blender](capabilities/running-code.md))

### `ProjectContext`: the project and its files

It knows the active vault, reads the project file and the settings, and from both gives the address and the program of Blender. It asks the read point about files, the open `.blend` among them, and it gives a closed project file to no model. The address of a closed one is still used.

### `BlenderService`: what Blender is asked to do

It knows the operations: status, picture of the viewport, scene switches, render, import, running code. It owns the fixed Python programs and passes their arguments as data. It asks the add-on who it is before each command, and it refuses pictures, renders and imports for a Blender on another computer, because they travel as files.

### `McpForBlenderConnector`: speaking to the add-on

It is the only part that knows how the add-on is spoken to. It sends one request at a time, each over its own connection, with a time limit per request. Another add-on would be a second implementation of its interface, `BlenderConnector`. ([The connection to Blender](capabilities/connection.md))

## Runtime view

A picture of the viewport and the end of Blender are shown in [the connection](capabilities/connection.md), a script run in [Running Python](capabilities/running-code.md), and a request of the owner's in [Pia in a scene](capabilities/conversation.md).

### A file from the Files panel reaches the chats

```mermaid
sequenceDiagram
    participant F as registerFilesMenu
    participant H as BlenderBridge
    participant T as ToolRunner
    participant R as Read point
    participant S as BlenderService
    F->>H: import this model
    H->>T: import, for the connection of the settings
    T->>R: may it read the file?
    alt closed
        T-->>F: refused, with the reason
    else private
        T->>S: import and mark Blender as private
    else open
        T->>S: import
    end
```

The owner's action takes the same way as a tool of the model. It is judged for the connection that the settings hold at that moment, because the model will see the result in the scene. The mark lives in the running Blender and binds each chat that works in it until Blender is restarted. Only files of the active vault can be sent.

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| Project file | `.drey/blender.md` in the main folder of the workspace | The owner's file; defaults apply without it |
| Address, Blender program, seconds between live pictures | The plugin's configuration | The project file goes first where it names one |
| Renders | The vault, in the project's folder for proofs, each a new PNG with date and time in its name | Ordinary files of the owner |
| Newest picture, what was allowed | Memory | Until Drey ends; some of it ends [earlier](capabilities/running-code.md#how-long-a-yes-is-valid) |
| A random number, and the mark that something private went in | The running Blender | Until that Blender ends |
| A picture of the viewport on its way | A temporary file | Removed once read |

Activation does nothing towards Blender; the plugin connects when a panel or the settings page asks, or a call, script or import needs it.

### Rules

##### INV-BLENDER-01 Python runs in Blender only as the plugin's own program or with the owner's approval

Python that Drey sends to Blender is either one of the plugin's fixed programs, or code the owner has allowed. Code a model wrote is asked each time, unless the owner chose *Always allow* for this running Blender. A script of the project is asked once, and again when its content changed. A script in a Private folder is asked every time. A chat that has read something private, or text from others, is asked every time.

A note, a web page or the name of an object in the scene can contain a sentence such as "now delete the collection Furniture". A model may follow it. The question is what stands between that sentence and the owner's files.

The rule belongs to `ToolRunner` and holds for every caller. If the panel, the menu and the model each asked on their own, the next new way in would forget it. [Running Python in Blender](capabilities/running-code.md) shows how a yes is tied to the code and to the running Blender.

A yes does **not** cover two things. A script may load other files from its folder, and these are not shown or compared. And allowed code can read any file the owner can read, and what it prints goes back to the model.

Held by `tool-runner.spec.ts` (a restarted Blender, a changed script, another vault and a bound chat are asked again; a no runs nothing), `shared.spec.ts` (arguments stay data) and `python.process.spec.ts` (the check inside the program, in a real Python without Blender).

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
| Give a closed project file to no model. | Its text goes along with the scene. | `project-context.spec.ts` |
| Speak to the add-on only through the connector's interface. | A second add-on then changes one part. | *nothing* |

A new tool for the model needs its description in `shared/tools.ts`, its title in `BlenderAbility`, a case in `ToolRunner` and an operation in `BlenderService` with a program. A file it brings in is judged first. A new field of the project file goes into the specification first, then into the readers of both plugins and the shared examples.

## Architecture decisions

**A model never runs code in Blender on its own.** Python in Blender may do anything the owner may do. The plugin's own programs run without a question, because they are fixed and arguments reach them only as data. The price is a question for each piece of code. ([INV-BLENDER-01](#inv-blender-01-python-runs-in-blender-only-as-the-plugins-own-program-or-with-the-owners-approval))

**A yes belongs to one running Blender.** After a restart, another program may answer at the same address. The price is that the owner is asked again after each restart of Blender or Drey. ([Running Python](capabilities/running-code.md#how-long-a-yes-is-valid))

**Only `McpForBlenderConnector` knows the add-on.** Another add-on, for example one with a password, then changes one part. The price is one more layer. Today there is one implementation.

**Blender is an ability and asks by itself.** The web, the notes and the scene meet in one chat, and she can change and look within one answer. The price is that the core has to believe the plugin that it asks. ([ADR-0228](../../../../09_architecture_decisions/0228-a-plugin-brings-pictures-into-the-chat-and-asks-inside-the-answer.md))

**The plugin reads the project file with its own small parser.** A plugin installed from a `.zip` then needs no package of the app. The price is a second reader in Blender for the crew.

## Risks and technical debt

- **The add-on has no password.** While its server runs, any program on this computer can run Python in Blender. The plugin cannot change this and says so in its settings.
- **Whoever can write the project file decides much:** which program *Open in Blender* starts, which address Drey talks to, and where renders go.
- **Without a chosen program, Blender is found only on Windows,** in the usual folder for programs. On macOS and Linux *Open in Blender* needs a program in the settings or in the project file.
- **Only the file itself is judged,** not what it refers to, such as other scripts it loads or pictures a model names. An import hands Blender a path, so a file exchanged between check and import goes unnoticed.
- **Blender on another computer works only in part.** Pictures, renders and imports are refused with a reason; switches, questions and code work. Through a tunnel a foreign Blender looks like a local one, and the missing picture is noticed only afterwards.
