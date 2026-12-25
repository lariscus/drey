# Web links: architecture

## Introduction and goals

The plugin lists the web addresses of the open note in a panel of Drey, to open or to copy them. It never changes a note.

## Context and scope

Drey loads the plugin and gives it two interfaces: `ctx` in the main process and `api` in the window. The plugin talks to
nothing else. It stores nothing, and an address is opened by the system's browser, only on a click.

## Building block view

```mermaid
flowchart TB
    W["Window side<br/>plugin/renderer"] --> S["Finding links<br/>plugin/shared"]
    M["Main side<br/>plugin/main"] --> S
```

*Both sides find the addresses with the same code, so they cannot name different ones.*

| Block | Folder | Decides | Does not decide |
|---|---|---|---|
| Window side | `plugin/renderer` | When the panel is drawn anew, and what a click does | What counts as an address |
| Main side | `plugin/main` | Which note is read when somebody asks for the links of a file, through the channel `linksInFile` | What counts as an address |
| Finding links | `plugin/shared` | What an address is and which heading it stands under: `webLinks` | Where the text comes from |

## Architecture decisions

**Finding is pure.** `webLinks` takes a text and gives a list. It knows neither Drey nor files, so it is tested without a host.
