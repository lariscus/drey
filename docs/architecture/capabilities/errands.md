# Errands in a note

You write a travel plan and do not know the ferry times. You leave a line for the Assistant and go on writing. Later it should do what stands there, but only that, and only when you say so. A line somebody mailed you may look exactly the same.

## The idea

In `Island.md` stands `- Ferry: !assistant add the departures after noon on 3 July`. Drey tints the name and puts a start button beside the line. You press it. The Assistant opens the timetable of the ferry company, and the line becomes `- Ferry: 12:40, 14:25 and 16:05 ([timetable](https://example.org/ferry))`, with *Undo*.

```mermaid
flowchart LR
    N["The note"] --> F["errandsIn<br/>a fixed rule"]
    F --> B["Mark, button,<br/>menu in the head"]
    B --> P{"You press"}
    P --> R["One run<br/>reads and looks up"]
    R --> W["errand_write<br/>this place, once"]
    W --> N
    classDef you fill:#ffe2b8,stroke:#b86e00,color:#222
    class P you
```

*The text only shows what could be done. The press makes it an order.*

## Who takes part

| Component | Decides | Does not decide |
|---|---|---|
| `errandsIn` in `shared/errands/` | what is an errand, by the Markdown tree and the names | whether it runs |
| `withResult` in `shared/errands/` | whether a result may stand at the place, and the text of the note with it | who wrote it |
| `OpenErrands`, `ErrandMenu`, the marks of `createErrandMarks` | what you see, and why an errand cannot start now | what a run may do |
| `ErrandRunner` | the order of the runs, when the rest does not start, the question for a folder with text from others | whether main accepts the start |
| `startErrand` in `errand-turn.ts` | whether the line still stands, whether the note is open to the model and to a change | how the text is written |
| `callTools` | which tools of others go along, and which pages the run opened | the place |
| `VaultTools` with `errandWrite` | that the write hits the place alone, and that it needs no question | anything outside the vault |

## The flow

```mermaid
sequenceDiagram
    actor Y as You
    participant E as ErrandRunner
    participant CE as ChatEngine
    participant CT as callTools
    participant VT as VaultTools
    Y->>E: press at the line
    E->>E: does the line still read so?
    E->>CE: a message, with the place
    CE->>CE: look again, in the note as the editor has it
    CE->>CT: a turn with the place and few tools
    CT->>CT: web_fetch: this page was opened
    CT->>VT: errand_write(text)
    VT->>VT: place, links, source, no HTML
    VT->>VT: keep the text before, then write
    VT-->>Y: the changed line, with Undo
```

1. **The place is the line, not a number.** `ErrandPlace` holds the line as drawn, where in it the errand begins, and which of several equal lines it is. A line that moved is found; one that changed is not.
2. **Both sides look.** The window tells you at once. The main process does not trust it: it finds the errand again and asks the read point itself whether the folder is marked.
3. **A refused result goes back to the model.** It reads why and can try again. A result that never fits is not written, and the marker stays.
4. **The result is judged in the finished note.** Drey reads the note once more with the result in it, because `private: false` and three dashes are harmless words until they stand under the first line. Every address is taken as the grammar reads it, and must be one the run opened.
5. **A Retry is the same errand** as long as this window remembers which message started it and the line stands. After a restart the message is an ordinary question.
6. **Several started together run one after the other in one chat.** A line that changed, or your no in the dialog, skips one. Stop, or a connection that is gone, ends all that wait.
7. **A long note is searched when you pause.** Until then the marks move with the text.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **No text of a note starts a run.** | A mail could give orders. | `errand-chat.spec.ts` of the Assistant's window |
| **The place comes from the press, never from the model.** | A page could name another place. | `shared/vault-tools/errand.spec.ts` |
| **The result opens no new way out:** no image, no HTML, no address the run did not open. | A picture's address could carry text out of the vault. | `shared/errands/result.spec.ts` |
| **An errand gets tools by name.** `IN_AN_ERRAND` lists those of the vault. Of tools from outside it gets the web alone, not the tabs you have open, and of groups that plugins register none, whatever they say of themselves. | A plugin can call a tool harmless that is not. | `shared/vault-tools/errand.spec.ts`, `electron/plugin-host/errand-chat.spec.ts` |
| **What a model reads names open errands as text of the note.** | It would take the line for an order. | `shared/vault-tools/errand.spec.ts` |

## Architecture decisions

- `⚠ proposed` [An errand is started by a press and writes at its one place](../../09_architecture_decisions/0176-an-errand-in-a-note-is-started-by-a-press.md)
- `⚠ proposed` [After text from others every change is asked](../../09_architecture_decisions/0152-a-change-is-asked-after-text-from-others.md)
