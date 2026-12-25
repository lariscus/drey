# Architecture

The Architecture plugin draws how the components of a project work together: who uses a component, what it uses, and by which methods and channels. It draws the same picture around a planned change, with what is not built yet dashed. Everything in it is read from the code of one commit; nobody draws it by hand. It is a block of its own because most people who write notes have no use for it, and because reading code is heavy work that must not happen unasked.

This page opens the block *Architecture* of [Drey](../../../README.md#5-building-block-view), inside [Plugins](../README.md#the-plugins).

## Context and scope

### Responsibility

**It is responsible for**

- choosing which components a picture shows, counting the others, and drawing it,
- when the code of a project is read, and keeping the facts,
- saying what was not read.

**It is not responsible for**

- reading code: the [code reader](../../code-reader/README.md),
- the form of a planned change: [`parseChange`](../../../../../specs/architecture-change.md),
- judging a change, confirming it, or showing the pages it changes: whoever hands the change over.

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| View `architecture` | Owner | See the picture of a component |
| Command `architecture.showChange` | Any plugin that has a planned change | Show the picture around it. The payload is in the [guide for authors](../../../../../plugins/authoring/main.md#showing-a-planned-change) |
| Row *Show in Architecture* on `*.change.md` | Owner | Open a planned change from its file: in the menu of Files and in the `⋯` menu above the text |
| Settings page | Owner | Switch the view on |

**Uses**

| Neighbour | What for |
|---|---|
| [Code reader](../../code-reader/README.md) | The facts of a commit, through `CodeFactsProgram` |
| [Plugin host](../../plugin-host/README.md) | Registration, the folders of the open workspace, the calls between the two parts |
| [Shell](../../shell/README.md) | The whole space of a view |

## Building block view

![Architecture consists of Waking, Session, Canvas and Details in the window, of the rules CodeMap, pictureOf and layOut, and of Projects, Readings and Looks in the main process](parts.svg)

*The main process part reads and chooses; the window part places and draws.*

### `Waking`: asleep or awake

The plugin is loaded with Drey but sleeps: no view, no icon and no question to its main process part. It is awake while its setting is on, and while a change is shown that came out of a file or from another plugin. A text that does not keep the form wakes nothing: `faultsOf` names the lines that are wrong. When the owner closes such a change and the setting is off, it takes its view away again, stops a reading and lets go of the facts in memory.

### `Session`, `Canvas` and `Details`: the view

`Session` holds what is shown, the way back and the reading that runs; it draws nothing. `Canvas` draws one picture and marks what is clicked without moving anything. `Details` holds the search for a component, all ways of the component or arrow that was clicked, and what could not be traced.

### `CodeMap`, `pictureOf` and `layOut`: the picture

`CodeMap` turns the facts into connections between components. A call to an interface counts for the class behind it when exactly one stands there; the way then names the interface.

`pictureOf` puts what the picture is about into the middle, who uses it at the left and what it uses at the right. It shows 20 components at most and 9 at a side: first those a change touches, then classes before functions, and rare neighbours before those everybody uses. All others are counted by folder, and a click lists them. A connection between two neighbours is not drawn.

`layOut` places three columns and lets lines run only in the free room between them, so no line passes behind a component. A label stands beside its neighbour, in a row of its own. It computes places from the length of the names and measures nothing.

### `Projects`, `Readings` and `Looks`: the main process part

`Projects` lists the git repositories among the folders of the open workspace. No request can name any other folder. The file of a change belongs to the repository it lies in. `Readings` has the commit read that is checked out, one at a time, and keeps the facts. `Looks` answers for a component or a change; without facts it says `unread` of every component of a change.

## Runtime view

```mermaid
sequenceDiagram
    participant V as Session
    participant R as Readings
    participant C as CodeFactsProgram
    participant L as Looks
    V->>R: state of the project
    R-->>V: commit checked out, facts there are
    opt nobody read this commit yet, or refresh was pressed
        V->>R: read
        R->>C: read the commit in a program of its own
        C-->>R: facts, or why there are none
    end
    V->>L: picture of a component or a change
    L-->>V: components, connections, what is counted
```

An earlier picture stands while a reading runs. A commit whose reading failed or was stopped is read again only when the owner presses refresh.

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| Facts of a commit, about 7 MB for Drey | `architecture/data` in Drey's user data folder | The last three commits of each project; read again |
| Facts in use | Memory of the main process | Until the plugin goes to sleep |
| What is shown and the way back | Memory of the window | Until Drey ends |

### Rules

| Rule | Why | Held by |
|---|---|---|
| Asleep, register no view and ask the main process part for nothing. | Nobody asked for it, and a reading takes a gigabyte. | `waking.spec.ts`, `architecture.spec.ts` (e2e) |
| Read only when the view is opened or refresh is pressed, never on a file change or at the start. | The same. | *nothing* |
| Count every neighbour that is not drawn. | A picture that leaves something out in silence is wrong. | `looks.spec.ts` |
| Say "not read" where nobody read. | "Nothing there" would be believed. | `looks.spec.ts` |
| Write no file of the project. | It only shows. | *nothing* |

## Architecture decisions

**The picture is computed anew from facts, never kept or drawn by hand.** It cannot disagree with the commit it names. The price is that it knows only what a compiler sees. A channel goes as one arrow from who asks to who answers where the types of the code connect the two, and ends at the function that registers the answer where they do not. ([ADR-0159](../../../../09_architecture_decisions/0159-a-planned-change-of-the-architecture-is-text-that-code-checks.md), `⚠ proposed`)

**A change comes as text, out of a file or from another plugin by a command.** The two then need not know each other, and either can be off. The price is a contract that nothing checks at build time.

## Risks and technical debt

- The picture shows what is committed. Work that is not committed is not in it.
- With several components in the middle that share neighbours, their lines cross. A click on one component tells its lines from the others.
