/**
 * Which blocks each Playwright spec file needs (req-997): the one table the scoped e2e gate
 * (`e2e-scope.mjs`, `e2e-gate.mjs`) selects from. A `.mjs` under `scripts/`, not a `.ts` beside the
 * fixtures, because the gate runs on plain Node without a TypeScript loader.
 *
 * Key: the spec file relative to `e2e/`, forward slashes (no `fixtures/`, no `shots/`). Value: every block
 * whose change can break the file, its own block first. A block is `base` (the app without plugins:
 * `src/app/`, `libs/`), `crew` (Drey Service, runner, Mission Control: `packages/`, `apps/`) or
 * `plugin:<id>` (`plugins/<id>/`). A spec that needs several lists each one; there is no "cross" bucket.
 * Whatever reaches every block (`electron/`, `shared/`, `src/styles.css`, the build) runs {@link CORE_SPECS}
 * and needs no entry here. Only the release runs the whole suite (`--whole`).
 *
 * `e2e-blocks.spec.mjs` fails on a spec file that is not listed, a listed file that is gone, and a block
 * id that names no plugin. A new spec gets its row in the same change.
 */

/** @type {Readonly<Record<string, readonly string[]>>} */
export const E2E_BLOCKS = {
  'answer-diagram.spec.ts': ['base'],
  'architecture.spec.ts': ['plugin:architecture'],
  'areas.spec.ts': ['base'],
  'assistant-linked-page.spec.ts': ['plugin:browser', 'plugin:assistant', 'base'],
  'assistant-calendar-reminder.spec.ts': ['plugin:assistant', 'plugin:tasks', 'base'],
  'assistant-long-chat.spec.ts': ['plugin:assistant', 'base'],
  'assistant-opens.spec.ts': ['plugin:assistant', 'base'],
  'assistant-own-tabs.spec.ts': ['plugin:browser', 'plugin:assistant', 'base'],
  'assistant-office.spec.ts': ['plugin:assistant', 'base'],
  'assistant-pdf.spec.ts': ['plugin:assistant', 'base'],
  'assistant-pictures.spec.ts': ['plugin:assistant', 'base'],
  'assistant-web-picture.spec.ts': ['plugin:assistant', 'base'],
  'assistant-reads-page.spec.ts': ['plugin:browser', 'plugin:assistant', 'base'],
  'assistant-rounds.spec.ts': ['plugin:assistant', 'base'],
  'assistant-selection-chip.spec.ts': ['plugin:assistant', 'base'],
  'assistant-steady.spec.ts': ['plugin:assistant', 'base'],
  'assistant-stop.spec.ts': ['plugin:assistant'],
  'assistant-tab-network.spec.ts': ['plugin:browser'],
  'assistant-tools.spec.ts': ['plugin:assistant', 'base', 'plugin:tags'],
  'assistant-trip-planning.spec.ts': ['plugin:assistant', 'base'],
  'assistant-uses-page.spec.ts': ['plugin:browser', 'plugin:assistant', 'base'],
  'assistant-uses-tab.spec.ts': ['plugin:browser', 'plugin:assistant', 'base'],
  'assistant.spec.ts': ['plugin:assistant'],
  'backlinks.spec.ts': ['plugin:backlinks'],
  'branding.spec.ts': ['base'],
  'browser.spec.ts': ['plugin:browser', 'base'],
  'browser-certificate.spec.ts': ['plugin:browser'],
  'browser-pointing.spec.ts': ['plugin:browser', 'plugin:assistant'],
  'callouts.spec.ts': ['base'],
  'caret-scroll-restore.spec.ts': ['base'],
  'chat-links-clock.spec.ts': ['plugin:assistant', 'base'],
  'company-proxy.spec.ts': ['plugin:browser', 'plugin:assistant', 'base'],
  'blender-in-chat.spec.ts': ['plugin:assistant', 'plugin:blender-bridge', 'base'],
  'chat-question-card.spec.ts': ['plugin:assistant', 'base'],
  'code-palette.spec.ts': ['base'],
  'column-pager.spec.ts': ['base', 'plugin:drawio'],
  'column-widths.spec.ts': ['base'],
  'changes-view.spec.ts': ['base'],
  'comments-lane.spec.ts': ['base'],
  'comments-revise.spec.ts': ['base', 'plugin:assistant'],
  'comments-suggestions.spec.ts': ['base', 'plugin:assistant'],
  'csp.spec.ts': ['base'],
  'daily-dir.spec.ts': ['base'],
  'daily-notes-folder.spec.ts': ['base', 'plugin:assistant'],
  'divider-hairline.spec.ts': ['base'],
  'document-comments.spec.ts': ['base', 'plugin:sample'],
  'dock-bottom-row.spec.ts': ['base', 'plugin:outline'],
  'dock-bottom-toggle.spec.ts': ['base'],
  'dock-fold.spec.ts': ['base'],
  'dock-free-resize.spec.ts': ['base'],
  'drawing.spec.ts': ['plugin:drawio', 'plugin:assistant', 'base'],
  'drawio.spec.ts': ['plugin:drawio'],
  'drop-guard.spec.ts': ['base'],
  'editor-chrome.spec.ts': ['base'],
  'editor-context-menu.spec.ts': ['base'],
  'editor-gutter.spec.ts': ['base'],
  'editor-headings.spec.ts': ['base'],
  'editor-line-height.spec.ts': ['base'],
  'editor-narrow-wraps.spec.ts': ['base'],
  'editor-reading.spec.ts': ['base'],
  'errands.spec.ts': ['plugin:assistant', 'base'],
  'external-open.spec.ts': ['base'],
  'fidelity-editor-toolbar.spec.ts': ['base', 'plugin:assistant'],
  'fidelity-files-roots.spec.ts': ['base'],
  'fidelity-settings-cards.spec.ts': ['base', 'plugin:assistant', 'plugin:git', 'plugin:tasks', 'plugin:drawio'],
  'files-outside.spec.ts': ['base'],
  'files-rename.spec.ts': ['base'],
  'first-start.spec.ts': ['base'],
  'focus-round.spec.ts': ['base', 'plugin:terminal'],
  'git.spec.ts': ['plugin:git'],
  'help.spec.ts': ['base'],
  'image-drag.spec.ts': ['base'],
  'image-embed-pane-switch.spec.ts': ['base'],
  'image-viewer.spec.ts': ['base'],
  'images.spec.ts': ['base'],
  'link-fallback.spec.ts': ['base'],
  'link-navigation.spec.ts': ['base'],
  'markdown-extended.spec.ts': ['base'],
  'menu-and-dock.spec.ts': ['base', 'plugin:backlinks'],
  'mermaid.spec.ts': ['base'],
  'missing-folder.spec.ts': ['base'],
  'new-plugin.spec.ts': ['base'],
  'offered-plugins.spec.ts': ['base', 'plugin:assistant'],
  'open-replaces.spec.ts': ['base'],
  'outcome-inks.spec.ts': ['plugin:assistant', 'base'],
  'pane-dock.spec.ts': ['base', 'plugin:assistant'],
  'pane-drop.spec.ts': ['base'],
  'panel-workspace-switcher.spec.ts': ['base'],
  'phone-day-entry.spec.ts': ['plugin:assistant', 'base'],
  'pia-access-card.spec.ts': ['base'],
  'pia-memory.spec.ts': ['plugin:assistant', 'base'],
  'pia-profiles.spec.ts': ['plugin:assistant', 'base'],
  'pia-starts-things.spec.ts': ['plugin:assistant', 'base'],
  'pia-switch.spec.ts': ['plugin:assistant', 'base'],
  'pipeline.spec.ts': ['plugin:git', 'plugin:assistant', 'base'],
  'place-map.spec.ts': ['base'],
  'plantuml.spec.ts': ['base'],
  'plugin-abilities.spec.ts': ['plugin:assistant', 'base'],
  'plugin-models.spec.ts': ['plugin:assistant', 'base'],
  'plugin-news.spec.ts': ['plugin:assistant', 'base'],
  'plugin-folders.spec.ts': ['plugin:assistant', 'base'],
  'plugin-disable.spec.ts': ['base', 'plugin:sample'],
  'plugin-drafts.spec.ts': ['base'],
  'plugin-views.spec.ts': ['base', 'plugin:sample'],
  'plugins.spec.ts': ['base', 'plugin:sample'],
  'proposals.spec.ts': ['base', 'plugin:assistant'],
  'quick-capture.spec.ts': ['base'],
  'req-746-propose-view.spec.ts': ['plugin:assistant', 'base'],
  'report-filing.spec.ts': ['plugin:assistant', 'base'],
  'review-profiles.spec.ts': ['plugin:assistant', 'base'],
  'search.spec.ts': ['plugin:tags'],
  'settings-appearance.spec.ts': ['base'],
  'settings-row-clear.spec.ts': ['base'],
  'settings-row-narrow.spec.ts': ['base'],
  'settings-vscode.spec.ts': ['base'],
  'shortcuts.spec.ts': ['base'],
  'skills-from-github.spec.ts': ['base'],
  'skills.spec.ts': ['plugin:assistant', 'base'],
  'slash-entry.spec.ts': ['plugin:templates', 'base'],
  'smoke.spec.ts': ['base'],
  'source-mode.spec.ts': ['base'],
  'spellcheck.spec.ts': ['base'],
  'splash.spec.ts': ['base'],
  'tab-drag.spec.ts': ['base'],
  'tab-overflow.spec.ts': ['base'],
  'tab-plus-open-mode.spec.ts': ['base'],
  'table-cell-edit.spec.ts': ['base'],
  'table-formulas.spec.ts': ['base'],
  'table-wide.spec.ts': ['base'],
  'task-meta.spec.ts': ['plugin:tasks', 'base', 'plugin:tags'],
  'tasks.spec.ts': ['plugin:tasks', 'plugin:tags'],
  'terminal-find.spec.ts': ['plugin:terminal'],
  'terminal-survives.spec.ts': ['plugin:terminal', 'base'],
  'terminal-type-command.spec.ts': ['plugin:terminal'],
  'terminal.spec.ts': ['plugin:terminal'],
  'topic-page.spec.ts': ['base', 'plugin:tasks'],
  'undo.spec.ts': ['base'],
  'voice-both.spec.ts': ['plugin:voice', 'plugin:assistant', 'base'],
  'voice-conversation.spec.ts': ['plugin:voice', 'plugin:assistant', 'base'],
  'voice-install.spec.ts': ['plugin:voice'],
  'voice-listening.spec.ts': ['plugin:voice', 'plugin:assistant', 'base'],
  'voice.spec.ts': ['plugin:voice', 'plugin:assistant', 'base'],
  'window-zoom.spec.ts': ['base'],
  'workspace-simple.spec.ts': ['base'],
  'workspace.spec.ts': ['base'],
  'zen.spec.ts': ['base'],
  'flow/flow-h-design.spec.ts': ['plugin:assistant', 'base'],
};

/**
 * What boots the real app over its main paths: added to a scoped run for a path that reaches every block, and
 * when a block's specs do not fit {@link SPEC_LIMIT}. Keys of the table above; prefer fast and steady files.
 */
export const CORE_SPECS = [
  'smoke.spec.ts',
  'workspace-simple.spec.ts',
  'files-rename.spec.ts',
  'editor-chrome.spec.ts',
  'undo.spec.ts',
  'link-navigation.spec.ts',
  'search.spec.ts',
  'settings-appearance.spec.ts',
  'pane-dock.spec.ts',
  'plugins.spec.ts',
  'assistant.spec.ts',
];

/** The most spec files block, importer and helper specs may bring a scoped run to; changed and named specs always run. */
export const SPEC_LIMIT = 40;

/** `base`, `crew`, `plugin:<id>`. */
export const BLOCK_ID = /^(base|crew|plugin:[a-z0-9-]+)$/;

/** The spec files (`e2e/...`) whose table row names at least one of `blocks`, sorted. */
export function specsOfBlocks(blocks, table = E2E_BLOCKS) {
  const wanted = new Set(blocks);
  return Object.entries(table)
    .filter(([, needs]) => needs.some((block) => wanted.has(block)))
    .map(([file]) => `e2e/${file}`)
    .sort();
}
