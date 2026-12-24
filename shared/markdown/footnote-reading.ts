/**
 * `markdown-it-footnote` read as the editor reads footnotes (`link-grammar.ts`): a label may hold spaces, and
 * `^[...]` is no footnote. The plugin refuses a space in a label, so its two rules see the label's spaces as
 * no-break spaces while they run.
 */
import type { MarkdownIt } from 'markdown-it';

interface SourceState {
  src: string;
}

type Rule = (state: SourceState, ...rest: unknown[]) => boolean;

const LABEL = /\[\^([^\]\n]+)\]/y;

/** `src` with the spaces of the `[^label]` at `at` replaced; same length, so every offset holds. */
function joinedLabel(src: string, at: number): string {
  LABEL.lastIndex = at;
  const found = LABEL.exec(src);
  return found === null ? src : src.slice(0, at) + found[0].replace(/ /g, '\u00a0') + src.slice(at + found[0].length);
}

function withJoinedLabel(rule: Rule, startOf: (state: SourceState, rest: unknown[]) => number): Rule {
  return (state, ...rest) => {
    const { src } = state;
    state.src = joinedLabel(src, startOf(state, rest));
    try {
      return rule(state, ...rest);
    } finally {
      state.src = src;
    }
  };
}

/** The ruler's rule of that name; markdown-it names no accessor for it. */
function ruleOf(ruler: unknown, name: string): Rule {
  const rules = (ruler as { __rules__: { name: string; fn: Rule }[] }).__rules__;
  return rules.find((rule) => rule.name === name)!.fn;
}

export function readFootnotesAsTheEditor(md: MarkdownIt): void {
  md.inline.ruler.disable('footnote_inline');
  const reference = ruleOf(md.inline.ruler, 'footnote_ref');
  md.inline.ruler.at('footnote_ref', withJoinedLabel(reference, (state) => (state as SourceState & { pos: number }).pos) as never);
  const definition = ruleOf(md.block.ruler, 'footnote_def');
  const startOfLine = (state: SourceState, [line]: unknown[]): number => {
    const { bMarks, tShift } = state as SourceState & { bMarks: number[]; tShift: number[] };
    return bMarks[line as number]! + tShift[line as number]!;
  };
  md.block.ruler.at('footnote_def', withJoinedLabel(definition, startOfLine) as never, { alt: ['paragraph', 'reference'] });
}
