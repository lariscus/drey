import { syntaxTree } from '@codemirror/language';
import type { CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { EditorState, Extension, Range, StateEffect } from '@codemirror/state';
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate } from '@codemirror/view';
import { frontmatterEnd } from './markdown-frontmatter';
import { inCompletableText, insideCode, markdownContextAt } from './markdown-context';
import { extractWikilinks } from '../../../shared/wikilinks';
import type { WikilinkOccurrence } from '../../../shared/wikilinks';
import { findTyped, foldedRange } from '../../../shared/section-search/spelling';

/**
 * Obsidian-style `[[wikilinks]]` (req-20), built the same way as the `#tag`
 * pills (ADR-0017's decoration route -- no Lezer node, so no parser
 * extension): a regex finds `[[target]]`, `[[target#heading]]`,
 * `[[target|alias]]` and `[[target#heading|alias]]` (plus same-file
 * `[[#heading]]`), a mark decoration styles the span and carries the parts
 * as `data-*` attributes, and a `Ctrl`/`Cmd`-mousedown hands them to the
 * owner's `onActivate` (the `WikilinkService` resolves and opens, or
 * creates a missing note).
 *
 * Like `link-open.ts`, the pure parts (`extractWikilinks`,
 * `wikilinkDecorations`, the completion source) are unit-tested; the
 * extension only adds the click handler and the theme. The marks live in
 * the language compartment -- styled and clickable in Live Preview *and*
 * source mode; only the bracket concealing is Live-Preview-only (the
 * ADR-0009 conceal layer picks it up from `extractWikilinks`).
 */

export { extractWikilinks };
export type { WikilinkOccurrence };

/** Tells every wikilink plugin to ask its `resolve` again: the notes a link may name have changed. */
export const wikilinkRefresh = StateEffect.define<null>();

const markCache = new Map<string, Decoration>();
function wikilinkMark(
  resolved: boolean,
  attrs: Record<string, string>,
  hint: WikilinkHint | null,
): Decoration {
  // Decorations are compared by identity across rebuilds -- cache per full
  // attribute set, or [[Plan#A]] and [[Plan]] would share a data-anchor.
  const cacheKey = `${resolved ? 'r' : 'u'}|${hint?.ambiguous ? 'a' : ''}|${hint?.title ?? ''}|${attrs['data-wikilink']}|${attrs['data-anchor'] ?? ''}|${attrs['data-alias'] ?? ''}`;
  let deco = markCache.get(cacheKey);
  if (!deco) {
    const classes = ['cm-wikilink'];
    if (!resolved) {
      classes.push('cm-wikilink-unresolved');
    } else if (hint?.ambiguous) {
      classes.push('cm-wikilink-ambiguous');
    }
    deco = Decoration.mark({
      class: classes.join(' '),
      attributes: hint?.title ? { ...attrs, title: hint.title } : attrs,
    });
    markCache.set(cacheKey, deco);
  }
  return deco;
}

/**
 * What the link check tells the editor about a resolved link (E13-4): the
 * hover text (set when the target lives in another vault, or is ambiguous
 * across vaults) and the ambiguity mark.
 */
export interface WikilinkHint {
  title: string | null;
  ambiguous: boolean;
}

/**
 * The `resolve` probe: does this wikilink target exist? `false` / `null` =
 * no; `true` = yes; a hint = yes, with hover text.
 */
export type WikilinkResolve = (target: string) => boolean | WikilinkHint | null;

/**
 * The `data-wikilink` mark decorations over the visible ranges -- the
 * wikilink twin of `linkTargetDecorations`. Mirrors the tag pills' guards:
 * widened to whole lines (the regex keys off nothing positional, but the
 * slice boundary must not cut a span), skipped inside frontmatter and code.
 */
export function wikilinkDecorations(
  state: EditorState,
  ranges: readonly { from: number; to: number }[],
  resolve: WikilinkResolve,
): DecorationSet {
  const deco: Range<Decoration>[] = [];
  const fmEnd = frontmatterEnd(state.sliceDoc());

  for (const range of ranges) {
    const from = state.doc.lineAt(range.from).from;
    const to = state.doc.lineAt(range.to).to;
    const text = state.sliceDoc(from, to);

    for (const occ of extractWikilinks(text)) {
      const start = from + occ.index;
      if (start < fmEnd || start + occ.length > state.doc.length || insideCode(state, start)) {
        continue;
      }
      const attrs: Record<string, string> = { 'data-wikilink': occ.target };
      if (occ.anchor !== null) {
        attrs['data-anchor'] = occ.anchor;
      }
      if (occ.alias !== null) {
        attrs['data-alias'] = occ.alias;
      }
      const found = resolve(occ.target);
      const hint = typeof found === 'object' && found !== null ? found : null;
      deco.push(wikilinkMark(found !== false && found !== null, attrs, hint).range(start, start + occ.length));
    }
  }

  return Decoration.set(deco, true);
}

/**
 * @param onActivate called with the target and the `#heading` anchor (or
 *   null) when a marked wikilink is `Ctrl`/`Cmd`-clicked.
 */
export function wikilinks(options: {
  resolve: WikilinkResolve;
  onActivate?: (target: string, anchor: string | null) => void;
}): Extension {
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = wikilinkDecorations(view.state, view.visibleRanges, options.resolve);
      }

      update(update: ViewUpdate): void {
        if (
          update.docChanged ||
          update.viewportChanged ||
          syntaxTree(update.state) !== syntaxTree(update.startState) ||
          update.transactions.some((tr) => tr.effects.some((effect) => effect.is(wikilinkRefresh)))
        ) {
          this.decorations = wikilinkDecorations(
            update.state,
            update.view.visibleRanges,
            options.resolve,
          );
        }
      }
    },
    {
      decorations: (v) => v.decorations,
      eventHandlers: {
        mousedown(event, view) {
          const el = (event.target as HTMLElement | null)?.closest('.cm-wikilink');
          if (!el || !options.onActivate) {
            return false;
          }
          const modifier = event.ctrlKey || event.metaKey;
          // Read-only (the view mode): no caret to place, a plain click
          // opens -- but never *creates*: an unresolved target stays inert
          // (its Ctrl-click create is an explicit editing gesture).
          if (!modifier && !(view.state.readOnly && !el.classList.contains('cm-wikilink-unresolved'))) {
            return false;
          }
          const target = el.getAttribute('data-wikilink');
          if (target === null || target === undefined) {
            return false;
          }
          event.preventDefault();
          options.onActivate(target, el.getAttribute('data-anchor') ?? null);
          return true;
        },
      },
    },
  );

  return [plugin, wikilinkTheme];
}

const wikilinkTheme = EditorView.theme({
  '.cm-wikilink': {
    color: 'var(--accent-fg)',
    cursor: 'pointer',
  },
  '.cm-wikilink:hover': {
    textDecoration: 'underline',
  },
  // A target that does not resolve: muted with a dotted underline -- visibly
  // "not there yet" (Ctrl+click creates it), but still a link.
  // Found in several other vaults (E13-4): dashed, so the choice is visible.
  '.cm-wikilink-ambiguous': {
    textDecoration: 'underline dashed',
    textUnderlineOffset: '3px',
  },
  '.cm-wikilink-unresolved': {
    color: 'var(--text-5)',
    textDecoration: 'underline dotted',
    textUnderlineOffset: '3px',
  },
});

/** One completable note: display `name` (file basename without extension),
 * the full `path` it lives at, `dir` (the folder, for the popup's detail
 * column), and `target` -- the text the completion inserts between the
 * brackets: the shortest one that opens exactly this note
 * (`wikilinkTargetFor`). */
export interface WikilinkCandidate {
  name: string;
  path: string;
  dir: string;
  target: string;
  /** Written in place of `[[target]]`, for a note no wiki link can name (`C#`). */
  insert?: string;
}

/**
 * `[[` completion over the vault's note list -- the tag-completion twin
 * (`makeTagCompletionSource`). Filters, case and accents aside, by basename
 * prefix, falling back to a substring match on the vault path (so
 * `proj/` narrows to notes under folders). Inserts `[[<target>]]`, closing
 * the brackets the user already opened only in text, not in the token --
 * the typed `[[` is replaced whole.
 *
 * v1 completes note names only; a `#heading` anchor is typed by hand.
 * Silent inside code, frontmatter, links and raw HTML (the shared
 * Markdown-context gate) — documenting syntax in a code block must not
 * open the popup.
 */
export function makeWikilinkCompletionSource(
  getNotes: () => readonly WikilinkCandidate[],
): (context: CompletionContext) => Promise<CompletionResult | null> | CompletionResult | null {
  return (context: CompletionContext): CompletionResult | null => {
    const token = context.matchBefore(/\[\[[^\[\]\n]*/);
    if (!token) {
      return null;
    }
    // The editor closes brackets as typed, and to the parser `[[name]]` is a link around `[name]`: that is no reason to
    // stay silent, the token has the `[[`.
    const around = markdownContextAt(context.state, context.pos);
    if (around.kind !== 'link' && !inCompletableText(around)) {
      return null;
    }
    // A bare `[[` offers nothing until completion is explicitly requested
    // (Mod-Space) -- the tag source's rule.
    const query = token.text.slice(2);
    if (query === '' && !context.explicit) {
      return null;
    }

    const byName: WikilinkCandidate[] = [];
    const byPath: WikilinkCandidate[] = [];
    /** Found only with an umlaut written out: after the notes spelled as typed. */
    const bySpelling: WikilinkCandidate[] = [];
    for (const note of getNotes()) {
      const name = findTyped(note.name, query);
      if (name?.from === 0 && !name.spelled) {
        byName.push(note);
        continue;
      }
      const path = findTyped(note.path, query);
      if (path !== null) {
        (path.spelled ? bySpelling : byPath).push(note);
      }
    }
    const matches = [...byName, ...byPath, ...bySpelling].slice(0, 100);
    if (matches.length === 0) {
      return null;
    }

    const nameSet = new Set(byName);
    const options = matches.map((note) => ({
      label: note.name,
      apply: note.insert ?? `[[${note.target}]]`,
      detail: note.dir,
      boost: nameSet.has(note) ? 0 : bySpelling.includes(note) ? -20 : -10,
    }));

    // `filter: false`: CodeMirror would look for the `[[` in the names and drop every one, and it knows no accents.
    // No `validFor` either, so every letter typed asks again.
    const closed = context.state.sliceDoc(context.pos, context.pos + 2) === ']]';
    return { from: token.from, to: context.pos + (closed ? 2 : 0), options, filter: false, getMatch: (option) => foldedRange(option.label, query) ?? [] };
  };
}
