/**
 * The task-line metadata completion source (`task-meta.ts`), pure and
 * DOM-free (the date picker only hangs off the options' `apply`
 * callbacks), so it is tested against a fake `CompletionContext` — the
 * same shape `src/app/editor/slash-activation.spec.ts` stubs for the
 * base. The regression at the core: `matchBefore` must hand the source
 * the exact typed word (not a leading-separator-prefixed match), or the
 * whole-word triggers never fire and the dropdown never appears.
 */
import { describe, expect, it } from 'vitest';
import type { CompletionContext } from '@codemirror/autocomplete';
import type { EditorView } from '@codemirror/view';
import { taskMetaCompletionSource } from './task-completion.js';
import { applyTokenAt, inFrontmatter } from './task-meta.js';
import { useTaskText } from './task-text.js';
import { translate } from '../../../test-support/plugin-catalogs';
import { taskLineTokens } from '../shared/tasks.js';

/** A one-line (or few-line) fake doc with CM's `line` / `lineAt` shape. */
function fakeState(lines: readonly string[]) {
  return {
    doc: {
      lines: lines.length,
      line(n: number) {
        return { number: n, text: lines[n - 1] ?? '' };
      },
      lineAt(pos: number) {
        let offset = 0;
        for (let n = 1; n <= lines.length; n++) {
          const end = offset + lines[n - 1]!.length + 1;
          if (pos < end) {
            return { number: n, text: lines[n - 1] };
          }
          offset = end;
        }
        return { number: lines.length, text: lines[lines.length - 1] };
      },
    },
  };
}

/**
 * Mirrors CM6's `matchBefore`: the expression is matched leftmost against
 * the line text up to `pos`, and the match must end exactly at `pos`.
 */
function fakeContext(line: string, pos = line.length): CompletionContext {
  const state = fakeState([line]);
  return {
    state,
    pos,
    matchBefore(expr: RegExp) {
      const text = line.slice(0, pos);
      for (let start = 0; start <= text.length; start++) {
        const slice = text.slice(start);
        const match = new RegExp(expr.source, expr.flags.replace('g', '')).exec(slice);
        if (match !== null && match.index === 0 && start + match[0].length === text.length) {
          return { from: start, to: pos, text: slice };
        }
      }
      return null;
    },
  } as unknown as CompletionContext;
}

useTaskText(translate);

const labels = (result: { options: readonly { label: string }[] } | null): string[] =>
  result === null ? [] : result.options.map((o) => o.label);

describe('taskMetaCompletionSource', () => {
  it('fires on a checkbox line with the trigger at the end (the matchBefore regression)', () => {
    const result = taskMetaCompletionSource(fakeContext('- [ ] fix due')) as {
      from: number;
      options: readonly { label: string }[];
    } | null;
    expect(result).not.toBeNull();
    expect(result!.from).toBe(10); // the word start, not the separator before it
    expect(labels(result)).toEqual([
      '📅 Today',
      '📅 Tomorrow',
      '📅 In a week',
      '📅 Pick a date…',
    ]);
  });

  it('fires on a #task tag line and offers the priority glyphs for prio', () => {
    expect(labels(taskMetaCompletionSource(fakeContext('#task call Anna prio')))).toEqual([
      '🔺 Highest',
      '⏫ High',
      '🔽 Low',
    ]);
  });

  it('understands the German and the long triggers', () => {
    expect(labels(taskMetaCompletionSource(fakeContext('- [ ] a fällig')))).not.toHaveLength(0);
    expect(labels(taskMetaCompletionSource(fakeContext('- [ ] a priority')))).not.toHaveLength(0);
  });

  it('offers the remove options only when the token already sits on the line', () => {
    expect(
      labels(taskMetaCompletionSource(fakeContext('- [ ] a 📅 2026-10-09 due'))),
    ).toContain('Remove due date');
    expect(labels(taskMetaCompletionSource(fakeContext('- [ ] a due')))).not.toContain(
      'Remove due date',
    );
    expect(
      labels(taskMetaCompletionSource(fakeContext('- [ ] a ⏫ prio'))),
    ).toContain('Normal (remove priority)');
  });

  it('stays silent on a plain word, a non-task line, frontmatter and fences', () => {
    expect(taskMetaCompletionSource(fakeContext('- [ ] a overdue'))).toBeNull();
    expect(taskMetaCompletionSource(fakeContext('just due prose'))).toBeNull();
    expect(
      taskMetaCompletionSource(fakeContext('- [ ] a due ', 12)),
    ).toBeNull(); // cursor after the trailing space: no word ends there
    const frontmatter = fakeState(['---', '- [ ] due', '---', '']);
    expect(
      taskMetaCompletionSource({
        state: frontmatter,
        pos: 13, // end of line 2 ('---\n' = 4 chars + 9)
        matchBefore: fakeContext('- [ ] due').matchBefore,
      } as unknown as CompletionContext),
    ).toBeNull();
    const fenced = fakeState(['```', '- [ ] due', '```']);
    expect(
      taskMetaCompletionSource({
        state: fenced,
        pos: 13,
        matchBefore: fakeContext('- [ ] due').matchBefore,
      } as unknown as CompletionContext),
    ).toBeNull();
  });
});

describe('a line that carries its date as the `due:` word', () => {
  const LINE = '- [ ] a due: 2026-10-09 due';

  /** Takes the option `label` over the typed word and answers the line afterwards. */
  function taken(label: string, line = LINE): string {
    let text = line;
    const view = {
      get state() {
        return { doc: { length: text.length, sliceString: (a: number, b: number) => text.slice(a, b), lineAt: () => ({ from: 0, text }) } };
      },
      focus: () => undefined,
      dispatch: (spec: { changes: { from: number; to: number; insert: string } }) => {
        const { from, to, insert } = spec.changes;
        text = text.slice(0, from) + insert + text.slice(to);
      },
    } as unknown as EditorView;
    const result = taskMetaCompletionSource(fakeContext(line))!;
    const option = result.options.find((candidate) => candidate.label === label)!;
    (option.apply as (v: EditorView, c: unknown, from: number, to: number) => void)(view, option, result.from, line.length);
    return text;
  }

  it('offers to remove the date, and removes it', () => {
    expect(taken('Remove due date')).toBe('- [ ] a');
    expect(taken('Remove due date', '- [ ] a 📅 2026-10-09 due')).toBe('- [ ] a');
  });

  it('replaces the date and never adds a second one', () => {
    expect(taken('📅 Today')).toMatch(/^- \[ \] a 📅 \d{4}-\d{2}-\d{2}$/);
  });

  it('is a date the chips and the pickers see', () => {
    expect(taskLineTokens('- [ ] a due: 2026-10-09')).toEqual([{ from: 8, to: 23, kind: 'due', value: '2026-10-09' }]);
  });
});

/** D-298: the badges are built at the dispatch, so the editor holds focus before it. */
describe('applyTokenAt', () => {
  const fakeView = (calls: string[]): EditorView =>
    ({
      state: { doc: { length: 40, sliceString: () => '' } },
      focus: () => calls.push('focus'),
      dispatch: () => calls.push('dispatch'),
    }) as unknown as EditorView;

  it('focuses the editor before it writes the token', () => {
    const calls: string[] = [];
    applyTokenAt(fakeView(calls), 20, 22, '🔽');
    expect(calls).toEqual(['focus', 'dispatch']);
  });

  it('focuses the editor before it removes the token', () => {
    const calls: string[] = [];
    applyTokenAt(fakeView(calls), 20, 22, null);
    expect(calls).toEqual(['focus', 'dispatch']);
  });
});

describe('inFrontmatter', () => {
  const inside = (lines: readonly string[]): number[] => lines.flatMap((_, i) => (inFrontmatter(fakeState(lines), i + 1) ? [i + 1] : []));

  it('covers a closed block, both fences included or not as before', () => {
    expect(inside(['---', 'a: 1', '--- ', '- [ ] body'])).toEqual([1, 2]);
    expect(inside(['---', '---', '- [ ] body', '---'])).toEqual([1]);
  });

  it('is nothing when the block is never closed, or the first line is no `---` line', () => {
    expect(inside(['---', '- [ ] due', 'text'])).toEqual([]);
    expect(inside([' ---', 'a: 1', '---'])).toEqual([]);
  });
});
