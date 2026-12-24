# Commands, keys and accessibility

**Decision:** an action is registered as a **command** in one list that the Shell owns. A command has an id, a name and perhaps a suggested key. Only the Shell listens for the keys of commands. A plugin handles keys itself only inside its own panel, menu, dialog or tab.

**Problem it solves:** the core, the editor, a terminal and the plugins share one keyboard. If each of them listened everywhere, two would react to the same key, and nobody could show or change the keys in one place. With one list, the same action can be started by a key, from the command palette and from a menu.

## Who does what

| Building block | Its part |
|---|---|
| `KeybindingService` in the Shell, the list of commands | Holds all commands, finds the one for a key press, applies the owner's own keys, and decides which command wins when two have the same key. |
| Plugin | Registers its commands through the SDK and suggests keys. |
| `SettingsShortcuts`, the shortcut page of the settings | Shows all commands with their keys, shows which keys are used twice, stores the owner's choice under the id of the command. |
| `CaptureHotkey` and `GlobalShortcuts` in the main process | Register keys with the operating system, so that they work while Drey is in the background: the first the key of quick capture, the second those of a few commands. Both report a key that another program already holds. |

## How a key finds its command

```mermaid
flowchart TB
    K["Key pressed"] --> T{"Focus in<br/>a terminal?"}
    T -->|"yes"| L{"Command allowed<br/>in a terminal?"}
    L -->|"no"| SH["Shell program<br/>gets the key"]
    L -->|"yes"| R["Command runs"]
    T -->|"no"| U{"Command<br/>with this key?"}
    U -->|"yes"| R
    U -->|"no"| E["Editor or field<br/>gets the key"]
```

*Commands come before the editor. A terminal keeps nearly all keys, because the program in it needs them. The few commands that work there are listed in `TERMINAL_KEPT_COMMANDS`.*

- **Collisions.** The owner's own key wins over a suggested one. Between two suggested keys the command that was registered first wins.
- **Reserved keys.** Some keys cannot be chosen, for example a letter alone. `chordProblem` says what is wrong with a key, and `RESERVED_CHORDS` lists the combinations that are taken for good. A few fixed shortcuts (`FIXED_SHORTCUTS`) and the mouse buttons cannot be changed; the settings only show them.

## Accessibility

The same mechanism makes most of Drey usable without a mouse. In addition:

- A control shows a ring or another clear mark when it has the keyboard.
- An open dialog holds the keyboard (`holdModalFocus`): `Tab` goes round inside it. When it closes, the control that had the keyboard before gets it back.
- A button that is only an icon has a tooltip and a name for screen readers.
- After most native dialogs that the core opens, the window gets the keyboard back (`refocusRenderer`).
- The usual pairs of text and background have enough contrast in every theme ([The look](the-look.md)).

## What a building block must do

- Register each action as a command, with an id that stays the same. The owner's own keys are stored under this id.
- Suggest a key only for something people do often, and check that it is free.
- Give each icon button a `title` and an `aria-label`.
- Use the dialogs of the SDK, not `alert` or `confirm` of the browser. They hold the keyboard by themselves.

## Rules

| Rule | Why | Held by |
|---|---|---|
| **The owner's own key wins over a suggested one.** | An update must not take a key away. | `keybinding.service.spec.ts` |
| **It is visible which control has the keyboard.** | Without this the keyboard cannot be used. | `edges-guard.spec.ts`, `state-inventory.spec.ts` |
| **An open dialog holds the keyboard.** | Keys would otherwise change the note behind it. | `modal-focus.spec.ts`, `plugin-modal.spec.ts` |
| **A second command with a taken id is refused.** | It would otherwise replace the first one, and its key, without a word. | `keybinding.service.spec.ts` |
| **An icon button has a name.** | A screen reader would otherwise say "button". | *No general test.* Some components check it for themselves. |

## Deviations and debts

- **After a native dialog that a plugin opens, Drey does not give the keyboard back.** The dialogs at the start and for updates do not do it either.
- **Nothing makes a plugin use its own name in the id of a command.** If two choose the same id, the second command is missing, and only the log says so.
- **A plugin's suggested key is not checked** against the keys that cannot be given away. Only the owner's own choice is.
