# Private and closed folders

You keep notes and code that some models may not see. How do you tell Drey, and what does Drey do so that such a text never reaches a model you did not mean?

## The idea

Take the invented firm Nutty, which makes the squirrel game Nutty Maps. Its workspace has a notes folder with the plans of the winter mode, a repository with the game, and a folder `Investors` with the secret nut stores of the people who paid for all this. You want help from a hosted model with the winter mode. The nut stores must never go there.

So you mark the folder `Investors` as **Private**. From now on only a model connection that you have trusted with private folders may read it. The folder `Contracts` you mark as **Deny**, and then no model reads it at all.

```mermaid
flowchart TB
    Y["You mark folders,<br/>and you trust connections"] --> P{"One set of rules:<br/>may this reader<br/>read this file?"}
    R["A model, a tool or<br/>an agent wants a file"] --> P
    P -->|"no"| N["A refusal that names<br/>the folder, no content"]
    P -->|"yes, it is open"| O["The content"]
    P -->|"yes, it is private<br/>and you trust it"| B["The content, and the<br/>conversation is locked<br/>to trusted connections"]
    classDef you fill:#ffe2b8,stroke:#b86e00,color:#222
    class Y you
```

*You decide two things, and one set of rules turns them into an answer for each file.*

Two thoughts carry the rest.

**The question is asked in one place.** There are many ways from a folder to a model: a tool call, an attached file, a search, an open note, a picture for text recognition or to look at. If each of them judged for itself, the one that forgot would leak the folder. So they all ask the same rules, which are called the **read point**.

**What a model has read stays in the conversation.** The whole conversation is sent again with every message. If you ask a trusted model about the nut stores and then switch to a fast hosted one, the next message would carry everything along. A conversation that has read something private is therefore **bound**: only trusted connections may continue it.

The marks restrict what Drey hands to models. They do not encrypt anything, they hide nothing from you, and they do not fence in other programs on your computer. [Where the protection stops](#where-the-protection-stops) says this exactly, and it matters as much as the rest.

## What the marks mean

| Mark | Who may read the folder |
|---|---|
| **Allow** | Every reader. A folder without a mark is read the same way. |
| **Private** | Only a reader on a connection you trust. |
| **Deny** | No model, no agent, no connected program. |

A mark covers the folder and everything below it. If marks are nested, the deepest one counts: `Investors` is Private, `Investors/Press` is Allow, so every model may read the press texts. Crew's agents are treated more strictly. For them, everything inside a closed folder stays closed.

One mark does not reach everything below it. If you mark a whole source, for example the main folder of the workspace, a repository that lies inside it and is a source of its own stays open under its own name. Mark it as well.

Besides the folders there are files that are closed whatever the folder says:

- **Secret files** such as keys, `.env` files and credentials. Drey knows them by a built-in list of names. A password in a file with an ordinary name is not recognised.
- **Your own list, *Never read***, with patterns such as `*.sql`. It holds for every reader that Drey judges, for notes as well as for code, and for changes too.

In the code, `DenyList` holds both, and `ReadGate` refuses the files on it.

**A repository has the mark of its folder.** A repository on Deny is not offered to a model, and one on Private only on a trusted connection.

**Marks belong to a workspace.** This is the set of folders you opened for one area of work. As long as you have no workspace at all, there are no marks, and models read everything except secret files. As soon as you have one, every notes folder in Drey belongs to a workspace. If a request then names a notes folder that no workspace knows, it is an old name, and what it stands for may be closed. So nobody reads by it.

**Two workspaces can hold the same folder.** For the Assistant, for Pia and for connected programs, the workspace that you have open decides. A folder that only the other one marks Private is open meanwhile. The same is true if one workspace lies inside a folder of the other: a model that comes through the outer one does not meet the marks of the inner one. For Crew's agents, the lists of all workspaces are added up. *Never read* is added up for every reader: for the note tools, for attached files and for the tools that read code. It does not matter whether the other workspace holds the same folder, one around it or one inside it, or reaches it through a link. And if the lists of the other workspace cannot be read, everything it shares is closed.

## Which connections may read Private

A **connection** is one configured way to a model: provider, address and key. You trust it with the switch *May read private folders*. Drey does not guess. A model on your own computer is not trusted until you say so, and a hosted service is trusted when you say so. So the switch says nothing about where a text goes: with a hosted connection, the private text is sent to that service.

- The switch is off for a new connection. It goes off again when the provider, the address or the key changes, because that is another connection (`withPrivateReset`, applied when the settings are saved). It stays on when only the model or the spelling of the address changes.
- A connection that was stored before this switch existed got its first value from its address: on for a model on your own computer, off for every other one.
- A model whose name ends in `:cloud` or `-cloud` never reads Private. A local server such as Ollama only passes it on to the internet.
- Pia can also run through an agent program such as Claude Code. Then a switch of her own counts, for exactly one combination of model, account and program. If another account takes over, the turn reads nothing private.
- Crew's agents and programs that are connected to Drey's MCP server are never trusted. The **MCP server** is the door through which other AI programs use Drey's note tools.

## Where the decision is made

The read point consists of pure rules and a small object in the main process that feeds them. The rules, with `decideAccess` at their centre, get the lists of the workspaces and one more fact: is this reader trusted? They answer for one path. The object is `ReadPoint`. It knows the lists of this moment (`PiaAccess` is their form) and finds out whether the reader is trusted. How the two are built is on the page of the block [Read point](../building-blocks/read-point/README.md).

| Reader | Judged as | More about it |
|---|---|---|
| Assistant | its connection with the model chosen there | [its tools](../building-blocks/plugins/assistant/capabilities/tools.md) |
| Assistant through Claude Code | the same, for what Drey sends. The program itself starts without tools, tool servers or settings, in an empty folder | [providers](../building-blocks/plugins/assistant/capabilities/providers.md#claude-code) |
| Pia | the connection or the agent program of this turn. From the phone she reads no notes and no code | Crew's own document |
| Pia's journal | each note for the reader of the turn. Nothing is written into a closed folder | Crew's own document |
| Text recognition, Blender | the Assistant's connection | [OCR](../building-blocks/plugins/ocr/README.md#what-private-means-here), [Blender](../building-blocks/plugins/blender-bridge/capabilities/conversation.md#private-folders) |
| Programs on the MCP server | never trusted | [judging a read](private-folders/judging-a-read.md) |
| Crew's agents | never trusted, all workspaces added up | Crew's own document |
| Other plugins | their note tools are judged. Text that a plugin puts into a prompt itself is judged only if the plugin asks | [plugins](../building-blocks/plugins/README.md) |

**What a closed folder reveals.** A model learns that the folder exists, because refusals and listings name it. They show no file in it. Secret files are left out of a listing without a word. A search never tells whether its words stand in a closed file: the closed folders are named in the same way with a hit and without one. Otherwise a model could guess the text word by word.

## A conversation that has read Private

One private text is enough to bind a conversation: the content of a note, an attached file, or just a file name in a search result. From then on it continues only on trusted connections. It reaches no web search and no foreign tool server, gives nothing to Crew, keeps what it adds to [Pia's memory](pias-memory.md) apart for trusted connections, and asks you before it changes anything outside a private folder. It stays bound for good. For another model, start a new conversation.

How this is recorded before anything can go wrong is on [Private content in a conversation](private-folders/private-in-a-conversation.md).

## What you can rely on

- **If Drey is in doubt, a folder is closed.** Lists with a misspelt entry, a workspace file on a drive that is away, a list of workspaces that cannot be read, a link that leads out of the notes folder: each of them means no.
- **The record comes before the text.** A model gets something private only after the conversation's file says so.
- **A mark stays with its folder** when you rename, move or copy it in Drey.
- **A mark holds for changes too.** A model cannot write, move or delete what it may not read.
- **No note tool changes the marks.** The workspace file is refused to every model, whatever you have allowed. This does not hold back a program that writes files by itself, such as an agent of Crew with its shell.
- **A change of the marks counts from the next request on**, also when the file came with a `git pull`. An answer that is being written keeps the lists it began with.
- **A diagram in an answer loads nothing from the internet.**

## The parts of this chapter

| Page | Question |
|---|---|
| [Judging a read](private-folders/judging-a-read.md) | A model asks for one file, or wants to change it. In which order is it judged? |
| [Private content in a conversation](private-folders/private-in-a-conversation.md) | A turn meets something private. What is recorded, and what is closed afterwards? |
| [The marks and their file](private-folders/marks-and-lists.md) | Where do the marks live, how do they follow a folder, and what if the file cannot be read? |

## Where the protection stops

Drey can only check what passes through it. The marks do not protect against:

- **Programs you run yourself**: a terminal, an agent outside Drey, or code that you allow in Blender.
- **A determined agent of Crew.** It is a program with your rights on your files, without a sandbox. A command that reads a closed folder without naming it is not stopped, unless the agent asks for leave and the request shows it. Its shell can also move a marked folder, and then the mark stays behind at the old name.
- **What you copied**: a pasted text, a passage in an open note, or the text recognised in a private picture.
- **What a conversation already holds.** If you mark a folder after a model has read it, the earlier answers and tool results are still sent along. The Assistant judges only attached and quoted files again.
- **A remote image in a note.** Drey loads it when the note is shown, and an address can carry text.
- **Plugins.** They are trusted code and can read any file. Drey does not judge a tool that a plugin adds to the MCP server.
- **Texts that Crew sends without asking**, such as the text of a ticket or the memory of a workspace. Crew's own document lists them.

Your own work is not restricted at all. The editor, the file tree, your search, export and git treat a marked folder like any other. So a commit contains it, and a push sends it. Your paired phone shows private notes, because it is your own screen, but nothing from a Deny folder, nothing on *Never read* and no secret file (`NotesReach`).

## Architecture decisions

- [Marks per folder](../../09_architecture_decisions/0130-the-gate-of-pias-access.md)
- [Private belongs to the connection](../../09_architecture_decisions/0138-private-is-a-connection-flag.md)
- [One read point](../../09_architecture_decisions/0141-one-read-point.md)

The rules behind this page: [the core decides what may reach a model](../README.md#inv-sys-05-the-core-decides-what-may-reach-a-model-connection), [nothing leaves the machine unasked](../README.md#inv-sys-06-nothing-leaves-the-machine-unasked). What you see on the screen is in the [manual](../../manual/manual.md).
