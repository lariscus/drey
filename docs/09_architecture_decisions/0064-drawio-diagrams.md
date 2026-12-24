# 0064. draw.io ships with Drey as a plugin, and a diagram file is a picture that carries the diagram

| **Status** | Accepted |
|---|---|
| **Date** | 2026-10-10 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The owner wants to view and edit diagrams of draw.io, a diagram program, in
Drey. A `.drawio` file opened as raw text, and a note offered no way to create a
diagram.

Four questions were open: where the editor comes from, what the file on disk
is, where the feature lives, and how a diagram is saved.

## Decision drivers

**Weighed.** No order of importance was recorded.

- Diagrams can be edited in Drey without a network and without a cloud call.
- Drey stays small and the editor current.
- A diagram shows in a note, in the PDF export and in other programs.
- Little has to be added to the core and to the interface for plugins.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments.

### Where the editor comes from

| Driver \ Option | A | **Shipped:** draw.io's own web application runs offline in a frame | B | **Online:** the hosted editor `embed.diagrams.net` | C | **View only:** editing happens in the draw.io desktop program |
|---|:-:|---|:-:|---|:-:|---|
| Edit offline | **★ 5** | Works without a network | 1 | No editing without a network, one more cloud call | 2 | Drey does not edit diagrams |
| Small and current | 2 | Makes the installer larger, updated by hand | **★ 5** | No size cost, always current | 4 | The smallest change |
| **Total** | **★ 7** | | 6 | | 6 | |

### What the file on disk is

| Driver \ Option | A | **Picture with diagram:** an SVG or PNG that carries the diagram description | B | **Plain `.drawio`:** only the description, as XML |
|---|:-:|---|:-:|---|
| Shows everywhere | **★ 5** | Every program shows the picture | 1 | Needs a viewer in the note and one in the PDF export |
| **Total** | **★ 5** | | 1 | |

### Where the feature lives

| Driver \ Option | A | **In the core:** like the PDF viewer | B | **Plugin:** with a new way to open files by their ending |
|---|:-:|---|:-:|---|
| Little to add | 2 | The core decides the kind of tab itself and carries the editor | **★ 4** | New interface members, but the editor leaves with the plugin |
| **Total** | 2 | | **★ 4** | |

### How a diagram is saved

| Driver \ Option | A | **Automatic:** the tab saves by itself | B | **By hand:** plugin tabs learn to have unsaved changes |
|---|:-:|---|:-:|---|
| Little to add | **★ 5** | Saves like a chat note | 1 | A tab mark, a question at exit, the save command |
| **Total** | **★ 5** | | 1 | |

## Decision

draw.io's web application ships with Drey inside a plugin and runs offline in a
frame, a new diagram is a picture that carries its own description, and the tab
saves by itself.

Editing without a network decided for the shipped editor, at the price of size.
The picture format won because a note embeds it like any picture, so no new
viewer is needed, neither in the editor nor in the PDF export. The plugin keeps
the large editor out of a build or a running Drey that does not want it. It uses
a way for plugins to open files by the ending of their name
([ADR-0044](0044-runtime-plugin-system.md)).

**The editor.**

- The editor is a pinned release of draw.io, checked against a checksum. It is
  not stored in git.
- A build never downloads it, so that building does not reach the network by
  surprise. A separate command and the packaging commands fetch it once per
  version into a cache of the machine. A build without it has to ask for that.
- The frame and the tab talk only through messages between the two pages.

**The file.**

- A new diagram is `.drawio.svg` by default or `.drawio.png` by a setting. SVG
  is sharp at every size, PNG serves programs that cannot show SVG. Existing
  files keep their format.
- A plain `.drawio` file can be edited too but cannot be embedded.
- A picture without a diagram description is never overwritten.
- With the plugin off, the pictures open as pictures and `.drawio` as text.

**Saving.**

- A change is written after a short quiet time, and when the tab closes. The
  window asks the plugin to finish writing before it quits.
- Only the editor can draw the picture. If it is gone before the newest picture
  is there, the old picture is written with the new description, so the drawing
  is not lost with the editor, and the picture catches up at the next change.
- A picture that changes in the vault is loaded anew in open notes, once Drey
  hears of the change.

## Consequences

- The installer grows by about 55 MB.
- draw.io is updated by hand: change the pin, fetch, check the messages between
  frame and tab and the list of parts that are left out.
- The editor is started in its offline mode. Nothing else in Drey stops its page
  from opening a connection.
- A diagram is not a note. It gets no local version and no question before a
  conflict. Only a change by a model keeps the version before it
  ([ADR-0124](0124-pia-s-changes-are-tracked-changes.md)). Otherwise unwritten
  changes in the tab overwrite a change from outside.
- A diagram tab does not follow a rename of its file.
- While the frame has the focus, the keys belong to draw.io and not to Drey.
- The Assistant has no tool for diagrams. A model can read and change the two
  text formats as text, a `.drawio.png` not at all.
- draw.io is under the Apache 2.0 licence, which fits Drey's GPL-3.0. The
  licence text ships with it. "draw.io" is a trademark, so the plugin is named
  Diagrams and uses neither the name nor the logo as its own.
