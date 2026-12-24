# 0158. The main process points at an element of a web page, and a plugin takes the note

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-24 |
| **Decided by** | open |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The owner builds an app and has it open in a browser tab of Drey. He wants to
click an element there and write what should change. Whoever does the work needs
the picture, the element and, where it can be known, the place in the code.

The page is a program of a stranger, also when it is his own: it loads scripts and
data of others. Until now nothing of a page leaves its tab
([ADR-0042](0042-in-editor-web-browser-tab.md)). A model that reads it can take its
text for an order
([ADR-0152](0152-a-change-is-asked-after-text-from-others.md)).

Drey does not do the work itself. The Assistant can talk about it, and a plugin
that is installed on its own, such as Crew, can make a change or a ticket of it.

## Decision drivers

**Must**

- The page stays in its sandbox: no Node, no preload script, no bridge, no change
  of its session.
- Nothing is read before the owner switches pointing on, and then only the element
  he picks.
- What stands in a form field is never taken, in words or in the picture.

**Weighed**

- The page's scripts can neither forge the pick nor hear the click.
- Little new code runs with rights over a page.
- The element is described well enough to find it again.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **An isolated world**, asked by the main process, which takes the mouse first | B | **The debugger protocol** of the browser engine | C | **A script in the page's own world** |
|---|:-:|---|:-:|---|:-:|---|
| The page cannot forge or hear | **★ 5** | It sees the outline, nothing else | **★ 5** | The engine draws the outline itself | 1 | It can replace every function the script uses |
| Little code with rights | **★ 4** | Four calls for one page | 1 | The protocol may do everything, and the engine's own tools cannot be open beside it | 3 | Little code, but none of it can be trusted |
| Finds the element again | **★ 5** | Selector, role, name and place | 4 | The same after more calls | **★ 5** | The same |
| **Total** | **★ 14** | | 10 | | 9 | |

**Ruled out:** a preload script in the web view. It would be there in every page,
also when nobody points, and it is the bridge the first condition excludes.

## Decision

**Pointing**

- The main process takes mouse and keys before the page gets them, and asks a
  small script in an isolated world of the page which element is there. The
  page's scripts share the elements with that world, not its variables and
  functions.
- The first pick ends it. So do Escape, another tab, a page that goes elsewhere or
  loads again, a crash and closing the tab. When it ends without his doing, or with
  a pick, the page gets no click and no key for a moment more: they were meant for Drey.

**What is taken**

- The address, without the values of its parameters and without what stands behind
  `#`, unless that is a plain place inside an app. The title, which Drey knows itself; a selector, tag, role, accessible
  name, visible text, size and place, a fixed list of styles.
- Hints at the source that a development build leaves on the page. The objects of
  a framework can be seen only in the page's own world, so one script asks there.
  It has no more rights than the page, and its answer is only ever a hint.
- A picture of the element with a little around it. The main process paints over
  every form field and every frame inside the page before anybody gets the picture.
  A part of the page with the role of a text field counts as one. A field that does not
  show what is typed into it, as in a code editor, hides the part of the page around it. If it is not clear where they are, there is no picture: on a
  page that keeps moving, or one that can be typed into as a whole.
- A component that hides its inside (a closed shadow root) is painted over as a whole.
  No script can find it, so for this one question the main process asks the debugger
  protocol, while the picture is taken, and keeps only the places.

**How it is read**

- Every answer is data of a stranger: known fields only, each of its type and cut
  to a length, without control characters and invisible marks. It is shown as plain
  text.
- A note keeps the owner's words and what the page says apart. The page's part is
  named `foreign`, with the name of its source, which counts as text from others.

**Who gets it**

- The plugin SDK has a door, `elementNotes`. A plugin registers as a receiver with
  a name. The browser shows the button only while there is one, and names only who
  is there.
- The Assistant is a receiver: each note opens a chat of its own.

## Consequences

- A page can notice the outline, because it stands in the page. It learns that the
  owner points, not what he writes.
- A page that lies can describe an element that is not there, or name a wrong file.
  Whoever opens such a file has to check that it belongs to the project.
- A finger on a touch screen reaches the page while he points, and presses what it
  touches. Electron lets the main process take the mouse and the keys, not a touch.
- A page can draw what somebody types as plain text, without a field or a role that
  says so. That text is taken like any other text of the page.
- A field out of sight in a form, there to catch programs that fill in everything,
  takes the text of that form out of the note.
- A code that stands in the path of the address is handed on. Nothing tells it from
  the name of a page.
- A page with a field that never stands still gives a note without a picture.
- The state of a checkbox or a radio button can be seen in the picture.
- Elements in a closed shadow root and in a frame cannot be picked one by one, only
  the element that holds them.
- The Assistant keeps picture and description as files beside its chats. The chat
  knows that they come from a page; a file attached by hand to another chat after a
  restart does not say so, except in its own text.
