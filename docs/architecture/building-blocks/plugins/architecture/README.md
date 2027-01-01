# Architecture

The Architecture plugin shows what a project does and how its components work together. For each function of the project, such as *Save a note*, it draws the components that take part and the way through them, step by step. From there one goes up to the large parts of the whole project, and down into one component. For any single component it draws who uses it and what it uses. A planned change is drawn into the picture of the function it touches, with what is not built yet dashed; above it stands the report of the change, and beside it the page whose words change. A person writes which components belong to a function and in what order things happen; everything else is read from the code of one commit, and every written name and step is looked up there. It is a block of its own because most people who write notes have no use for it, and because reading code is heavy work that must not happen unasked.

This page opens the block *Architecture* of [Drey](../../../README.md#5-building-block-view), inside [Plugins](../README.md#the-plugins).

## Context and scope

### Responsibility

**It is responsible for**

- drawing the functions a project describes, and saying at each step whether the code proves it,
- choosing which components the picture of a component or a change shows, counting the others, and drawing it,
- when the code of a project is read, and keeping the facts,
- finding the function a change touches, and the page of `docs/architecture` that speaks of a component,
- naming who calls what a change touches,
- saying what was not read, and which files differ in the working folder.

**It is not responsible for**

- reading code: the [code reader](../../code-reader/README.md),
- the form of a planned change: [`parseChange`](../../../../../specs/architecture-change.md),
- which functions a project has: whoever writes its [picture files](../../../../../specs/architecture-pictures.md),
- the rules a change is checked by: `checkChange` of the same format,
- drawing the report and the page: the cards of the [plugin host](../../plugin-host/README.md),
- confirming a change: whoever hands it over.

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| View `architecture` | Owner | See what the project does, step by step; its large parts; a component from the inside; who uses any component; open the code at a step |
| [Picture files](../../../../../specs/architecture-pictures.md) `*.pictures.json`, `*.picture.json` and `system.picture.json` | Whoever documents a project | Say which functions there are, their components and their steps |
| Command `architecture.showChange` | Any plugin that has a planned change | Show the picture with it, the report above and the page beside it. The payload is in the [guide for authors](../../../../../plugins/authoring/main.md#showing-a-planned-change) |
| Row *Show in Architecture* on `*.change.md` | Owner | Open a planned change from its file: in the menu of Files and in the `⋯` menu above the text |
| Settings page | Owner | Switch the view on |

**Uses**

| Neighbour | What for |
|---|---|
| [Code reader](../../code-reader/README.md) | The facts of a commit, through `CodeFactsProgram` |
| [Plugin host](../../plugin-host/README.md) | Registration, the cards `createChangeReport` and `createChangedPage`, the folders of the open workspace, the calls between the two parts |
| [Shell](../../shell/README.md) | The whole space of a view, and opening a file at a line |

## Building block view

![Architecture consists of Waking, Session, Side, FunctionView, SystemView, ComponentView, Report and PagePanel in the window, of the rules CodeMap, pictureOf, pictureWith, usersOfChange, insideOf and Lines, and of Projects, Readings, Looks, Pages, FunctionPictures, Connections and SystemDrawer in the main process](parts.svg)

*The main process part reads, chooses and proves; the window part places and draws.*

### `Waking`: asleep or awake

The plugin is loaded with Drey but sleeps: no view, no icon and no question to its main process part. It is awake while its setting is on, and while a change is shown that came out of a file or from another plugin. A text that does not keep the form wakes nothing: `faultsOf` names the lines that are wrong. When the owner closes such a change and the setting is off, it takes its view away again, stops a reading and lets go of the facts in memory.

### `Session`, `Side` and `ComponentView`: the view

`Session` holds what is shown, the change that lies on it, the way back and the reading that runs; it draws nothing. A change stays while the owner goes from picture to picture, until he closes it. `Side` lists the functions of the project and holds the search for any other component under them. A project without picture files gets a sentence that says so, its architecture pages, and the search. `ComponentView` shows one component, or a change that no function has: `Canvas` draws the picture and marks what is clicked without moving anything; `Details` lists all ways of the component or arrow that was clicked, and what could not be traced.

### `FunctionView`: one function

`FunctionView` draws the picture of a function and, beside it, its steps or what was clicked. The components stand in lanes by where they run. The main way is strong, side ways are paler, and connections that no step takes are drawn on demand. A click on a line number opens the file there. A step the code does not prove stands in its place and says why.

At first the side ways are drawn only in a picture of at most twelve lines. With more of them the main way stands alone, and one click adds the others.

From a component that is picked one goes into it. `insideOf` chooses its members: those on the way of the function first, then those that have to do with other components of the picture. Each says public or private, and the first sentence of its comment. Under the picture stands what goes in and what comes out, with the fields. `allCallsOf` lists, on demand, every call from the first step on in the order of the source text.

### `Report` and `PagePanel`: the change in words

`Report` stands above the picture and takes at most half of the height. What does not fit the code stands on top, each point with the line of the plan. A name leads to its box and to its place on the page; a line of who is affected opens the code. `PagePanel` shows the page the change alters, at the place that speaks of what was clicked, and `Beside` lets the owner choose between it and the details. If no page names what was clicked, the page stays as it is and a line says so. A page whose new text could not be put into it is not shown at all: the reason stands in its place, because its text of today would pass for the planned one.

A page belongs to a component when it has the name in code signs. A heading counts more than the row of a table, and that more than a mention (`pagesNaming`). A page the change alters comes before all others.

### `SystemView`: the whole project

`SystemView` draws the parts a person named in `system.picture.json`, and between them how many files import something, how many channels are asked or told, and how many files of the plugins use the plugin interface. `SystemDrawer` counts them. A connection the file calls quiet, and a folder that lies in no part, are listed under the picture and not drawn. A part leads to the functions whose components lie in it.

### `FunctionPictures` and `Connections`: written and looked up

`FunctionPictures` reads the picture files of the commit whose code was read, so that text and code never come from two states. `Connections` finds everything that goes between the components of a picture: direct calls, channels, functions that are handed in, calls through an interface, and plugins that registered. Each written step is then looked up among them: it is *proven*, *partly proven*, for instance where a function is handed on and called somewhere else, or *not found*. A name that several components share counts only if one of them lies in the folder of its lane.

### `pictureWith` and `usersOfChange`: a change on a picture

`Looks` puts a change on the function whose picture has most of what the change names. `pictureWith` marks there what changes or goes and gives each new component a free place beside those it is connected with. What the change names and the picture does not have is listed below it. If no function has any of it, the components of the change are drawn as `pictureOf` chooses them. The picture of the whole project and that of a neighbour keep the report, but mark nothing.

`usersOfChange` names who calls exactly the member or channel that changes. Who speaks to an interface that several classes answer for *may use* it, and is named with these words. Other files that use its component are only counted, because a call can be there that nobody could trace. The calls the reader could not place at all, but that have the name of what changes, are named with their line. A component is called *not affected* only when none of this holds for it.

### `CodeMap`, `pictureOf`, `layOut` and `Lines`: the picture

`CodeMap` turns the facts into connections between components. A call to an interface counts for the class behind it when exactly one stands there; the way then names the interface. It also says what a component is called on screen: by its part in `docs/architecture/parts-of-code.yaml`, where several files export its name.

`pictureOf` puts what the picture is about into the middle, who uses it at the left and what it uses at the right. It shows 20 components at most and 9 at a side: first those a change touches, then classes before functions, and rare neighbours before those everybody uses. All others are counted by the part of the project they lie in, or by folder where it names none, and a click lists them. A connection between two neighbours is not drawn.

`layOut` places three columns and lets lines run only in the free room between them, so no line passes behind a component. A label stands beside its neighbour, in a row of its own. It computes places from the length of the names and measures nothing.

`Lines` draws the lines of the three other pictures. A line that would run behind a component goes around it, and a label looks for a place on its line, or beside it, where it covers no component, no title and no other label. `hiddenIn` names what cannot be read all the same. None of these rules knows the window or its elements, so a picture can be laid out without Drey.

### `Projects`, `Readings`, `Looks` and `Pages`: the main process part

`Projects` lists the git repositories among the folders of the open workspace. No request can name any other folder. The file of a change belongs to the repository it lies in. `Readings` has the commit read that is checked out, one at a time, and keeps the facts. `Looks` answers for a component or a change; without facts it says `unread` of every component of a change. Beside the commit `Readings` names the files that differ from it in the working folder, because a line number can be wrong there. When git gives no answer, that is not taken for an empty one: the window says that it is not known, and the next look asks again. `Pages` reads the files below `docs/architecture` as they lie in the folder, so a page that is not committed is seen too.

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
    V->>L: the functions of the project
    L-->>V: functions, how many steps were not found
    V->>L: picture of a function, a component or a change
    L-->>V: components, connections, steps with their proof, what is counted, the checked change
    opt a change is shown
        V->>L: the page that speaks of what was clicked
        L-->>V: the page with the words of the change
    end
```

An earlier picture stands while a reading runs. A commit whose reading failed or was stopped is read again only when the owner presses refresh.

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| Facts of a commit, about 10 MB for Drey | `architecture/data` in Drey's user data folder | The last three commits of each project; read again |
| Facts in use | Memory of the main process | Until the plugin goes to sleep |
| What is shown and the way back | Memory of the window | Until Drey ends |

### Rules

| Rule | Why | Held by |
|---|---|---|
| Asleep, register no view and ask the main process part for nothing. | Nobody asked for it, and a reading takes a gigabyte. | `waking.spec.ts`, `architecture.spec.ts` (e2e) |
| Read only when the view is opened or refresh is pressed, never on a file change or at the start. | The same. | *nothing* |
| Count every neighbour that is not drawn. | A picture that leaves something out in silence is wrong. | `looks.spec.ts` |
| Cover nothing in the main way of a picture of Drey: no label on a component, no line behind one. | A picture nobody can read says nothing. | `legible.spec.ts` |
| Show a step or a name the code does not have at its place, never leave it out. | A picture that hides what went wrong is believed. | `functions.spec.ts`, `function-view.spec.ts` |
| Say what a change names and the picture does not show. | The same. | `overlay.spec.ts` |
| Read no page a link leads out of the project to. | The folder of a project may come from somebody else. | `pages.spec.ts` |
| Ask no fact which language it comes from. | The facts are the contract; a language is added in the [code reader](../../code-reader/README.md) alone. | *nothing* |
| Say "not read" where nobody read. | "Nothing there" would be believed. | `looks.spec.ts` |
| Write no file of the project. | It only shows. | *nothing* |

## Architecture decisions

**A picture is computed anew from facts, never kept or drawn by hand.** What a person writes, the choice of components and the order of the steps, is checked against the same facts. The price is that a picture proves only what a compiler sees. A channel goes as one arrow from who asks to who answers where the types of the code connect the two, and ends at the function that registers the answer where they do not. ([ADR-0159](../../../../09_architecture_decisions/0159-a-planned-change-of-the-architecture-is-text-that-code-checks.md), `⚠ proposed`)

**A change comes as text, out of a file or from another plugin by a command.** The two then need not know each other, and either can be off. The price is a contract that nothing checks at build time.

**The page is found by the name in it, not by a link somebody keeps.** No list can go stale, and any project with pages gets it. The price is that a component whose name stands on no page has none, and that two components of one name share theirs.

## Risks and technical debt

- The picture shows what is committed. Work that is not committed is not in it; the view only names the files that differ. The pages are those in the folder, so the two can be of different ages.
- That each step exists is checked, that the steps happen in the written order is not.
- With the side ways or all connections drawn, a line can pass under the label of another one, and a label can touch the title of a lane.
- With several components in the middle that share neighbours, their lines cross. A click on one component tells its lines from the others.
