# The list of the publisher's plugins

The plugins that Drey offers under *From Lariscus* come from one Git repository, `lariscus/plugins`. It holds a list,
`plugins.json`, and the packages the list names. For whoever puts a new version there, and for whoever reads the list
with code. The code is `electron/offered-plugins/offered-list.ts`. Why it is built this way:
[ADR-0233](../docs/09_architecture_decisions/0233-drey-offers-the-publishers-own-plugins-from-a-private-repository.md).

## The repository

| Place | What it is |
|---|---|
| `plugins.json` | the list |
| `packages/<id>-<version>.zip` | the package of a plugin, as `npm run package` of its project writes it |

Drey reads the newest commit of the default branch. The list and the packages it names belong in one commit: then a list
never names a package that is not there yet. Nothing else in the repository is read.

## The list

```json
{
  "format": 1,
  "plugins": [
    {
      "id": "pictures",
      "name": "Pictures",
      "description": "View pictures and find duplicates",
      "version": "0.2.0",
      "requires": { "sdk": "1.280" },
      "file": "packages/pictures-0.2.0.zip",
      "size": 2104332,
      "sha256": "5f0c6a0e0f6f5d7c0f6f8a3c1c5d8f1b9f0a2d4e6b8c0d1e2f3a4b5c6d7e8f90"
    }
  ]
}
```

| Field | What it says | Rule |
|---|---|---|
| `format` | the form of this file | `1`. Drey takes no list of another form |
| `id`, `name` | as in the package's `plugin.json` | the id is what Drey installs; a package with another id is refused |
| `description` | the line under the name | one short line, shown as text |
| `version` | the version of the package | the one in its `plugin.json`, as SemVer: Drey offers *Update* when it is newer than the installed one |
| `requires` | the oldest SDK, and with `drey` the oldest Drey, it runs with | as in `plugin.json`. A Drey that is older shows the plugin and does not install it |
| `file` | the package | one file straight in `packages/`, ending in `.zip` |
| `size` | its bytes | at most 256 MB |
| `sha256` | its checksum | 64 small hexadecimal digits |

The order of the list is the order of the rows. An entry that breaks a rule is left out, and so is a second one with the
same id; the others stay. Unknown fields are ignored.

## A new version

From Drey's checkout, with the list's repository cloned beside it:

```
node scripts/plugin-list.mjs ../plugins ../pictures/dist/pictures-0.2.0.zip "View pictures and find duplicates"
```

The script puts the package in `packages/`, computes size and checksum, writes the entry and deletes the package the
entry named before. A package that lies there already is named the same way:
`node scripts/plugin-list.mjs ../plugins ../plugins/packages/pictures-0.2.0.zip`. The line is needed only for a new
plugin whose `plugin.json` has no fitting description. Then commit and push both together.
