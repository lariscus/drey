# Architecture pictures

How a project says which functions it has, and what a picture of each one shows: the components that take part, and the
way through them step by step. A person or an agent writes a few small files beside the architecture pages. Drey draws
the picture from them and looks up every name and every step in the code.

For whoever writes such files, for any project, and for whoever reads them with code. The code is
`plugins/architecture/shared/functions/` (form) and `plugins/architecture/main/functions/` (lookup).

The rule behind the form: **write only what the code cannot say.** Which components belong to a function, in what order
things happen and why, is written. Which file a component lies in, on which line a call stands, how a call travels and
what else connects two components is never written: it is read from the code each time.

## The files

They can lie anywhere in the repository; beside the architecture pages is the usual place. They are read from the last
commit, not from the working folder: a new file shows after it is committed and the code is read again.

| File | What it is | How many |
|---|---|---|
| `<name>.pictures.json` | A group of functions: their order, and the texts they share | one for each area |
| `<name>.picture.json` | One function, in the folder of its group | one for each function |
| `system.picture.json` | The large parts of the whole project | one for the project |

In Drey: `docs/architecture/capabilities/saving/` and `docs/architecture/system.picture.json`.

## A function

```json
{
  "name": "Save a note",
  "page": "from-keystroke-to-file.md",
  "sentence": "You press Ctrl+S, and the text is in the file. If it cannot get there, the tab stays dirty and you read why.",
  "way": [
    { "does": "You type. The new text is in the tab.", "block": "EditorService", "method": "updateBuffer" },
    { "does": "The window sends the text to the main process.", "from": "DocSaveService", "in": "saveToVault", "to": "NoteManager", "name": "note:save" }
  ],
  "sideWays": [
    { "name": "Only after a conflict", "steps": [
      { "does": "You see both texts and choose.", "from": "DocSaveService", "in": "ask", "to": "ConflictService", "name": "ask" }
    ] }
  ],
  "lanes": [
    { "title": "Window", "folder": "src/app", "column": 0, "blocks": ["EditorService", "DocSaveService", "ConflictService"] },
    { "title": "Main process", "folder": "electron", "column": 1, "blocks": [null, "NoteManager"] }
  ]
}
```

| Field | Meaning |
|---|---|
| `name` | What the user does, as a short command: *Save a note* |
| `page` | The architecture page that owns the function, from the folder of this file |
| `sentence` | What happens, in one or two sentences the user of the program would understand |
| `way` | The steps from what the user does to the end, in the order in which they happen |
| `sideWays` | What happens only sometimes. `name` says when: *Only after a conflict*. May be left out |
| `lanes` | The components of the picture, by where they run |
| `labels` | Connections that name their line although no step takes them. May be left out |

### A step

`does` says in one plain sentence what happens and what it is good for. The other fields say where the code does it:

- **What one component does by itself:** `block` is the component, `method` its member.
- **A call from one component to another:** `from` is the component that calls, `in` the member the call stands in, `to`
  the component that is reached, and `name` what is used.

A component is an exported class or function, named as in the code; in Go every type and function of a package is one, and in C#
every type, one inside another as `Outer.Inner`. A member may be private. The member of a function is
the function itself: `"from": "readTabs", "in": "readTabs"`. A function that the file of a component keeps to itself
belongs to the component, when it is the only class or exported function of the file.

`name` is, by the kind of the connection:

| The call | `name` |
|---|---|
| a method or a function | its name: `writeGuarded` |
| a channel between window and main process | the channel: `note:save`. `to` is the component that does the work behind it |
| a function that was handed in under another name | the name it was handed in as: `replace` |
| a method through an interface | the name of the method |
| the creation of an object | `constructor`. It is drawn only where a step or `labels` names it |
| functions that others registered | the member they registered with: `save.onNoteSaved` |

### A lane

| Field | Meaning |
|---|---|
| `title` | Where these components run: *Window*, *Main process*, *Package* |
| `folder` | The folder of the code. It decides between two components of one name. `.` stands for the files at the top of the project, without its folders |
| `column` | From the left, beginning with 0, at most 4. Lanes in one column stand one above the other |
| `blocks` | The components from the top; `null` leaves a row free |

The lanes of one column share its rows: a second lane there begins with `null` for every row the first one uses.

The name `Plugins` stands for everybody in the folder of its lane who registered something with a component of the
picture. Who that is comes from the code.

## A group

```json
{
  "group": "Saving and history",
  "pictures": ["save-a-note", "settle-a-conflict"],
  "blocks": {
    "NoteManager": { "decides": "the steps around the write", "doesNotDecide": "whether there is a conflict" }
  },
  "sentences": { "note:save": "The text, and the time the file had when the tab read it." }
}
```

`pictures` names the files without `.picture.json`, in the order of the list. `blocks` says once for all pictures of the
group what a component decides, and what one could think it decides and it does not. `sentences` says what goes over a
connection, by its `name`. Both may be left out.

## The system

`system.picture.json` has `name` (of the project), `page` and `parts`. A part has `name`, `does`, `column`, `row`,
`folders` (from the root of the project, `*` stands for one name, `.` for the files at the top) and `page` (from the root of the project). May be left
out: `ipc` with the parts at both sides of the channels (`window`, `main`); `sdk` with the `folder` of the plugin
interface and `serves`, by the name of a part with plugins the part that serves it; `quiet` with connections that are
only listed and not drawn, `"Window > Shared logic"`.

A name in `folders` has at most one star, a folder at most four, and all parts together have at most 200 folders.

The numbers are never written: how many files and lines a part has, and how many files import something from another
part, is counted in the code. A folder that belongs to no part is named below the picture.

## What is checked

Each reading of the code checks every file again. **Nothing that is wrong is left out silently.**

A file whose form is wrong gives no picture. So does one with a list of more than 200 entries or a text of more than
2,000 letters. Its name stays in the list, with every fault: a field that is missing, a
field nobody knows, a component that stands in two lanes or in the place of another, a step that names a component in no
lane. A file that a group names and that is not there is said there too, and so is a file no group names, a component
under `blocks` that no picture of the group shows, and a sentence whose connection does not exist. A page
of more than 400,000 letters is named there as too long, and no step leads to its place in it.

In a picture, a component is

- **found**, in the folder of its lane or, which is said, in another one;
- **not clear**, when several have the name;
- **missing**, when none has it. Its box stays and says so.

A step is

- **proven**, when the code has exactly this call or this member. Its line in the code is shown;
- **partly proven**, when something of it is there. The step says what is not: the call stands in another member; one of
  several can be meant; the channel is asked, but the code does not say that this component answers; the function is only
  handed on;
- **not proven**, when neither the call nor the member was found.

A step that is not proven keeps its place, its number and its sentence. Either the code has changed and the step is to
be corrected, or the call goes a way the reader does not see. A name that only looks the same is never taken as a proof.

## How to write one

1. Take a function from the side of the user, not from the code: what he does, and what he has at the end.
2. Follow the code from there, and note the components that decide something. Leave out what only passes on or logs. Eight
   to fourteen components can be read; with more, make two functions of it.
3. Write the way so that somebody understands it who reads only the sentences. What happens only sometimes is a side way.
4. Place the lanes so that the way runs from left to right and back, and the most used component stands in the middle row.
   At most twelve lines, side ways included, are drawn at once. With more, the picture begins with the main way.
5. Commit, read the code again, and open the picture. Correct every step that is not proven.
