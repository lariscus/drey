import {
  RangeSet,
  StateEffect,
  type EditorState,
  type Extension,
  type Range,
} from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { frontmatterEnd } from '@markdown-surface/markdown-frontmatter';
import { insideCode } from '@markdown-surface/markdown-context';
import { extractTagOccurrences } from '../../../../shared/tag-grammar';
import { TAG_INK_SHARE } from '../../../../shared/tag-style';

/**
 * Inline `#tag` pills in the Markdown surfaces (milestone 33: a BASE editor
 * feature — moved here from the tags plugin's renderer, whose only remaining
 * job is the data). Every occurrence outside frontmatter and code gets a
 * `cm-tag-pill` mark carrying `data-tag` plus an inline `--tag-hue` (the
 * tag's resolved prefix/auto color), so Ctrl/Cmd-click opens the topic's page
 * (`topic.open` with `{ tag }`; in the reading view a plain click does) and the
 * coloring follows the Tags settings page live: the surface dispatches {@link tagStyleRefresh} when
 * the vocabulary's styles revision ticks.
 */

/** Tells every pill plugin to re-resolve its tag colors (Settings changed). */
export const tagStyleRefresh = StateEffect.define<null>();

export interface TagPillsConfig {
  /** Resolved display color for one tag (prefix style or auto palette). */
  colorFor: (tag: string) => string;
  /** Ctrl/Cmd-click on a pill; a plain click where the text is read only. */
  onActivate?: (tag: string) => void;
}

export function tagPills(config: TagPillsConfig): Extension {
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = tagPillDecorationSet(config, view.state, view.visibleRanges);
      }

      update(update: ViewUpdate): void {
        if (
          update.docChanged ||
          update.viewportChanged ||
          update.transactions.some((tr) => tr.effects.some((e) => e.is(tagStyleRefresh)))
        ) {
          this.decorations = tagPillDecorationSet(config, update.state, update.view.visibleRanges);
        }
      }
    },
    {
      decorations: (v) => v.decorations,
      eventHandlers: {
        mousedown(event: MouseEvent, view: EditorView): boolean {
          // As for links: a plain click places the caret, except where there is none.
          const isPlain = !event.ctrlKey && !event.metaKey;
          if (event.button !== 0 || (isPlain && !view.state.readOnly)) {
            return false;
          }
          const target = event.target as HTMLElement | null;
          const tag = target?.closest('.cm-tag-pill')?.getAttribute('data-tag');
          if (!tag) {
            return false;
          }
          event.preventDefault();
          config.onActivate?.(tag);
          return true;
        },
      },
    },
  );

  const theme = EditorView.theme({
    '.cm-tag-pill': {
      // req-628: the ink is the hue mixed toward the mode's heading ink, like every tag chip.
      color: `color-mix(in srgb, var(--tag-hue, var(--accent)) ${TAG_INK_SHARE}, var(--text-heading))`,
      backgroundColor: 'color-mix(in srgb, var(--tag-hue, var(--accent)) 16%, transparent)',
      borderRadius: 'var(--radius-chip)',
      padding: '0 3px',
      cursor: 'pointer',
    },
    '.cm-tag-pill:hover': {
      backgroundColor: 'color-mix(in srgb, var(--tag-hue, var(--accent)) 22%, transparent)',
    },
  });

  return [plugin, theme];
}

/** The tag a position is on, as the pills mark it; null beside one, in code and in the frontmatter. */
export function tagAt(state: EditorState, pos: number): string | null {
  let tag: string | null = null;
  tagPillDecorationSet({ colorFor: () => '' }, state, [{ from: pos, to: pos }]).between(pos, pos, (_from, _to, pill) => {
    tag = (pill.spec as { attributes: Record<string, string> }).attributes['data-tag'] ?? null;
  });
  return tag;
}

/**
 * The pill marks for one snapshot — exported for the test suite; the view
 * plugin just re-runs it on doc/viewport/style changes.
 */
export function tagPillDecorationSet(
  config: TagPillsConfig,
  state: EditorState,
  ranges: readonly { from: number; to: number }[],
): DecorationSet {
  const fmEnd = frontmatterEnd(state.sliceDoc());
  const deco: Range<Decoration>[] = [];
  // Cache per tag + color: the same tag re-resolving to a new color must
  // produce a fresh mark (the inline `--tag-hue` lives on the decoration).
  const pillCache = new Map<string, Decoration>();
  const pill = (tag: string): Decoration => {
    const color = config.colorFor(tag);
    const key = `${tag} ${color}`;
    let mark = pillCache.get(key);
    if (!mark) {
      mark = Decoration.mark({
        class: 'cm-tag-pill',
        attributes: { 'data-tag': tag, style: `--tag-hue:${color}` },
      });
      pillCache.set(key, mark);
    }
    return mark;
  };

  for (const range of ranges) {
    // Widen to whole lines: the shared regex keys off start-of-line /
    // whitespace before the `#`, which a mid-line slice boundary would hide.
    const from = state.doc.lineAt(range.from).from;
    const to = state.doc.lineAt(range.to).to;
    const text = state.sliceDoc(from, to);

    for (const occ of extractTagOccurrences(text)) {
      const start = from + occ.index;
      const end = start + 1 + occ.tag.length;
      if (start < fmEnd || end > state.doc.length || insideCode(state, start)) {
        continue;
      }
      deco.push(pill(occ.tag).range(start, end));
    }
  }
  return RangeSet.of(deco, true);
}
