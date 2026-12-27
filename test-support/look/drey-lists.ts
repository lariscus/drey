/** Drey's lists for the look guards. What a line needs: `lists.ts`. */
import { VIEW_FRAME } from '../../shared/view-frame';
import { addLook } from './lists';

addLook({
  folders: {
    src: 45,
    'apps/picture-desk': 0,
    'apps/quick-capture': 1,
    'apps/service-window': 11,
    'libs/angular-text': 0,
    'libs/board-surface': 1,
    'libs/cards': 2,
    'libs/markdown-surface': 0,
    'plugins/architecture': 5,
    'plugins/assistant': 1,
    'plugins/authoring': 0,
    'plugins/backlinks': 1,
    'plugins/blender-bridge': 1,
    'plugins/browser': 1,
    'plugins/drawio': 1,
    'plugins/git': 1,
    'plugins/model-viewer': 1,
    'plugins/ocr': 0,
    'plugins/outline': 1,
    'plugins/sample': 0,
    'plugins/tags': 1,
    'plugins/tasks': 1,
    'plugins/templates': 1,
    'plugins/terminal': 1,
    'plugins/voice': 1,
  },
  sheets: {
    'src/styles.css': { sizes: ['14px;', '14px;', '12px;'], pastels: true },
    'apps/service-window/src/styles.css': { sizes: ['14px;', '14px;', '12px;'], pastels: false },
  },
  quietInk: { 'src/': '--text-4', 'plugins/': '--text-4', 'libs/': '--text-4', 'apps/service-window/': '--text-2' },
  readingSizes: ['src/styles.css'],
  smallest: { 'src/app/transcript': 12 },
  controls: ['src', 'plugins', 'apps/quick-capture', 'libs/cards', 'libs/board-surface'],
  openTokens: ['--cr-bg', '--cr-depth', '--pc-bg', '--qc-bg', '--readable-pad', '--tx-size', '--tx-accent'],
  hostTokens: [],
  framePanels: [...VIEW_FRAME.left, ...VIEW_FRAME.right],
  fewest: { keyReads: 900, templates: 70 },
  content: [
    /^src\/app\/transcript\//, // the chat transcript, in the Assistant panel and in a tab
    /^src\/app\/topic-page\//, // the page of a topic: the texts of the notes, read like a note
    /^libs\/markdown-surface\//, // the editor's own themes
    /^libs\/cards\//, // the one question and plan card, in the content size of the chat and the ticket page (req-895)
  ],
  titles: {
    'apps/quick-capture/src/page.css': ['h1'], // the title of the slip's window
    'apps/service-window/src/app/log/log-panel.css': ['.title'],
    'apps/service-window/src/app/sessions/session-detail.css': ['.title'],
    'src/app/conversation/host/conversation-host.css': ['.assistant-head-speaker'],
    'plugins/architecture/renderer/function-panel.css': ['.function-title h2'], // what was clicked in the picture
    'plugins/git/renderer/git.css': ['.git-dialog-title'],
    'plugins/terminal/renderer/terminal.css': ['.term-head .term-title'],
    'src/app/calendar/calendar.css': ['.head.in-frame .month'], // the month stands in for the panel title (headerReplacesTitle)
    'src/app/dock/dock.css': ['.editor-band .title'],
    'src/app/dock/panel-frame.css': ['.title'],
    'src/app/dock/panel-tab.css': ['.title'], // a panel standing as a tab: its title in the tab's header (req-853)
    'src/app/settings/settings-ui.css': [':where(.settings-ui) .pane-head h2'],
    'src/styles.css': ['.dialog h2'], // the title of every base dialog: one shared rule (req-470)
    'src/app/settings/settings.css': ['.results-title'],
    'src/app/settings/vault/settings-vault.ts': ['.ws-chip-icon'], // the workspace's glyph in its page-head chip: a glyph, not text (req-602)
    'src/app/settings/vault/workspace-page.ts': ['.ws-chip-icon'], // the same glyph on a workspace's own page (req-602)
    'src/app/workspace/new-workspace-dialog.css': ['.icon-pick .glyph'], // the workspace's emoji in its icon button: a glyph, not text (req-535)
  },
  small: {
    'src/app/workspace/workspace-menu.css': ['.ws-state'], // *Running* and *Waiting for you* beside a workspace's name (ADR-0149)
    // The path of the open document, in the meta bar of its tab: a note, a PDF, an image.
    'src/app/editor/editor.css': ['.path'],
    'src/styles.css': ['.skill-used-for-label'], // *Used for* above the line that says when a skill is used
    'src/app/pdf-viewer/pdf-tab.css': ['.path'],
    'src/app/image-viewer/image-tab.css': ['.path'],
    'src/app/comments/diagram-change.css': ['.meta'],
    // Counts: a folder's children in the Files panel, a panel's status value after its title.
    'src/app/dock/panels/files-panel.css': ['.count'],
    'src/app/dock/panel-frame.css': ['.status'],
    'src/app/dock/panel-tab.css': ['.status'], // the same value in the header of a panel standing as a tab (req-853)
    // The calendar's weekday row.
    'src/app/calendar/calendar.css': ['.weekday'],
    // The status bar, throughout: its own text, the word count, the plugin items.
    'src/app/status-bar/status-bar.css': [':host', '.slot'],
    // The Architecture picture: the file or the state of a component, and what kind of call an arrow is, below the name.
    'plugins/architecture/renderer/architecture.css': ['.architecture code', '.architecture-path'],
    'plugins/architecture/renderer/picture.css': ['.architecture-sub', '.architecture-how'],
    // The picture of a function, drawn like its approved board: the file in a box, the label of a line, the number of a step, and below a step where the code does it.
    'plugins/architecture/renderer/function-picture.css': ['.function-box-file', '.function-label', '.function-number', '.function-member-line', '.function-shape'],
    'plugins/architecture/renderer/function-panel.css': ['.function-small', '.function-panel .function-type', '.function-row', '.function-step-text > div'],
    // The card of a view the Assistant proposes (req-746): *Proposed view* beside its name, and
    // the small plan of the regions -- their sizes and panel names, secondary to the name and the sentence.
    'plugins/assistant/renderer/assistant.css': ['.view-card-who', '.view-card-plan'],
    'apps/service-window/src/app/log/log-panel.css': ['.time'],
    // A lane's count in its head and on its folded strip (req-891): the board of the canvas (*Work board – lanes*)
    // draws it at 12 px in the quiet ink, like a panel's status value after its title.
    'libs/board-surface/src/board-surface.css': ['.bs-lane-count', '.bs-strip-count'],
  },
  offTheMenuSurface: {
    // A make of their own, not a menu or a popover: a pill over the picture, the toast, the transcript's jump button, the
    // tooltip (req-415).
    'src/app/image-viewer/image-viewer.css': ['.zoom-cluster'],
    'src/app/states/toast-host.css': ['.toast'],
    'src/app/transcript/transcript.css': ['.tx-jump'],
    'src/styles.css': ['.tooltip'],
  },
  onTheMenuSurface: {
    // The base's context menus and dropdowns: the rail, the tab, the views, the workspaces, the New workspace dialog, the
    // workspace page's add menu.
    'src/app/rail/rail.css': { surface: ['.ctx-menu'], hover: ['.ctx-menu button:hover:not(:disabled), .ctx-menu button:focus-visible'], lines: ['.ctx-sep'] },
    'src/app/tab-bar/tab-menu.css': { surface: ['.ctx-menu'], hover: ['.ctx-menu button:hover'], lines: ['.ctx-sep'] },
    'src/app/titlebar/view-switcher.css': { surface: ['.ctx-menu'], hover: ['.ctx-menu button:hover:not(:disabled), .ctx-menu button:focus-visible'], lines: ['.ctx-sep'] },
    // The list under a column's name in the column pager (req-748).
    'src/app/workspace/workspace-menu.css': { surface: ['.ctx-menu'], hover: ['.ctx-menu button:hover, .ctx-menu button:focus-visible, .ctx-menu button.current'], lines: ['.ctx-sep'] },
    'src/app/workspace/new-workspace-dialog.css': { surface: ['.ctx-menu'], hover: ['.ctx-menu button:hover, .ctx-menu button:focus-visible'], lines: [] },
    'src/app/settings/vault/workspace-sources.ts': { surface: ['.ws-add-menu'], hover: ['.ws-add-menu button:hover'], lines: [] },
    // The panel frame's, the Files panel's and a comment card's own context menus (D-170): on the surface since
    // req-415, while their hovered entry took `--hover-bg` -- the surface's own colour in Dark -- and their two separators
    // `--border`. The Files panel's menus list a plugin's items, a disabled one among them: it takes no hover. A
    // card's menu is one entry, with no separator (req-832: the Comments panel's went with it).
    'src/app/dock/panel-frame.css': { surface: ['.ctx-menu'], hover: ['.ctx-menu button:hover'], lines: ['.ctx-sep'] },
    'src/app/dock/panels/files-panel.css': { surface: ['.ctx-menu'], hover: ['.ctx-menu button:hover:not(:disabled)'], lines: ['.ctx-sep'] },
    'src/app/comments/review-card.css': { surface: ['.ctx-menu'], hover: ['.ctx-menu button:hover'], lines: [] },
    // A board lane's sort menu (req-891): the shown sort takes the hover's step.
    'libs/board-surface/src/board-surface.css': { surface: ['.bs-menu'], hover: [".bs-menu-item:hover, .bs-menu-item:focus-visible, .bs-menu-item[aria-checked='true']"], lines: [] },
  },
  mono: {
    'src/styles.css': [
      '.icon-btn.glyph', // a code glyph in a search toggle (`Aa`, `.*`) -- borderline, req-631
      '.cm-tooltip-autocomplete .cm-tag-option', // the tag completion in the editor -- borderline, req-631
    ],
    'src/app/conflict/conflict-dialog.css': ['.merge'], // the merged note text
    'src/app/diff-view/diff-view.css': [':host'], // diff text
    'src/app/comments/diagram-preview.css': ['.source'], // a PlantUML diagram's source on its change card (req-654)
    'src/app/comments/diagram-change.css': ['.source'], // a PlantUML diagram's source in its tab, what changed in colour (req-832)
    'src/app/dock/panels/files-panel.css': ['.status-badge'], // the git status letter -- borderline, req-631
    'src/app/editor/plantuml-view/plantuml-view.css': ['.puml-source'], // a PlantUML file's source without a renderer (req-654c)
    'src/app/exit-confirm-dialog/exit-confirm-dialog.css': ['.hint code'],
    'src/app/link-update/link-update-dialog.css': ['.preview'], // the rewritten Markdown links
    'src/app/settings/llm/settings-llm.css': ['.entry-head'], // the request log's status/method row -- borderline, req-631
    'src/app/settings/settings-ui.css': [
      ':where(.settings-ui) .mono-input', // commands, addresses, patterns
      ':where(.settings-ui) .mono', // shortcut chords, dictionary ids -- borderline, req-631
      ':where(.settings-ui) pre',
    ],
    'src/app/tool-approval/tool-approval-dialog.css': ['.mono', '.args'], // the tool's name and its JSON arguments
    'src/app/transcript/transcript-chat.css': ['.tx-chat .tx-pre'], // the chat's code in the document's face, req-989
    'src/app/transcript/transcript.css': [
      '.tx-code',
      '.tx-codeblock-lang',
      '.tx-pre',
      '.tx-changes', // a tool's +/- line counts -- borderline, req-631
      '.tx-target', // a tool's target, often a path -- borderline, req-631
      '.tx-step-detail',
      '.tx-group-last', // the last step's hint of a folded group -- borderline, req-631
      '.tx-diag-body',
    ],
    'src/app/workspace/new-workspace-dialog.css': ['.hint.error small'], // the git error's raw text
    'src/app/conversation/host/conversation-host.css': ['.target-card-diff'],
    'plugins/architecture/renderer/architecture.css': ['.architecture code', '.architecture-path'], // names of methods and channels, the path of a source file
    'plugins/architecture/renderer/picture.css': ['.architecture-sub.is-file'], // the name of a source file
    'plugins/architecture/renderer/function-picture.css': ['.function-box-file.is-code', '.function-label-name', '.function-member-line', '.function-shape'], // the place of a component or a member, the name of a method or a channel, the fields of a type
    'plugins/architecture/renderer/function-panel.css': ['.function-title .is-code', '.function-panel .function-type', '.function-field-type', '.function-place'], // names, types and places of the code
    'plugins/assistant/renderer/assistant.css': [
      '.assistant-thread .tool-chip-body', // the context list of a tool chip -- borderline, req-631
    ],
    'plugins/blender-bridge/renderer/blender-bridge.css': ['.bb-code'], // the Python code the owner is asked to approve
    'plugins/browser/renderer/browser.css': ['.drey-browser-address'], // the URL field -- borderline, req-631
    'plugins/git/renderer/git.css': [
      '.git-change .badge', // the git status letter -- borderline, req-631
      '.git-diff',
    ],
    'src/app/search/note-changes.css': ['.tag-search-diff-del'],
    'plugins/templates/renderer/templates.css': [
      '.tpl-pick-head', // the template picker's head -- borderline, req-631
      '.tpl-pick-body', // the template's source
    ],
    'plugins/terminal/renderer/terminal.css': [
      '.term-settings .term-set-profile .sc-desc', // a profile's shell command line
      '.term-settings textarea.term-set-field',
      '.term-shown', // the lines a paste would run, and the text a program puts on the clipboard
    ],
    'libs/cards/src/plan-card.css': ['.pc-fact-value.is-mono'], // a part's paths and check commands under its reasoning (req-834, req-896)
  },
  monoCode: [
    'src/app/editor/markdown-surface/markdown-surface.ts', // the line-number gutter
    'src/app/editor/spellcheck/spellcheck.ts', // the misspelled word in its popup -- borderline, req-631
    'src/app/terminal/xterm-terminal.ts', // the terminal
    'plugins/ocr/renderer/index.ts', // the recognised raw text
  ],
  iconFactories: [
    'libs/markdown-surface/src/live-preview/widget-chrome.ts',
    'plugins/assistant/renderer/dom.ts',
    'src/app/conversation/host/dom.ts',
    'plugins/browser/renderer/icons.ts',
    'plugins/model-viewer/renderer/glyphs.ts',
    'src/app/icons/icon.ts',
    'src/app/tags/tag-field.ts',
  ],
  notIcons: {
    'libs/markdown-surface/src/live-preview/extended-widgets.ts': "a callout's icons: the element carries its class only, theme.ts writes the make",
    'plugins/drawio/renderer/diagram-file.ts': 'a diagram',
    'shared/icon-make.ts': "the make's own opening tag",
    'shared/markdown/check-box.ts': "a task's checkbox with its check: a form control with a border of its own",
    'shared/plantuml-source.ts': "a search for a diagram's markup",
    'src/app/comments/diagram-preview.html': "a diagram's sketch",
    'src/app/comments/diagram-change.html': "a diagram's sketch, what changed in colour (req-832)",
    'src/app/conversation/host/send-ring.ts': 'the ring around Send that closes while a pause runs',
    'src/app/status-bar/status-bar.html': 'the usage ring',
  },
  noOverlay: [
    'conversation/host/hover-card.ts: card',
    'dnd/drag-chrome.ts: ghost',
    'dnd/drag-chrome.ts: overlay',
    'drawio/renderer/frame-theme.ts: probe',
    'plugin-host/code-highlight.ts: host',
    'terminal/terminal-links.ts: hint', // a tooltip at the pointer: where a link of the output leads
    'tooltip/tooltip.service.ts: node',
    'transcript/diagram-frame.ts: frame',
  ],
  codeTokenReaders: [
    'src/styles.css',
    'libs/markdown-surface/src/editor-theme.ts',
  ],
  literalFree: [
    'apps/service-window/src/app/present',
    'apps/service-window/src/app/ui',
    'apps/service-window/src/app/components',
    'apps/service-window/src/app/sessions',
    'apps/service-window/src/app/log',
    'apps/service-window/src/app/shell',
    'src/app/i18n',
    'src/app/transcript',
    'src/app/conversation',
    'src/app/settings/service',
    'electron/service-window',
    'electron/quick-capture',
    'apps/quick-capture/src',
    'plugins/architecture/renderer',
    'plugins/git/renderer',
    'plugins/outline/renderer',
    'plugins/browser/main',
    'plugins/browser/renderer',
    'plugins/tasks/renderer',
    'src/app/comments',
    'src/app/pickers',
    'src/app/rail',
    'src/app/live',
    'src/app/workspace',
    'src/app/panes/pager',
    'src/app/tab-bar',
    'libs/cards/src',
    'libs/board-surface/src',
  ],
});
