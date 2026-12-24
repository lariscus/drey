# Contributing to Drey

Bug reports and ideas are welcome as issues. For a larger change, open an issue
first, so that the approach can be agreed before you spend time on it.

Report security problems privately, see [SECURITY.md](SECURITY.md).

## Set up

Drey is developed on Windows with a portable Node.js 24 in `.tools/node/`, which
is not part of the repository. [README.md](README.md#build-and-run-from-source)
says how to set up a checkout.

In a new PowerShell session, from the repository root:

```powershell
. .\env.ps1
```

In Git Bash: `export PATH="$PWD/.tools/node:$PATH"`.

`npm run dev` rebuilds and restarts the app by itself. After changing `electron/`,
`shared/` or `plugins/` while running the app any other way, rebuild and restart
it.

## Tests

Run the specs of the files you changed, the type checks, and ESLint on the
changed files:

```powershell
npm run test:plugin -- <plugin id or path>   # electron/, shared/, plugins/
npm run test:app -- "src/path/to/file.spec.ts"  # the Angular suites
npm run typecheck
node node_modules/eslint/bin/eslint.js <changed files>
```

- A spec sits beside the file it tests. One that needs a DOM starts with
  `// @vitest-environment jsdom`.
- Test runs queue machine-wide, so a run that waits is not hanging. Calling
  `vitest` or `ng test` directly bypasses the queue.
- `npm run test:all` is the full run: lint, type checks, the import cycle check
  and all suites.
- The end-to-end tests (`npm run e2e`) are slow and are meant for releases.

## Commits

Commit subjects follow [Conventional Commits](https://www.conventionalcommits.org/):
`type(scope): description`, with the types `feat`, `fix`, `refactor`, `perf`,
`test`, `docs`, `build`, `ci`, `chore` and `revert`. A breaking change carries
`!` or a `BREAKING CHANGE:` footer. The message says what changed and why.

Code, comments, identifiers, file names, commit messages and everything the UI
displays are in English.

## Where the rules live

| Topic | Where |
|---|---|
| Project rules and architecture invariants | [AGENTS.md](AGENTS.md), written for coding agents and binding for people too |
| Rules per area | [docs/agents/](docs/agents/) |
| Architecture | [docs/architecture/README.md](docs/architecture/README.md) |
| Decisions, and ideas already rejected | [docs/09_architecture_decisions/](docs/09_architecture_decisions/), [specs/decisions.md](specs/decisions.md) |
| File formats | [specs/frontmatter-schema.md](specs/frontmatter-schema.md) |
| Writing a plugin | [plugins/AUTHORING.md](plugins/AUTHORING.md), [plugins/TUTORIAL.md](plugins/TUTORIAL.md) |

A change to a file format updates its specification in the same change, and a
change to behaviour a user sees updates the [manual](docs/manual/manual.md).

## Licence

Drey is licensed under [GPL-3.0-only](LICENSE). If you add third-party code or
data to the repository, keep its licence notice and add it to the list the app
shows (`scripts/vendored-licenses.mjs`). A package without a licence text gets it
from its project, in `scripts/licences/`.
