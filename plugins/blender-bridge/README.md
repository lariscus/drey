# Blender (`blender-bridge`)

A Drey plugin that connects to a **running Blender** and lets you and Pia work in it. Off by default: switch it on under *Settings → All plugins*.

## Connection: the add-on *MCP for Blender*

The plugin talks to the add-on **MCP for Blender 2.0** (Siddharth Ahuja, `blender_mcp.py`), which you install in Blender yourself. It listens on TCP `localhost:9876` and takes one JSON request per command, `{"type", "params"}`.

- **Tested against protocol 16** (add-on 2.0, Blender 5.3.0). `get_addon_info` is asked on every refresh and before every command.
  - An add-on reporting an older protocol is refused: nothing else is sent to it, and the panel, the Files menu and the Assistant name both versions.
  - A newer one is used with the status *untested add-on protocol*.
  - It is refused only if one of the commands the plugin uses is missing.
- **Commands used:** `get_addon_info`, `get_scene_info`, `get_viewport_screenshot`, `execute_code`. Nothing else is ever called.
  - Never the telemetry commands: telemetry is never enabled, and `set_telemetry_consent` is never called.
  - Never the add-on's paid or remote integrations (Poly Haven, Sketchfab, Hyper3D, Hunyuan3D, Tripo, Meshy, World Labs).
  - The add-on's own scene settings (`blendermcp_*`, including the switches of those integrations) are filtered out of the panel's properties and refused by `blender_set_prop`.
- **The risk:** the add-on has **no token**. While it listens, **any program on this computer can run Python in Blender** through port 9876. Drey cannot change that. Settings → Blender says it in one line; switch the add-on's server off when you do not need it.
- **Host and port** come from Settings → Blender, or per project from the project file (`host:`, `port:`), so several Blenders can run side by side. Pictures, renders and imports go through files, so they need a Blender on this computer; for one elsewhere the panel says so.
- The plugin speaks to its own `BlenderConnector` interface (`main/connector.ts`). An own add-on with a token can become a second connector without changes elsewhere.

## What it offers

- **Blender panel** (right dock):
  - connection status, active scene, the viewport picture and its time;
  - *Refresh* the picture and the properties, *Live image* (every 5, 10 or 30 s while the panel is open; off by default);
  - *Proof render*: a real render of the project's proof camera into `proof/` in the vault.
- **Properties**, below the picture: the scene's bool, int, float and enum properties, both the registered ones (what an N-panel's switches use) and the scene's own custom properties.
  - With a project file, its `props` come first with their labels and choices; the rest are listed under *Other*.
  - A change is written to Blender at once.
- **Blender in every chat with Pia**: the tools below are an ability of hers (`ctx.abilities`, ADR-0228), beside the web and the notes. The panel's speech bubble opens the chat of the open scene.
- **Files panel**: *Run in Blender* (`.py`), *Import into Blender* (`.gltf`, `.glb`, `.fbx`, `.obj`), *Open in Blender* (`.blend`).

### The tools

They come into a chat once the model has read the guide `blender`. Programs connected to Drey's MCP server can call them as those of every ability. The panels call the same operations.

| Tool | What it does | Asked first |
|---|---|---|
| `blender_scene_info` | scenes, the active one, cameras, selection | – |
| `blender_look(max_size)` | a viewport picture (the add-on's offscreen render) | – |
| `blender_render_proof(camera?, scene?, res?)` | a real render into the project's proof folder | – |
| `blender_render_user_view(width?)` | a real render from where you look in the viewport (a temporary camera from the view) | – |
| `blender_props_get` / `blender_set_prop(name, value)` | the scene's switches | – |
| `blender_run_script(path)` | a project script as `__main__` | once per script (its vault, path and content) and connection |
| `blender_import(path, collection?)` | glTF, GLB, FBX or OBJ from the vault | – |
| `blender_execute(code)` | any Python, the code shown | **every time**: *Allow once*, *Always allow* (this Blender, until it or Drey restarts), *Deny* |

The plugin's own requests (properties, renders, imports, scripts) are fixed Python programs (`shared/python.ts`). Their arguments travel as JSON and never become code, so they need no approval. Only the model's own code (`blender_execute`) and project scripts are asked. Once the chat has read text from others, a changed property is asked as well, and *Always allow* is not offered; the same holds for code after something private. A message from a page outside Drey gets a card instead.

The project file and every script or model that goes to Blender follow the workspace's *Private* and *Deny* lists, for the connection set under *Settings → Assistant*. A closed file is refused, from the Files panel too; a Private one binds the chat to connections that may read private folders. Because it stays in the scene, every chat that works there is bound as well until you restart that Blender. The same holds while the open `.blend` lies in a Private folder. A file with a second name on disk (a hard link) is refused.

### Pictures in the chat

A tool that makes a picture hands it back with its answer. The model sees it in the next step, you see it under the step. A model that reads no pictures is told that it saw none. A render lies in the vault; a viewport picture lies in no file and is gone after a restart.

## The project file `.drey/blender.md`

It lives in the workspace's main folder (the format is in `specs/frontmatter-schema.md`). It is Markdown with a flat YAML head:

```markdown
---
blend: living-room.blend
scene: "E – New layout"
scripts: "build_*.py"
persist: scripts          # scripts: changes go into the scripts; live: the model may change the scene
props:
  daylight_on: { type: bool, label: Daylight }
  sofa_model: { type: enum, label: Sofa, values: [corner, straight] }
proof: { camera: Cam_Living, res: 1920x1080, out: proof/ }
blender: C:\Program Files\Blender Foundation\Blender 5.3\blender.exe   # optional
port: 9876                # optional, with host:
---
Project notes for the model.
```

Without the file everything works with defaults. *Settings → Blender → Create from the open scene* writes one from Blender's file, its scene and its properties; it never overwrites an existing file. The head is read by a small parser in the plugin (`shared/project-head.ts`), so a plugin installed from a `.zip` needs no package of the app.

## Layout

```
main/       connector.ts (the TCP client), blender-service.ts, tool-runner.ts, blender-ability.ts, bridge.ts, render-landing.ts, window-questions.ts, project-context.ts, this-computer.ts, image-store.ts, blender-program.ts
renderer/   the panel, the approval dialog, the Files items, Settings → Blender
shared/     protocol, the Python programs, tools, approvals, the project file, settings, props view, the guide, the scene as a thing, the IPC contract
strings.en.json  the plugin's catalog keys (copy for zip installs, held equal to the catalog by tests/i18n.spec.ts)
```

## Tests

```
npm run test:plugin -- blender-bridge
```

The specs cover:
- the wire against a fake add-on on a real local socket: handshake, chunked replies, a Python error, a refused port, a timeout;
- the protocol check, the project file (every field, and written then read back);
- the Python programs, whose arguments stay data, and the filtering of the add-on's settings;
- value coercion, the approval policy per connection, script and content, and the properties order;
- the check for the running Blender, in a real Python (Python 3 on the PATH);
- the questions to the window and what becomes of them when it goes;
- the ability: a private scene, what an answer names, a Blender that is not there.

The whole way through the running app, with a stand-in for Blender, is `e2e/blender-in-chat.spec.ts`.

## Package

The main side uses modules of the repo's `shared/` at runtime, such as `shared/vault-tools`. Inside the app those resolve next to `dist-electron/`, but in a `.zip` install they would not. So the package's `main/index.js` is one bundle (everything but `electron` inside):

```
node scripts/build-plugins.mjs
node plugins/blender-bridge/tools/pack.mjs <out-folder>
Compress-Archive -Path <out-folder>\* -DestinationPath blender-bridge.zip
```

Install it with *Settings → All plugins → Install from file…*, restart, then switch it on in the same list.
