/**
 * The reviewed part of the entry list. The list itself is not written by hand: `taken.mjs` gives what consumers import,
 * and `entry-plan.mjs` makes an entry of each, the barrel where one serves. A barrel or a file directly in `shared/`
 * needs no line here. A file behind a barrel or inside a folder without one does: its line says somebody looked at it.
 *
 * A line no consumer uses any more costs nothing: it opens nothing, the build names it, and it can be deleted.
 */

/** Files inside a folder that a consumer may import by themselves. `why` where the reason is not that no barrel exists. */
export const REVIEWED = {
  'packages/drey-service/src/boot-claim.ts': 'who starts in a service home right now',
  'packages/drey-service/src/build-stamp.ts': 'the stamp of a build, asked by Drey and by the live builds',
  'packages/drey-service/src/config-unreadable-error.ts': 'the error class callers tell apart',
  'packages/drey-service/src/control/component-routes.ts': "the types a part's own controls answer",
  'packages/drey-service/src/control/route-context.fake.ts': 'for specs of a route group',
  'packages/drey-service/src/control/route-context.ts': "the runner's routes are route groups too",
  'packages/drey-service/src/drey-presence.ts': 'says to the service that a Drey is here',
  'packages/drey-service/src/file-config.ts': 'the engine opens the store itself when it runs alone',
  'packages/drey-service/src/home-owner.ts': 'which part has the home, for specs of the keys Crew is known by',
  'packages/drey-service/src/home-part-settings.ts': 'the settings of the part that owns the home, for specs of what Crew hands over',
  'packages/drey-service/src/launch.ts': 'start, log-in start and window of the service',
  'packages/drey-service/src/part-contexts.ts': "Drey's read point for an engine that runs without the service",
  'packages/drey-service/src/part-settings.ts': 'the type of the whole settings, for specs of a part',
  'packages/drey-service/src/process-mark.ts': 'a process told without a clock, asked by the runner too',
  'packages/drey-service/src/process-mark-type.ts': 'its type alone, without Node, for the phone bundle',
  'packages/drey-service/src/process-probe.ts': 'the birth of a process, asked by the runner too',
  'packages/drey-service/src/service-args.ts': 'the command line, for the spec of an older start with Windows',
  'packages/drey-service/src/service-host.ts': 'the shell as an object, for specs of a part',
  'packages/drey-service/src/service-lock.ts': 'the lock file',
  'packages/drey-service/src/service-main.ts': "Crew's own service entry runs the shell",
  'packages/drey-service/src/service-part.fake.ts': 'for specs of a part beside another',
  'packages/drey-service/src/service-settings-reader.ts': 'the settings the service reads as they are',
  'packages/drey-service/src/service-token.ts': 'the token of the home',
  'packages/drey-service/src/shell-keys.ts': 'which settings are the service\'s own, for the spec of the owners',
  'packages/drey-service/src/sleep.ts': 'when the service may leave',
  'packages/workspace/src/atomic-note-write.ts': 'not in the barrel: the one write that replaces a file whole',
  'packages/workspace/src/memory/memory-match.ts': 'the search over both compartments, and which older item a sentence puts right',
  'packages/workspace/src/memory/own-words/own-words.ts': 'whether the owner said it himself',
  'packages/workspace/src/memory/stores/agent-entries.ts': 'what agents change of a project, and what needs a click',
  'packages/workspace/src/memory/stores/owner-line.ts': 'the form of a line about the owner, for a chat that names one',
  'packages/workspace/src/memory/stores/owner-text.ts': 'the lines of a memory file, for joining the memories of two folders',
  'packages/workspace/src/memory/stores/removed-lines.ts': 'the same for the lines that left',
  'packages/workspace/src/memory/stores/folder-files.ts': 'not in the barrel: the files of a compartment, with Node',
  'packages/workspace/src/memory/stores/memory-store.ts': 'what a compartment offers',
  'packages/workspace/src/memory/stores/owner-memory.ts': 'not in the barrel: the lines about the owner, with Node',
  'packages/workspace/src/memory/stores/project-memory.ts': 'the entries of a project, for the runs outside Drey',
  'packages/workspace/src/memory/stores/owner-ticks.ts': 'not in the barrel: what he ticked for who judges, written by both processes',
  'packages/workspace/src/memory/stores/memory-commits.ts': 'not in the barrel: the commits of the memory, in turns of both processes',
  'packages/workspace/src/deny/built-in-deny.ts': 'the engine builds deny rules of its harnesses from the shipped names',
  'packages/workspace/src/deny/linked-file.ts': 'not in the barrel: how a link is refused, with its error class',
  'packages/workspace/src/deny/real-place.ts': 'not in the barrel: where a file really lies, asked by the engine and the service',
  'packages/workspace/src/deny/single-link-read.ts': 'not in the barrel: the one read that refuses a file with a second name',
  'packages/workspace/src/git-ignore/git-ignored-paths.ts': 'not in the barrel: what git ignores in a folder',
  'packages/workspace/src/note-history/guarded-note-writer.ts': 'not in the barrel: both processes write notes through it',
  'packages/workspace/src/note-history/lock-file.ts': "not in the barrel: the runner's starts take turns with the same lock on a file",
  'packages/workspace/src/note-history/lock-identity.ts': 'not in the barrel: who holds the lock of a note',
  'packages/workspace/src/note-history/note-history-store.ts': 'not in the barrel: both processes write the history',
  'packages/workspace/src/note-history/note-lock-unavailable.ts': 'not in the barrel: the error class callers tell apart',
  'packages/workspace/src/note-history/note-locks.ts': 'not in the barrel: both processes take these locks',
  'packages/workspace/src/note-history/other-encoding.ts': 'not in the barrel: refuses a file that is not UTF-8',
  'packages/workspace/src/note-history/utf8-text.ts': 'not in the barrel: the error class and the decoding of the same rule',
  'packages/workspace/src/prompts/index.ts': 'a barrel of its own that reads files; the format beside it does not',
  'packages/workspace/src/registered-lists.ts': 'not in the barrel: it reads files; for specs of Crew that play through a changed workspace file',
  'packages/workspace/src/registered.ts': 'wider than the barrel: the engine reads the workspaces by name',
  'packages/workspace/src/undo-made.ts': 'not in the barrel: takes back what a failed creation left',
  'shared/cards/fold-toggle.ts': 'draws DOM; the barrel stays free of it for the main side',
  'shared/config/connection-key.ts': '',
  'shared/config/key-address.ts': '',
  'shared/config/local-endpoint.ts': '',
  'shared/config/normalize.ts': 'whether a web search has what it needs; one rule for both sides',
  'shared/config/provider-keys.ts': '',
  'shared/config/schema.ts': '',
  'shared/link-rewrite/rewriter.ts': '',
  'shared/markdown/fences.ts': '',
  'shared/markdown/note-kind.ts': '',
  'shared/markdown/note-sections.ts': '',
  'shared/markdown/reply-inline.ts': '',
  'shared/markdown/section-diff.ts': '',
  'shared/node/git-env.ts': '',
  'shared/node/process-tree.ts': '',
  'shared/node/program-search.ts': "where Windows looks for a program; Crew's agents need the user's environment",
  'shared/plugin-api/service-part.ts': 'the contract of a part, free of the rest of the SDK',
  'shared/architecture-change/built/index.ts': 'the comparison with what was built; the types of the SDK must not lead to the reader of code through the barrel',
  'shared/architecture-levels/rules-file/index.ts': 'the YAML of the rules; window code must not get `yaml` through the barrel',
  'shared/service-window/contract.ts': 'the words Drey and its service window agree on',
  'shared/session-lifecycle.ts': 'the states of a session; the service window of Drey reads them too',
  'shared/usage-ring.ts': 'the ring of a budget; the status bar of Drey draws it too',
  'libs/cards/src/change-report.ts': '',
  'libs/cards/src/modal-focus.ts': '',
  'libs/cards/src/plan-card.ts': '',
  'libs/cards/src/question-card.ts': '',
  'libs/markdown-surface/src/create-view.ts': '',
  'libs/markdown-surface/src/toolbar-commands.ts': '',
  'packages/code-facts/src/run-code-facts.ts': 'the program itself, for a plugin that ships it on its own',
  'packages/code-facts/src/tiny-tree.fake.ts': 'the facts of a tiny project, for specs over a comparison',
  'packages/companion/src/evals/index.ts': 'the check of a companion before a release; Crew runs it against its own',
  'packages/companion/src/evals/propose-spike/index.ts': 'cases of one live spec',
};

/** Open at run time whoever uses them today: the manifest check and the SDK's version are what the package is for. */
export const ALWAYS = ['shared/plugin-api/index.ts', 'shared/plugin-api/renderer.ts'];

/** Entries that are expected to go, and why. A mark changes nothing in the build; it is printed and written to the list. */
export const LEAVING = {
  'shared/service-settings.ts': "the owner's preferences for the service; Crew reads the load group",
};

/**
 * Entries for the module augmentation of a consumer: TypeScript merges it only into the module that declares the
 * interface, not into a barrel that passes it on.
 */
export const AUGMENTED = ['shared/i18n/plugin-message-keys.ts'];

/** What each `testing` entry offers. Fakes and the host's own small parts that a plugin's spec stands on. */
export const TESTING = {
  '@drey/kernel': ['test-support/short-fetch-limits.ts', 'test-support/plugin-host/main-context.ts'],
  '@drey/companion': ['packages/companion/src/ports/companion-files.fake.ts', 'packages/companion/src/evals/scripted-endpoint.fake.ts'],
  // The real builder behind `SettingsUi` and the real board behind `api.ui.createBoard`: one self-contained part each.
  '@drey/ui': ['src/app/settings/settings-builder.ts', 'libs/board-surface/src/index.ts', 'test-support/plugin-host/plugin-api.ts'],
};

/** Other files a consumer needs by name. `tokens.css` is cut out of `src/styles.css` (`design-tokens.mjs`). */
export const ASSETS = {
  '@drey/ui': { 'cards/change-report.css': 'libs/cards/src/change-report.css', 'cards/change-report-page.css': 'libs/cards/src/change-report-page.css', 'cards/plan-card.css': 'libs/cards/src/plan-card.css', 'cards/question-card.css': 'libs/cards/src/question-card.css' },
  '@drey/companion': { 'evals/judge-prompt.md': 'packages/companion/src/evals/judge-prompt.md' },
};
