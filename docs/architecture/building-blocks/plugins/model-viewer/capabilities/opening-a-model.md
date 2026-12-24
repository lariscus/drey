# Opening a model

You click a model from somewhere on the internet. How does it get onto the screen, and what can such a file make Drey do?

## The idea

A model is often not one file. `boats/rack.gltf` is a text that describes the rack. It says: the points are in `rack.bin`, the surface is the picture `textures/oak.jpg`. Whoever draws the rack must fetch these files too.

The library that draws, three.js, would do this by itself, from any address written in the file. That is what Drey does not want. So the plugin turns it around: **it fetches the files first, from the vault, and gives three.js only what it has fetched.** For each file three.js gets an address that exists only inside this window. Every other address it might ask for leads to nothing.

You notice this only when something is missing. For a `.gltf` the tab then names the file that is missing or lies outside the vault. Other formats are drawn without it.

## Who takes part

```mermaid
flowchart LR
    TAB["ViewerTab<br/>one tab"] --> LM["loadModel<br/>one way per format"]
    LM -->|"read"| MF["ModelFiles<br/>only this vault"]
    LM -->|"bytes and<br/>local addresses"| TH["three.js"]
    TH --> MG["managerFor<br/>blocks all other addresses"]
    TAB --> SC["ModelScene<br/>draws"]
```

*three.js never opens a file. It gets bytes, and pictures under local addresses.*

| Component | Decides | Does not decide |
|---|---|---|
| `ViewerTab` | what you see: loading, the model, or the reason why not | how a format is read |
| `loadModel` | which files a model needs, and what happens when one is missing | where they come from |
| `ModelFiles` | that only the vault of the model is read | which files are needed |
| `managerFor`, the address manager | which addresses three.js may use | |
| `ModelScene` | when a picture is drawn, camera, grid, measures | what is in the model |

## The flow

### A model that loads

```mermaid
sequenceDiagram
    participant T as ViewerTab
    participant L as loadModel
    participant V as Vault (core)
    participant X as three.js
    participant S as ModelScene
    T->>T: show "loading"
    T->>X: load the library, only the first time
    T->>V: read rack.gltf
    V-->>T: all its bytes
    T->>L: rack.gltf and its bytes
    L->>V: read rack.bin
    L->>V: read textures/oak.jpg
    L->>L: put text and points into one block
    L->>X: read this block
    X-->>L: the model
    L-->>T: the model, and which files it used
    T->>T: tab still open? show the measures
    T->>S: draw
```

*Everything the model needs is there before three.js starts.*

### A model that does not

```mermaid
sequenceDiagram
    participant T as ViewerTab
    participant L as loadModel
    participant V as Vault (core)
    T->>L: rack.gltf and its bytes
    L->>L: a picture lies at https://tracker.example/...
    L-->>T: refused, with this address
    T->>T: show the reason and "Retry"
    Note over T,V: you repair the file, Retry
    T->>V: read rack.gltf again
```

*The network address is found while reading the text of the model. No request leaves the computer.*

### Step by step

1. **The tab shows that it is loading** and gets three.js (`loadThree`). The library is loaded once for the window. If that fails, the next model tries again.
2. **The bytes of the file are read** by the main process and handed to the window.
3. **`loadModel` finds out what else is needed.** `externalResources` lists the files that a `.gltf` names, and `resolveRelative` says where in the vault each of them lies. How far it goes depends on the format; see below.
4. **For a `.gltf` everything is packed into one block** (`packGlb`), in the form of a `.glb`. three.js would otherwise fetch the points like a page from the network, and the window does not allow this even for local addresses. Pictures are loaded as pictures, which is allowed.
5. **three.js reads the block** and returns the model.
6. **The tab looks whether it is still open.** If you closed it meanwhile, the result is dropped.
7. **The model is measured and drawn.** From now on `ModelScene` draws only after a change: the camera moved, the tab got another size, you pressed a switch, or the colours of Drey changed.
8. **On closing** the tab gives back the shapes, the main picture of each surface and the local addresses. If the model is still loading then, a picture that arrives later gives back its address at once.

If anything fails, the tab shows a reason, a *Retry* and the button for the default program. An empty tab would leave you guessing.

## What a model may load

A path in a model counts from the folder of the model. A path with a scheme (`https:`, `file:`), a path from the top (`/...`) and a path that climbs out of the vault with `..` are refused.

| Format | What is loaded with it | If a file is missing or refused |
|---|---|---|
| `.glb` | nothing, all is inside | drawn without that surface |
| `.gltf` | points and pictures | the tab shows which file |
| `.obj` | its material file and the pictures named there | drawn grey, or without the picture |
| `.stl` | nothing, it knows no surface | |
| `.fbx` | nothing, only what is inside | drawn without that surface |

Why is a `.gltf` stricter? Its points can be in another file. Without them there is nothing to draw. An `.obj` has its points inside, and the shape is what you came for.

A `.gltf` compressed with a method that needs further program files (such as Draco) cannot be read. The tab says that it could not read the model.

## Large files

Nothing limits the size of a file. What a large one costs:

- **Reading does not block.** The main process reads, and you can go on working.
- **three.js does block.** It works in the window itself, on the same thread that draws the whole of Drey. While it reads a large model, nothing reacts: no key, no click, no other tab. It cannot be cancelled, and there is no progress to see. Closing the tab helps only before this step.
- **Memory:** the file lies there several times for a moment, once as read, once as a copy for three.js, and for a `.gltf` once more in the packed block.

The way out would be a *worker*, a second thread in which three.js reads while the window goes on. The bundle holds no such part today.

The info card has no such problem. For a `.blend` of any size only the first 8 MB are read, in the main process.

## What is written where

Nothing in the vault. The measures and the model exist only while the tab is open. An open tab is remembered with the vault and the path, and at the next start the file is read anew.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **Read every named file through `ModelFiles`** ([INV-MV-01](../README.md#inv-mv-01-a-model-file-cannot-make-the-viewer-reach-beyond-its-vault)). | It knows only the one vault. | `model-load.spec.ts` for `.gltf` and `.obj` |
| **Give every loader the address manager.** The one for `.stl` needs none, since the format names no other file. | A loader without one follows any address in the file. | No test |
| **Say which file is missing.** | "Could not read" does not help you repair it. | `model-load.spec.ts` |
| **A broken file is an error, never an empty view.** | You would look for the fault in the camera. | `model-load.spec.ts` for `.glb` and `.gltf`. A broken `.obj` still gives an empty view |
| **After each wait, look whether the tab is still open.** | The model would be drawn into a tab that is gone, and its memory never given back. | No test |
| **Draw only on a change.** | A tab in the background would keep the graphics card busy. | No test |

## What is not good yet

- Pictures for roughness, relief and the like are not given back when a tab is closed. Only the picture for the colour is.

## Where a change goes

- **Reading in a worker:** around the call of `loadModel` in the tab. The security policy of the window allows a worker from its own files. The finished model must be brought back into the window, which is the harder part.
- **Reloading when the file changes:** the tab listens to the changes the vault reports and calls its own `start` again.

## Architecture decisions

- [Plugins and the core](../../../../../09_architecture_decisions/0044-runtime-plugin-system.md)
