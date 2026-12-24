# 3D models

3D models draws a 3D model file in a tab and shows its size and parts. For CAD and Blender files it cannot draw, it shows a card with ways to open them in their own program. It is a block of its own because it can be switched off, and because only it needs a 3D library.

This page opens the block *3D models* of [Drey](../../../README.md#5-building-block-view), inside [Plugins](../README.md#the-plugins).

## Context and scope

### Responsibility

**It is responsible for**

- which file kinds it takes: `.glb`, `.gltf`, `.obj`, `.stl` and `.fbx` are drawn; `.blend`, `.dwg`, `.dxf`, `.3ds`, `.max` and `.skp` get a card, and the settings can change that second list,
- loading a model from the vault and drawing it, with its measures and details,
- *Preview* and *Show dimensions* in the menu of the Files panel,
- opening a file in the default program or a chosen one, showing it in File Explorer, and reading the preview picture of a `.blend`.

**It is not responsible for**

- changing a model: the plugin writes no file in a vault and sends nothing to a model,
- tabs, the Files panel and reading bytes from a vault: the [Shell](../../shell/README.md) and the [vault layer](../../vault-layer/README.md),
- working with Blender: the [Blender plugin](../blender-bridge/README.md) does that.

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| A tab kind and a file opener | Shell, core when a file is opened | Look at a model or a file card |
| Two rows in the menu of the Files panel | Files panel | *Preview*, *Show dimensions* |
| A settings page | Shell | Unit, grid, box, card kinds, programs |

**Uses**

| Neighbour | What for |
|---|---|
| [Plugin SDK](../../plugin-host/README.md) | Vault bytes, tabs, settings, and calls from window to main process |
| [Vault layer](../../vault-layer/README.md) | Turn a vault path into a path on disk |
| three.js, in the plugin as one file | Read model formats and draw |
| Other programs and File Explorer | Open or show a file |

## Building block view

![In the window the ways in open a viewer tab or an info card, the viewer loads a model and draws it; in the main process three components open programs, keep the chosen ones and read Blender previews](parts.svg)

*Drawing happens in the window; what the window may not do, the main process part does for it.*

### The ways in

This part registers the tab kind, the file opener and the two menu rows. `classify` says for each file whether it is drawn, gets a card or is none of the plugin's business. It registers the opener again when the list of card kinds changes, so a change counts at once. *Show dimensions* loads a model with the same loader and reports its size without opening a tab.

### `ViewerTab` and `ModelScene`: the model in a tab

`ViewerTab` shows loading, the model, or the reason why not. It has four views (free, top, front, side), a grid, a box with three measures and a Details pane with counts and materials (`renderDetails`). `ModelScene` draws the model, and it draws only after a change, so an idle tab costs no work. It owns the local addresses it made for pictures and gives them back when it closes.

### `loadModel`: from bytes to a model

It turns bytes into an object that three.js can draw. It decides which other files a model needs, reads them only from the model's vault and hands three.js local addresses. [Opening a model](capabilities/opening-a-model.md) shows the flow and what differs between the formats.

### three.js

This is a free library for 3D in web pages, kept in the source as one bundled file with its version and checksum noted beside it. The first use loads it (`loadThree`), so the start of Drey does not wait, and nothing is downloaded. A new version is put in here.

### `mountInfoCard`: a card instead of a picture

It shows name, kind, size and date of a file that cannot be drawn, and the preview picture that Blender stored in a `.blend`. Its three buttons (`createFileActions`) also appear in the Details pane: default program, *Open with*, and show in File Explorer.

### `SettingsStore`: the settings

It holds unit, grid, box and the list of card kinds, checks each stored value and tells open tabs and the opener about a change. The settings page also lists the program chosen for each extension (`ProgramList`).

### The file actions in the main process

They are the only part that starts anything. The window names a file or an extension, never a program. The main process finds the file on disk itself. `mayOpenInDefault` keeps files that run away from the default program, and the owner is asked before that program gets a kind the plugin does not know.

### `ProgramStore`: the owner's choices

It keeps the two choices the owner makes in a dialog: one program per extension, and the kinds the default program may open. They lie in a file of the main process, because the window can write the plugin's settings.

### `blendThumbnail`: the preview of a Blender file

It reads at most the first 8 MB of a `.blend`, also a compressed one, unpacks at most 4 MB of it and returns the stored picture. A file compressed with a method that this version of Node lacks gives no picture.

## Runtime view

Loading a model, and what happens when a file it names is missing, is shown in [Opening a model](capabilities/opening-a-model.md#the-flow).

### Open a file in another program

```mermaid
sequenceDiagram
    participant C as Info card (window)
    participant F as File actions (main)
    participant P as ProgramStore
    actor O as Owner
    participant X as Other program
    C->>F: choose a program for .blend
    F->>O: file dialog
    O-->>F: a program
    F->>P: remember it
    C->>F: open this file with it
    F->>P: which program for .blend?
    P-->>F: the chosen one
    F->>X: start it with the file
    C->>F: open this file in the default program
    F->>F: allowed kind, nothing that runs?
    F->>O: ask, for a kind the plugin does not know
    F->>X: hand over to the system
```

A cancelled dialog leaves the list as it was. A program is started only if it still exists, and on Windows only if it is an `.exe`. The default program gets no file whose ending is on a fixed list of programs, scripts, installers and macro files, whatever the list of card kinds says. Such a list is never complete, so the owner is asked about every other kind the plugin does not know. A program the owner chose gets every file of its extension, without this check. A failure is shown as a short message, and nothing is changed.

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| Unit, grid, box, card kinds | The plugin's settings | Defaults apply |
| Programs and allowed kinds | `model-viewer/programs.json` in Drey's data folder, written only by the main process | The owner chooses again |
| A marker that the old list was taken over | Beside it | It stops a second takeover, also when `programs.json` is lost |
| Loaded model and measures | Memory of an open tab | Read again from the vault; the tab is remembered by vault and path |

An earlier version kept the programs in the plugin's settings. They are taken over at one start and removed there. The marker is written first; if it cannot be written, nothing is taken over.

### Rules

##### INV-MV-01 A model file cannot make the viewer reach beyond its vault

Whatever a model file names, the viewer reads it from the vault of the model or not at all. It never loads anything from the network, and it never reads a path that leads out of the vault by its name.

A `.gltf` from a mail names the picture `https://tracker.example/pixel.png`, or `../../../Users/name/.ssh/id_rsa`. Loaded as written, the first would tell a stranger that the file was opened, and the second would read a file outside the vault.

Every file is therefore read through the vault and handed to three.js as a local address. Any other address leads to nothing ([what a model may load](capabilities/opening-a-model.md#what-a-model-may-load)).

**Today:** The border of the vault is checked by the name of the path, not on the disk. If a folder in the vault is a link to a place outside, a file behind it is read.

**Held by:** `shared.spec.ts` (a path beside the model is found, one that leads out is refused) and `model-load.spec.ts` (real files load with what they name; a missing picture is reported). *No test loads a model that names a network address.*

| Rule | Why | Held by |
|---|---|---|
| The window never names the program to start. | A mistake in the window could otherwise start anything. | `index.spec.ts` |
| Ask before the default program gets a kind the plugin does not know. | The list of kinds is only a setting. | `index.spec.ts` |
| Never give the default program a file whose ending is on the list of things that run. | A script in a folder from outside would start with one click. | `index.spec.ts`; `openable.spec.ts` for a Windows stream name |
| File actions take a vault path and find the file themselves. | A full path from the window could lie anywhere. | *nothing* |

A new format to draw needs its name in `VIEWER_EXTENSIONS`, a case in `loadModel` and its loader in the library bundle. Files it names must come through the vault, and its loader must get the address manager that blocks every other address. A new way to open a file belongs into the main process, with a vault path as its only input.

## Architecture decisions

**Only what is cheap to show is drawn; the rest goes to its own program.** Drey does not become a CAD program, as it renders no Office documents. The price is that a CAD or Blender file cannot be looked at in Drey beyond its stored picture. ([ADR-0066](../../../../09_architecture_decisions/0066-office-documents-open-in-their-own-program.md), whose idea this follows `⚠ inferred`)

**The plugin reads a model's files itself and gives three.js only what it has read.** A file from outside can then not make the viewer contact a server or read beyond the vault. The price is own code for each format that names other files.

**The programs are kept in a file of the main process.** The window can write the plugin's settings, and a window must not be able to make either choice. The price is a second store and a one-time takeover from the old list.

**The library is one committed bundle, loaded on first use.** A page served from a plugin address cannot resolve the library's own imports, and the start should not pay for it. The price is a manual update with a build script, and a large file in the source.

**The model is read and drawn on the window's own thread.** The price is that a large model stops the whole window while it is read ([why](capabilities/opening-a-model.md#large-files)).

## Risks and technical debt

- A large model stops the whole window while it is read. It cannot be cancelled, and no progress is shown.
- A tab does not notice when its file changes on disk. It must be closed and opened again.
- One unit in a file is taken as one metre. An `.stl` has no unit and is often drawn in millimetres, so a part of 30 mm is shown as 30 m. An `.fbx` names its unit, but the plugin does not use it.
- An `.obj` without any readable shape gives an empty view of size 0, not an error.
- Closing a tab gives back only the colour picture of each material, not pictures for roughness or relief.
- A `.gltf` compressed with a method that needs further program files, such as Draco, cannot be read.
