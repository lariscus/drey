# Terminal: find, links, *Open in terminal* (req-601d, req-601e)

Built: web addresses open with `Ctrl+click`; the seam has `searchNext`, `searchPrevious` and `clearSearch` (`shared/plugin-api/terminal.ts`); `Ctrl+F` is recognised (`shared/terminal/keys.ts`). The *Find* button in the panel's head is drawn but disabled.

## req-601d

- **Find bar** in the look of the editor's: match count, previous and next, case, regex. `Ctrl+F` while the terminal has the focus. The seam returns only whether something was found, so the count needs an addition.
- **Links a program marks itself** (OSC 8) underline on hover and open with `Ctrl+click`, like web addresses.
- ***Open in terminal*** in the Files panel opens Drey's own terminal: on a folder in that folder, on a note in the note's folder, as a new tab of the panel. The existing entry (`openInTerminal`) opens the terminal of the operating system.
- **Clipboard.** A program that writes to the clipboard (OSC 52) is asked about once per session. Settings → Terminal: *ask*, *allow*, *never*. Writing only; a program never reads the clipboard.
- **Paste of several lines** into a shell without bracketed paste asks first, with a switch in Settings → Terminal.

## req-601e

- `path:line` in the output is a link that opens a tab in Drey.
- The hosts of `~/.ssh/config` appear as detected profiles, as suggestions. Azure Cloud Shell is not taken.

## Not wanted

- Terminals as editor tabs: only the panel, by default in the bottom dock.
- Restoring the scrollback after a restart: tabs, panes and folders only.
- Anything that lets the model near a shell (sending a selection to the Assistant, "explain the last error", a tool that runs a command). It needs its own decision and an ADR.
