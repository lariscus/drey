# Drey

Drey is a desktop app for notes that are plain Markdown files in folders you own,
with links, tags, tasks and search on top. It is for people who want to keep their
knowledge on their own computer, readable by any other program, and for developers
who want their notes beside their code.

There is no account and no server. If you like, a language model can read the notes
with you, inside Drey or from another program over MCP; that is off until you set
it up.

![Two documents side by side, with the file tree on the left](docs/manual/img/panes-split.png)

## What it does

- **Notes.** One editor shows the finished text while you write, or the plain
  Markdown. Links between notes with backlinks, comments, templates, tables with
  formulas, daily notes, and a key that catches a thought from any program.
- **Your files stay yours.** A workspace is a folder, or several. Drey adds nothing
  to a note that you did not write, asks before it would overwrite a change made
  elsewhere, and keeps earlier versions on your computer.
- **Finding things.** Search with replace over all notes, tags as `#words` in the
  text, and one list of all tasks with due dates.
- **More than text.** Mermaid and draw.io diagrams work offline; PlantUML needs Java.
  Pictures, PDFs and 3D models open in Drey.
- **Git.** Stage, commit, compare, push and pull for the repositories in a workspace.
- **MCP server.** Programs such as Claude Desktop, Claude Code or Cursor can search,
  read and change your notes. You see each change before it is made, and folders can
  be closed to them.
- **Pia.** The assistant, a chat beside the note. She writes the changes you ask for, each
  with Undo and a comparison, and proposes what she finds by herself. She works with a model
  on your own computer (LM Studio, Ollama and others) or a hosted one.
- **Plugins.** Most of this is a plugin you can switch off, and you can
  [write your own](plugins/AUTHORING.md). A terminal and a connection to Blender are
  included and off at first.

Drey is at version 0.9 and made by one person. Expect rough edges, and keep a backup
of your notes as you would with any other program.

## Download

Get the newest version from the
[releases page](https://github.com/lariscus/drey/releases).

| System | File | Updates |
| --- | --- | --- |
| Windows, installer | `drey-<version>-setup.exe` | inside the app |
| Windows, portable | `drey-<version>-portable.exe` | download the new file |
| Linux, AppImage | `drey-<version>.AppImage` | inside the app |
| Linux, Debian and Ubuntu | `drey_<version>_<arch>.deb` | download the new package |

Windows is where Drey is used every day. The Linux packages are built and checked for
starting correctly, but have been tried much less. There is no version for macOS.

The Windows files are **not signed**. When you start the installer, Windows may show a
blue window, *Windows protected your PC*. If you got the file from the releases page
above, choose *More info*, then *Run anyway*. The installer needs no administrator
rights.

Drey looks for a newer version when it starts and asks before it downloads or installs
anything. You can switch the check off in the settings.

## Documentation

The [user manual](docs/manual/manual.md) starts with the first note. In the app it is
under **Help**, or press `F1`. What this version offers is in the
[release notes](docs/release-notes/v0.9.0.md).

For developers: [architecture](docs/architecture/README.md),
[decision records](docs/09_architecture_decisions/), the
[plugin guide](plugins/AUTHORING.md) and [tutorial](plugins/TUTORIAL.md),
[file formats](specs/), [contributing](CONTRIBUTING.md) and
[security](SECURITY.md).

## Privacy

Your notes are files on your computer. These things can leave it:

- **Update check.** At the start Drey asks GitHub for the newest version. It sends no
  notes, no settings and no id. With it, your Git asks GitHub for the list of the
  publisher's own plugins, with the account it is signed in with. One switch turns both off.
- **Pictures from the web.** A note that shows one requests it from that server.
- **Maps.** A map in a note comes from OpenStreetMap, which sees the area you look at.
  It loads after a click, or always if you set that.
- **Models.** What you ask Pia, and the notes she reads for it, go to the
  model you chose. A model on your own computer keeps them there. Folders can be
  marked *Private* or *Deny* to limit what a model may read.
- **Web search and external MCP servers**, once you switch them on.
- **What you do yourself**: pushing with Git, the web browser tab, the terminal.
- **Plugins** you install. They run with your rights and are not confined.

Drey's own MCP server is off at first and listens on your computer only. What is
guaranteed, and where it does not hold yet, is written down in the
[architecture document](docs/architecture/README.md) (INV-SYS-05, INV-SYS-06 and
chapter 11).

## Build from source

You need git and Node.js 24 or later.

**Windows**, in PowerShell, from the root of the repository. To keep Node.js inside
the checkout, unpack its Windows zip so that `.tools\node\node.exe` exists.

```powershell
. .\env.ps1            # puts .tools\node on the PATH of this session
npm ci                 # also downloads Electron
npm run fetch:drawio   # once: the draw.io editor
.\dev.ps1              # development server and app, with hot reload
```

With Node.js already on your PATH, skip `env.ps1` and use `npm run dev` instead of
`dev.ps1`. `.\dev.ps1 -Built` builds first and runs the built app. `npm run pack:dir`
makes an unpacked app in `release\`; `npm run pack` runs all tests first and then
makes the installer and the portable file.

**Linux** (x64 or arm64): use your own Node.js 24 and `./dev.sh`. `npm run pack:linux`
makes the AppImage and the `.deb`.

## License

Copyright (c) 2026 Henrik Puls.

Drey is licensed under **GPL-3.0-only**, see [LICENSE](LICENSE). The licenses of the
bundled third-party software are listed in the app under **Settings, About**; notices
for adapted texts are in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

The bundled draw.io diagram editor is under Apache-2.0. "draw.io" is a registered
trademark of draw.io AG. Drey is not affiliated with, endorsed by or sponsored by
draw.io.
