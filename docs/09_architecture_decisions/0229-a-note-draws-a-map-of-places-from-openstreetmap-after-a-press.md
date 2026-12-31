# 0229. A note draws a map of places, from OpenStreetMap, after a press

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-31 |
| **Decided by** | Owner: a block of places that is drawn as a map, loaded by a press, with a way to always show maps, and never always in a private folder. How it is built, and that a chat counts like a private folder, was worked out on that |
| **Supersedes** | none. It adds an outside service to those the window reaches ([ADR-0001](0001-electron-process-split-contextbridge.md)) |
| **Superseded by** | none |

## Context

The owner plans days in a town with Pia and wants to see which places lie close together. A list of names does not show it.

A map is made of pictures of a server. Each request names a square of the world, so the server learns which area somebody looks at, and from it roughly which places stand in the note. Drey opens no such connection unasked (INV-SYS-06). A chat can hold what a private note says, and an answer of a model loads nothing.

## Decision drivers

**Must**

- Nothing is requested before the owner asked for it, and in a private folder he asks each time.
- The block stays readable text in every other program.
- The rules of the service are kept: the program says which one it is, its credit is seen, nothing is loaded ahead.

**Weighed**, most important first

- He sees at once what lies close together, on a map with streets.
- Little to build and to keep.
- As little as possible goes to others.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **Pictures of OpenStreetMap**, own arithmetic | B | **A map library** over the same pictures | C | **Points without a map**, drawn to scale |
|---|:-:|---|:-:|---|:-:|---|
| Sees what lies close | **★ 5** | Streets, water and stations | **★ 5** | The same | 2 | Distances, but no town |
| Little to build | 4 | The projection is a page of code | 3 | A package to follow, and a look to replace | **★ 5** | No service, no press |
| Little goes to others | 3 | The area, after a press | 3 | The same | **★ 5** | Nothing |
| **Total** | **★ 12** | | 11 | | **★ 12** | |

C draws level, but fails at the one thing the map is for, which weighs most.

## Decision

Option A.

1. **A code block `map` holds one place per line**: name, latitude and longitude, and a group if wanted. A line that is no place is named below the list, and the rest is drawn.
2. **Before the press stands a numbered list of the places**, with *Show map*. The press holds for the maps of that note, in an answer for that one map, until Drey is closed.
3. **_Always show maps_ is a setting, off at first.** It never holds for a note that not every model may read, for a chat note, for an answer, and for a tab without a file. The read point of [ADR-0141](0141-one-read-point.md) says which note that is; while it has not answered, the map waits.
4. **Only the pictures of the part that is seen are requested**, by the window as images, with the ordinary cache. No picture is loaded ahead.
5. **For this one host Drey sends a User-Agent of its own**: its name, its version and the address of its repository.
6. **A click on a place opens it in Google Maps** in the browser of the system. Drey computes no routes.
7. **An export as PDF prints the map as it stands**, or the list where it is not shown.
8. **The block is drawn by the base, beside Mermaid.** A plugin cannot draw a code block today, and one user of such an entry does not justify it.

## Consequences

- OpenStreetMap learns the address of the owner's connection and the area he looks at. With the setting on it also learns when he opens a note with a map.
- The service is run by volunteers and may refuse or change its rules. The list and the links to Google Maps stay.
- A page that uses the text engine of Drey without the app, such as the phone page, shows the block as text.
