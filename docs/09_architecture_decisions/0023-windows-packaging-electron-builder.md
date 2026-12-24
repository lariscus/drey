# 0023. The Windows installer and the portable program are built with electron-builder

| **Status** | Accepted |
|---|---|
| **Date** | 2026-09-08 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Drey is a desktop application on Electron. electron-builder is a tool that
turns such an application into programs that people can install. It was
already a development dependency, but nothing used it: there was no
configuration, no packaging script and no icon.

The owner wanted two Windows programs: an installer (NSIS, a common Windows
installer format) and a portable program that runs without installing. Both
should carry a proper identity and the owner's chipmunk logo as their icon.

Three facts shaped the work:

- By default electron-builder writes its output to `dist/`, and the build of
  the window already uses that folder.
- Electron can pack the files of an application into one archive (asar). Some
  files cannot be used from inside it: the spelling dictionaries read their
  own data from disk, and the script that other programs use to reach Drey's
  server for models ([ADR-0021](0021-mcp-vault-server.md)) is run by a
  separate Node, which cannot look into the archive.
- `package.json` is kept small on purpose, and the packaging configuration is
  large.

## Decision drivers

**Weighed.** No order of importance was recorded.

- The owner gets an installer and a portable program.
- Packaging does not collide with the other build output.
- `package.json` stays small.
- Only what the program needs is shipped.
- Packing changes as little as possible about how the program behaves.

## Options considered

No other packaging tool was recorded. Three questions were recorded with two
answers each.

Where the configuration lives:

| Driver \ Option | A | **A file of its own:** `electron-builder.yml` | B | **In `package.json`:** a `build` key |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: keeps `package.json` small | – | Not chosen: the configuration is large |

Where the output goes:

| Driver \ Option | A | **A folder of its own:** `release/` | B | **The default:** `dist/` |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: no collision | – | Not chosen: the window's build owns it |

What goes into the program:

| Driver \ Option | A | **A list of what to ship:** named files only | B | **The default:** everything in the project |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: ships what the program needs | – | Not chosen: it packs sources, specifications and documents |

A list of libraries to leave out, for those that only the window's build
needs, was also rejected: such a list breaks easily.

## Decision

Drey is packaged with electron-builder, configured in a file of its own, with
`release/` as the output folder.

It gives the owner both programs, keeps `package.json` small and leaves the
other build output alone.

What follows for everybody who builds on it:

- The Windows targets are an installer and a portable program. The installer
  lets the user choose between an installation for one user and one for all
  users, lets the user choose the folder and shows the licence.
- The same configuration also builds Linux packages (AppImage and deb).
- The product name is `drey`, in lower case. An installed Drey therefore keeps
  its settings in the same folder as a development run.
- An explicit list names what is shipped. A new folder of shipped files has to
  be added to it.
- A file that something outside Electron must read as a real file is kept
  outside the archive. This holds for the dictionaries, for the script
  mentioned above, and for the native library of the terminal
  ([ADR-0122](0122-terminal-plugin-node-pty-pty-host-and-shell-trust-boundary.md)).
  Where Drey hands such a path to another program, it names the real file.
- The icons are made from one logo by a script and are committed.

## Consequences

- Packaging output has one folder, and it is not committed.
- Nothing is compiled when packing on Windows: the one native library comes
  ready built.
- Packing downloads tools and needs the network the first time.
- The programs are not signed, so Windows warns about an unknown publisher.
  Code signing is put off.
- The script that makes the icons needs `sharp`, a build-time dependency that
  brings a binary of about 10 MB and is not shipped. `jimp`, written in
  JavaScript only, would be a replacement.
