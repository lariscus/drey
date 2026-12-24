# The look

**Decision:** no building block decides on a color, a size or a gap. It names what it needs, for example "background of a card", and for Drey's window one file gives each name its value, once per theme. Such a name is called a **token**. What many panels need, such as icons, a question dialog and pickers, is built once in the core and offered to plugins through the SDK.

**Problem it solves:** the window is drawn by the core and by plugins that do not know each other. With values of their own they would drift apart, and a second theme would have to be built in each of them.

## Who does what

| Building block | Its part |
|---|---|
| `src/styles.css` in the Shell, the token file | Holds the values for dark, light and Washi, a paper-like palette built on light. |
| `ThemeService` in the Shell | Decides which theme applies: the one from the settings or, with *System*, the one of the operating system. It marks the page with it. |
| `AppearanceService` in the Shell | Sets the zoom and the owner's accent color. It adjusts the accent until text on it is readable (`accentForMode`). |
| `PluginHostService`, the plugin host in the window | Adds the style files that a plugin lists in its manifest to the page, and offers the finished parts. |
| Plugin | Uses tokens and the finished parts. |

## How it works

```mermaid
flowchart LR
    S["Settings"] --> TS["ThemeService and<br/>AppearanceService"]
    OS["Operating system:<br/>dark or light"] --> TS
    TS -->|"mark the page"| TK["Tokens"]
    TK --> C["Shell and editor"]
    TK --> P["Styles of plugins"]
    TK -->|"read again<br/>at each change"| X["Terminal, 3D viewer"]
    TS -->|"drawn again for<br/>dark or light"| MD["Mermaid diagrams"]
    TS -->|"loaded again for<br/>dark or light"| DI["draw.io editor"]
```

*A change of theme changes the values behind the names. Nobody has to be told, except components that paint their own pixels.*

The styles of a plugin are part of the same page, so the tokens apply to them without any code. A component that paints on a canvas cannot use a token directly. It watches the page and reads the values again when the theme changes. The terminal does this with `terminalTheme`, the 3D viewer in its `ModelScene`. The draw.io editor is a page of its own in a frame and takes dark or light only when it loads, so `followTheme` loads it again. The editor needs none of it: `dreyEditorTheme` names tokens like any other style.

## Who follows the theme

| Part | Follows? |
|---|---|
| Core, editor, plugins' panels | yes, at once |
| Terminal, 3D viewer | yes, at once, also between Light and Washi |
| Diagrams in draw.io | yes, between dark and light, but not while the editor has the focus or a change is being saved: then it follows afterwards. A diagram edited in this tab keeps its look until it is opened again, because loading the editor again would lose its undo steps |
| A window of Drey before its page is drawn | no, always the dark background (`FIRST_WINDOW_BACKGROUND`) |
| Mermaid diagrams | yes, between dark and light: each is drawn again, and the old picture stays until the new one is ready |
| A web page in the Browser tab | no, it has its own look |
| PDF export | no, on purpose: paper is light |
| Mission Control, Crew's page in the browser | has a setting of its own on each device (`Theme`), and names of its own for the same colors; a test compares them |
| The window of Drey Service | no, always dark, from a style file of its own |

## What a building block must do

- Use tokens. A new token is added only when none of the existing ones fits.
- Take icons, pickers and the question dialog from the SDK instead of building them. Git, Blender and Crew also have dialogs of their own.
- If it paints on a canvas, read the tokens again when the theme changes. The SDK has no event for this today; watch the attributes `data-theme` and `data-palette` on the page, and `style` for the accent, as the terminal does.
- Check it in dark and in light.

How a screen should be designed, beyond the tokens, is in [the design rules](../../agents/ui.md).

## Rules

These tests read the style files in the repository. They cannot see a plugin that somebody installs from a package.

| Rule | Why | Held by |
|---|---|---|
| **Text can be read on its background, in every theme.** | A color that is readable in dark often is not in light. | `theme-contrast.spec.ts`, for a fixed list of pairs. A new pair has to be added to it |
| **Text sizes, corners and gaps come from the scale.** | Many almost equal sizes make a window look restless. | `type-scale.spec.ts`, `design-scale.spec.ts`, `spacing-scale.spec.ts`; old gaps are listed, and the list may only get shorter |
| **Every control shows when the mouse or the keyboard is on it.** | Otherwise nobody can tell what a key press will do. | `state-inventory.spec.ts`, also with a list that only gets shorter |
| **A Mermaid diagram is drawn for the mode on the screen.** | Mermaid fixes the colors when it draws, so `mermaidConfigFor` gives it those of one mode. | `mermaid-widget.spec.ts`, `transcript-diagram.spec.ts` |
| **Whoever reads the tokens itself watches the mode and the palette.** | Light and Washi are the same mode, so the old colors would stay. | `theme-watchers.spec.ts`, for the terminal, the 3D viewer and draw.io |
| **Movement stops when the system asks for less of it.** | Movement makes some people ill. | `motion-guard.spec.ts`, for movement that styles make in Drey's window |
| **No color stands directly in a style.** | It would not change with the theme. | *Nothing holds this.* |

## Deviations and debts

- **A draw.io tab in which the diagram was edited keeps its look** when the theme changes, until it is opened again.
- **The window of Drey Service has dark colors of its own.** They were copied once and already differ from Drey's.
- **A few fixed colors remain**, such as the shade behind a dialog.

No test covers these three.
