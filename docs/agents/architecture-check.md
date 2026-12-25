# The command `architecture-check`

It compares a branch with its base and says whether the code still is as the architecture says and as a change was confirmed. A pull request check on any host can refuse a branch by its exit code. The code is `packages/architecture-check/`; what is compared and how is in [the format](../../specs/architecture-change.md#comparing-it-with-what-was-built).

It needs Node 24 and git. It needs no running Drey, no network and no model. It reads commits out of git and never the working tree, starts only git and itself, and runs nothing of the repository it reads, also no `git.exe` that lies in it. The one thing it writes is a folder for temporary files, which it deletes.

## Building and calling it

`npm run build:architecture-check` writes `dist-tools/architecture-check/`: the program as one file of 0.7 MB, and beside it the TypeScript it reads with (13 MB). The folder can be copied anywhere. No build of the app carries it.

```
node architecture-check.js --base origin/main --head HEAD --plan docs/changes/save-retry.change.md
```

| Argument | Means |
|---|---|
| `--base` | The branch the change goes to, or a commit of it. The change is measured from where the branch left it. A name that fits several things, such as a tag and a branch, is refused |
| `--head` | The last commit of the change; without it `HEAD` |
| `--repo` | The folder of the repository; without it the current one |
| `--plan` | The file with the confirmed change |
| `--rules` | The rules file, as a path in the repository; without it `docs/architecture/change-rules.yaml`, if there is one |
| `--json` | The answer for a program instead of a person |

| Exit code | Verdict in `--json` | Means |
|---|---|---|
| 0 | `agrees` | As confirmed, or nothing asks for a confirmation |
| 1 | `differs` | Something that needs a confirmation has none, or something confirmed is not in the code |
| 2 | `not_proven` | It could not be checked, in full or at all |
| 3 | `could_not_run` | The call is wrong, git is missing, or the confirmed change does not keep its form |

The first line of the text is the verdict. In the JSON, `items` are those of `compareBuilt`; `line` is the line in the code and `planLine` the one of the confirmed change. With `could_not_run`, and with `not_proven` before anything was compared, there is only a `reason`.

## What it goes by

- **The confirmed change is the file named by `--plan`,** read from the disk. Without it nothing is confirmed, and every change on level `stop` gives 1. The command cannot know who confirmed the file: whoever sets up the check makes sure of that, for example with a required approval for its folder.
- **The rules are read from the base, never from the branch.** So a branch cannot loosen its own check. What it does to the rules file counts after the merge, and is a change of level `stop`: also when it deletes the file or puts a link in its place. The confirmed change needs a line that names the file in backticks, such as ``- decision: new: `change-rules.yaml` lets new files pass``. A rules file the branch leaves unreadable is never proven, because it would fail to count for everybody after it. The borders of the parts come from the base in the same way; the answer calls a part as the branch names it.
- **The names of components come from the pages in `docs/architecture/`, before the change, after it and in the base today.** Taking a name off a page does not make its component a helper. Without pages no single class counts as a component, and a note says so.
- **A changed product file that nobody read gives 2,** also one that was read only in part. So does a new import that leads to nothing that was read: to a test, a script, an installed or built file, or one whose name is known only at run time. Unread code beside the product is named and decides nothing: folders at the top such as `scripts/`, `tools/` or `.github/`, the settings of a tool, and `.d.ts` files. As soon as product code imports something from such a folder, also through an alias or a package of the repository, its files count as product code. While a new or old import leads nobody knows where, all of these files do.
- **An import nobody could follow that the same file had before, with the same text, is noted** and decides nothing. The note also comes when a changed file uses the file with such an import.
- **Without TypeScript and JavaScript on both sides** the answer is 2.
- Other files, such as templates, styles and settings, are not looked at and not named.

## What it does not see

What stays to a person or a model who reads the change stands in the notes of every answer to a confirmed change: what a component does inside, values such as a number of days, channels and commands, and whether the pages say what the code does.

The check is for people who work together and want to notice when a change goes past the architecture. It is no protection against an attacker who may commit: code that hides on purpose what it loads can always escape a reading of the source. Known limits:

- **What a computed import loads.** A name held in a constant is read. Another value behind an import that was computed before is not, wherever it comes from.
- **What a worker or a second process runs** when its path is not written as a constant.
- **What stands behind a `.d.ts`.** The types are read in place of the JavaScript beside them. A change of that JavaScript, or of the `.d.ts`, is named where it is unread and decides nothing.
- **What tests and their helpers do.** They count only when product code imports them, and then with the folder they lie in. What a helper imports from another folder is not looked at.

## Cut-off clones, time and memory

In a clone whose history is cut off, nobody can tell where a branch began. The command then gives 2 and asks for `git fetch --unshallow`. A branch without a commit of its own gives 2 as well: then base and branch were probably swapped. Only when the base itself is the commit the branch began at, a cut-off clone is enough.

Reading takes about 10 seconds and 1.3 GB for each of the two commits of this repository, one after the other. Up to 3 GB each are allowed.
