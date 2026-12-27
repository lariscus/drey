import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import type { EditorView } from '@codemirror/view';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { SLASH_SECTION_TEMPLATES } from '../../../shared/slash-sections.js';
import type { TemplateEntry, TemplateLibrary } from './library.js';
import { inFrontmatterWhileTyping as inFrontmatter } from '../../../shared/frontmatter-end';
import { foldText } from '../../../shared/section-search/fold.js';

export { inFrontmatter };

/**
 * The templates' half of the `/` menu (milestone 43): every template of
 * the library as an option in the menu's **Templates** section, with a
 * preview card beside the selected row. The base editor owns the other
 * half (`src/app/editor/slash-commands.ts` — the built-in Entry block and
 * the Formatting section); CodeMirror merges the two sources into one
 * popup, and equal-named sections into one group.
 *
 * Same trigger rule as the base source — `/` at a line start or after
 * whitespace, silent in code, links, raw HTML and frontmatter — so the
 * popup never opens for one source where the other would stay quiet.
 */

/** Syntax nodes the menu stays out of (mirrors the base Markdown-context gate).
 * Exported for the snippet source, which blocks these plus every block-level
 * structure (see `snippets.ts`). */
export const BLOCKED_NODES = new Set([
  'InlineCode',
  'FencedCode',
  'CodeText',
  'CodeMark',
  'CodeInfo',
  'Link',
  'Image',
  'URL',
  'Autolink',
  'HTMLBlock',
  'HTMLTag',
  'Comment',
  'ProcessingInstruction',
]);

const PREVIEW_MAX_LINES = 12;

/** The preview card — same DOM and classes as the base editor's (`.slash-preview*`, global sheet). */
export function previewCard(title: string, snippet: string): HTMLElement {
  const card = document.createElement('div');
  card.className = 'slash-preview';
  const head = document.createElement('div');
  head.className = 'slash-preview-head';
  head.textContent = `Preview · ${title}`;
  const body = document.createElement('pre');
  body.className = 'slash-preview-body';
  body.textContent = clip(snippet);
  const foot = document.createElement('div');
  foot.className = 'slash-preview-foot';
  foot.textContent = 'Enter to insert';
  card.append(head, body, foot);
  return card;
}

/** The first lines of a snippet, with an ellipsis line when it is longer. */
export function clip(snippet: string, maxLines = PREVIEW_MAX_LINES): string {
  const lines = snippet.replace(/\s+$/, '').split('\n');
  return lines.length <= maxLines ? lines.join('\n') : [...lines.slice(0, maxLines), '…'].join('\n');
}

/** `templates/meetings/1-1.md` under `templates` → `meetings`; top-level files → `General`. */
export function categoryOf(entry: TemplateEntry, libraryDir: string): string {
  const inner = entry.relativePath.startsWith(`${libraryDir}/`)
    ? entry.relativePath.slice(libraryDir.length + 1)
    : entry.relativePath;
  const slash = inner.indexOf('/');
  return slash === -1 ? 'General' : inner.slice(0, slash);
}

/**
 * What the Templates section offers for a typed `/query`. A bare `/`
 * shows only the *Template…* row (req-527) -- the library may be large,
 * the picker has the filter, the folders and the preview. A typed name
 * still completes directly: every template whose name starts with it,
 * plus the picker row while the query could still mean "template(s)".
 * Prompts never complete here: they start from the Assistant's composer.
 */
export function slashTemplateOptions(
  templates: readonly TemplateEntry[],
  query: string,
): { browse: boolean; matches: TemplateEntry[] } {
  if (query === '') {
    return { browse: true, matches: [] };
  }
  return {
    browse: 'templates'.startsWith(query),
    matches: templates.filter((entry) => foldText(entry.name).startsWith(foldText(query))),
  };
}

/** The CodeMirror extension: a completion source on the Markdown language data. */
export function templateSlashExtension(
  api: DreyPluginApi,
  library: TemplateLibrary,
  openPicker: (view: EditorView, pos: number) => void,
): unknown {
  const { language, langMarkdown } = api.editor.cm;

  // The "Template…" row: drop the typed `/query`, then float the picker
  // (filter, folder tree, preview) at the caret.
  const browse = (view: EditorView, from: number, to: number): void => {
    view.dispatch({ changes: { from, to, insert: '' }, selection: { anchor: from } });
    openPicker(view, from);
  };

  const apply = (view: EditorView, entry: TemplateEntry, from: number, to: number): void => {
    const into = library.target();
    void library.render(entry.relativePath, into?.path).then((text) => {
      // The read is async: only replace in the same note, where the typed `/query` still is.
      const now = library.target();
      const moved = now?.path !== into?.path || now?.vaultId !== into?.vaultId;
      if (text === null || moved || !view.state.sliceDoc(from, to).startsWith('/')) {
        return;
      }
      view.dispatch({
        changes: { from, to, insert: text },
        selection: { anchor: from + text.length },
        scrollIntoView: true,
        userEvent: 'input.slashCommand',
      });
      library.markUsed(entry.relativePath);
    });
  };

  const source = (context: CompletionContext): CompletionResult | null => {
    const token = context.matchBefore(/\/[\p{L}\p{N}_-]*/u);
    if (!token) {
      return null;
    }
    if (token.from > 0 && !/\s/.test(context.state.sliceDoc(token.from - 1, token.from))) {
      return null;
    }
    if (inFrontmatter(context.state.sliceDoc(), context.pos)) {
      return null;
    }
    for (
      let node: { name: string; parent: unknown } | null = language
        .syntaxTree(context.state)
        .resolveInner(context.pos, -1);
      node !== null;
      node = node.parent as { name: string; parent: unknown } | null
    ) {
      if (BLOCKED_NODES.has(node.name)) {
        return null;
      }
    }

    const query = token.text.slice(1).toLowerCase();
    const templates = library.noteTemplates;
    if (templates.length === 0) {
      return null;
    }
    const offer = slashTemplateOptions(templates, query);
    if (!offer.browse && offer.matches.length === 0) {
      return null;
    }
    const options: Completion[] = offer.matches.map((entry) => ({
      label: entry.name,
      detail: categoryOf(entry, library.dir),
      type: 'slash',
      section: SLASH_SECTION_TEMPLATES,
      info: () =>
        library
          .render(entry.relativePath)
          .then((text) => previewCard(entry.name, text ?? 'This template could not be read.')),
      apply: (view, _completion, from, to) => apply(view, entry, from, to),
    }));
    if (offer.browse) {
      options.unshift({
        label: api.i18n.t('templates.slash.browse'),
        detail: String(templates.length),
        type: 'slash',
        section: SLASH_SECTION_TEMPLATES,
        apply: (view, _completion, from, to) => browse(view, from, to),
      });
    }
    // `filter: false` for the same reason as the base source: no label
    // contains the typed slash, so CodeMirror's own filter would drop all.
    return { from: token.from, options, filter: false };
  };

  return langMarkdown.markdownLanguage.data.of({ autocomplete: source });
}
