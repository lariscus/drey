// @vitest-environment jsdom
import type { Completion, CompletionSource } from '@codemirror/autocomplete';
import type { Extension } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the spec stands in for the host's editor
import { HOST_CODEMIRROR as cm } from '../../../src/app/plugin-host/runtime-exports';
import { FakeDrey } from '../fake-drey.spec-support';

/**
 * What the plugin does in a note's editor: badges and coloured marks, their pickers, the offers for `due` and `prio`,
 * and Ctrl+Enter.
 */
let drey: FakeDrey;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 9, 10, 12) });
  drey = await new FakeDrey().startWindow();
});
afterEach(() => {
  drey.end();
  vi.useRealTimers();
});

const surface = (name: string): Extension => cm.view.EditorView.editorAttributes.of({ class: `cm-x ${name}` });
const readOnly = cm.state.EditorState.readOnly.of(true);
const badges = (editor: EditorView): HTMLElement[] => [...editor.dom.querySelectorAll<HTMLElement>('.task-badge')];
const chips = (editor: EditorView): string[] =>
  [...editor.dom.querySelectorAll('[class^="cm-task-"]')].map((chip) => `${chip.className}: ${chip.textContent}`);
const text = (editor: EditorView): string => editor.state.doc.toString();
const caret = (editor: EditorView): number => editor.state.selection.main.head;

/** The priority menu's buttons. */
const menu = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('.tasks-picker.tasks-prio-picker button')];
const pick = (label: string): void =>
  menu()
    .find((button) => button.textContent === label)!
    .click();

const LINE = '- [ ] Update 📅 2026-11-25 ⏫';

describe('the marks of a task in Live Preview', () => {
  it('are badges with an icon, a short date or the level, and what a click does', () => {
    const editor = drey.editor(`${LINE}\n- [x] a due: 2026-10-10 🔽\n#task 📅 2026-10-09 🔺 📅 2027-01-02`);
    expect(badges(editor).map((badge) => [badge.className, badge.querySelector('i')!.id, badge.textContent, badge.title])).toEqual([
      ['task-badge due future', 'icon-calendar', 'Nov 25', 'Change due date (2026-11-25)'],
      ['task-badge priority', 'icon-arrow-up', 'High', 'Change priority (High)'],
      ['task-badge due today', 'icon-calendar', 'Today', 'Change due date (2026-10-10)'],
      ['task-badge priority', 'icon-arrow-down', 'Low', 'Change priority (Low)'],
      ['task-badge due overdue', 'icon-calendar', 'Oct 9', 'Change due date (2026-10-09)'],
      ['task-badge priority', 'icon-arrow-up', 'Highest', 'Change priority (Highest)'],
      ['task-badge due future', 'icon-calendar', 'Jan 2, 2027', 'Change due date (2027-01-02)'],
    ]);
    expect(badges(editor).every((badge) => badge.getAttribute('aria-label') === badge.title)).toBe(true);
    expect(editor.dom.textContent).not.toMatch(/📅|due:|⏫/u);
  });

  it('read as they are written where the caret stands', () => {
    const editor = drey.editor(`${LINE}\nend`, 8);
    expect(badges(editor)).toEqual([]);
    expect(chips(editor)).toEqual(['cm-task-due future: 📅 2026-11-25', 'cm-task-prio prio-high: ⏫']);
    editor.dispatch({ selection: { anchor: text(editor).length } });
    expect(badges(editor)).toHaveLength(2);
    editor.dispatch({ selection: { anchor: 0, head: text(editor).length } });
    expect(badges(editor)).toEqual([]);
  });

  it('stay badges in the reading view, also with the focus on the line', () => {
    expect(badges(drey.editor(LINE, 8, [surface('cm-view'), readOnly]))).toHaveLength(2);
  });

  it.each(['cm-source', 'cm-code'])('are only coloured on %s', (name) => {
    const editor = drey.editor(`${LINE}\n- [ ] b 📅 2026-10-10\n- [ ] c 📅 2026-10-09`, null, surface(name));
    expect(badges(editor)).toEqual([]);
    expect(chips(editor)).toEqual([
      'cm-task-due future: 📅 2026-11-25',
      'cm-task-prio prio-high: ⏫',
      'cm-task-due today: 📅 2026-10-10',
      'cm-task-due overdue: 📅 2026-10-09',
    ]);
  });

  it.each([
    ['prose', 'Plain 📅 2026-11-25'],
    ['a fenced block', `~~~\n${LINE}\n~~~`],
    ['the frontmatter', `---\n${LINE}\n---   \nend`],
  ])('are plain text in %s', (_where, note) => {
    const editor = drey.editor(note);
    expect([...badges(editor), ...chips(editor)]).toEqual([]);
  });

  it.each([`---\n${LINE}\nnever closed`, ` ---\n${LINE}\n---`, `---\n---\n${LINE}\n---`])(
    'count below what is no frontmatter: %s',
    (note) => {
      expect(badges(drey.editor(note))).toHaveLength(2);
    },
  );

  it('are drawn anew when the text or the day changes', () => {
    const editor = drey.editor('- [ ] a 📅 2026-10-11');
    editor.dispatch({ changes: { from: 0, insert: `${LINE}\n` } });
    expect(badges(editor).map((badge) => badge.textContent)).toEqual(['Nov 25', 'High', 'Oct 11']);
    const source = drey.editor('- [ ] a 📅 2026-10-11', null, surface('cm-source'));
    vi.setSystemTime(new Date(2026, 9, 11, 0, 1));
    window.dispatchEvent(new Event('focus'));
    expect(badges(editor).at(-1)!.textContent).toBe('Today');
    expect(chips(source)).toEqual(['cm-task-due today: 📅 2026-10-11']);
    const later = drey.editor('- [ ] a 📅 2027-01-20');
    expect(badges(later)[0]!.textContent).toBe('Jan 20, 2027');
    vi.setSystemTime(new Date(2027, 0, 1, 0, 1));
    window.dispatchEvent(new Event('focus'));
    expect(badges(later)[0]!.textContent).toBe('Jan 20');
  });
});

describe('a click on a mark', () => {
  /** Presses at the 0-based `column` of the first line, and tells whether a picker opened. */
  function press(editor: EditorView, column: number, clientY = 30): boolean {
    const before = drey.picks.length;
    editor.contentDOM
      .querySelector('.cm-line')!
      .dispatchEvent(new MouseEvent('mousedown', { clientX: column * 10, clientY, bubbles: true, cancelable: true }));
    return drey.picks.length > before || menu().length > 0;
  }
  const source = (note = LINE): EditorView => drey.editor(note, null, surface('cm-source'));

  it('on a badge opens its picker at the badge, and the choice takes its place', () => {
    const editor = drey.editor(LINE);
    badges(editor)[0]!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(drey.picks[0]).toMatchObject({ value: '2026-11-25', anchor: { left: 0, top: 0, above: 0 } });
    drey.picks[0]!.onCommit('2026-12-24');
    expect(text(editor)).toBe('- [ ] Update 📅 2026-12-24 ⏫');
    expect([editor.hasFocus, caret(editor), badges(editor).length]).toEqual([true, 26, 0]);
  });

  it('on the last badge removes its mark with the gap before it', () => {
    const editor = drey.editor(LINE);
    badges(editor)[1]!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(menu().map((button) => button.textContent)).toEqual(['🔺 Highest', '⏫ High', '🔽 Low', 'Normal (remove priority)']);
    expect(document.activeElement).toBe(menu()[0]);
    expect(drey.held).toEqual([menu()[0]!.parentElement]);
    pick('Normal (remove priority)');
    expect(text(editor)).toBe('- [ ] Update 📅 2026-11-25');
    expect(menu()).toEqual([]);
  });

  it('does nothing on a badge of a note that cannot be changed', () => {
    badges(drey.editor(LINE, null, readOnly))[0]!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(drey.picks).toEqual([]);
  });

  it('on a raw mark opens its picker below it, over the whole width of the mark and no further', () => {
    const editor = source();
    expect(press(editor, 14)).toBe(true);
    expect(drey.picks[0]).toMatchObject({ value: '2026-11-25', anchor: { left: 130, top: 38, above: 20 } });
    drey.picks[0]!.onCommit(null);
    expect(text(editor)).toBe('- [ ] Update ⏫');
    expect(caret(editor)).toBe(13);

    const other = source();
    expect([press(other, 12.9), press(other, 26.5), press(other, 28.2), press(other, 14, 45)]).toEqual([false, false, false, false]);
    expect(press(other, 27.8)).toBe(true);
    pick('🔽 Low');
    expect(text(other)).toBe('- [ ] Update 📅 2026-11-25 🔽');
    expect(drey.picks).toHaveLength(1);
  });

  it('opens nothing on a mark in prose', () => {
    expect(press(source('Plain 📅 2026-11-25'), 8)).toBe(false);
  });

  it('closes the priority menu with Escape, a press beside it or another picker, and changes nothing', () => {
    const editor = source();
    const openMenu = (): void => void press(editor, 27.5);
    openMenu();
    menu()[1]!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(menu()).toHaveLength(4);
    menu()[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(menu()).toEqual([]);
    openMenu();
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(menu()).toEqual([]);
    openMenu();
    openMenu();
    expect(menu()).toHaveLength(4);
    press(editor, 14);
    expect(menu()).toEqual([]);
    expect(text(editor)).toBe(LINE);
  });
});

describe('the offers on a task line', () => {
  /** What is offered at the end of the text, and the note after taking the offer `label`. */
  async function offers(note: string, take?: string): Promise<{ labels: string[]; after: string; at: number }> {
    const editor = drey.editor(note, note.length, cm.langMarkdown.markdown());
    const context = new cm.autocomplete.CompletionContext(editor.state, note.length, true);
    const results = await Promise.all(
      editor.state.languageDataAt<CompletionSource>('autocomplete', note.length).map((source) => source(context)),
    );
    const result = results.find((candidate) => candidate?.filter === false);
    const option = result?.options.find((candidate) => candidate.label === take);
    (option?.apply as Exclude<Completion['apply'], string | undefined>)?.(editor, option!, result!.from, note.length);
    return {
      labels: result?.options.map(({ label, detail }) => (detail === undefined ? label : `${label} (${detail})`)) ?? [],
      after: text(editor),
      at: caret(editor),
    };
  }
  const DATES = ['📅 Today (2026-10-10)', '📅 Tomorrow (2026-10-11)', '📅 In a week (2026-10-17)', '📅 Pick a date… (calendar)'];
  const LEVELS = ['🔺 Highest', '⏫ High', '🔽 Low'];

  it.each([
    ['- [ ] fix due', DATES],
    ['- [ ] fix FÄLLIG', DATES],
    ['- [ ] a 📅 2026-10-09 due', [...DATES, 'Remove due date']],
    ['- [ ] a due: 2026-10-09 due', [...DATES, 'Remove due date']],
    ['- [ ] a ⏰ 2026-10-10 17:00 remind', ['⏰ In an hour (2026-10-10 13:00)', '⏰ Tomorrow (2026-10-11 09:00)', 'Remove reminder']],
    ['#task call prio', LEVELS],
    ['- [ ] a ⏫ priority', [...LEVELS, 'Normal (remove priority)']],
    ['- [ ] a overdue', []],
    ['- [ ] a due ', []],
    ['just due', []],
    ['---\n- [ ] due\n---\n- [ ] prio', LEVELS],
    ['---\n- [ ] due', DATES],
    ['```\n- [ ] due', []],
  ])('%s', async (note, labels) => {
    expect((await offers(note)).labels).toEqual(labels);
  });

  it.each([
    ['- [ ] fix due', '📅 Tomorrow', '- [ ] fix 📅 2026-10-11'],
    ['- [ ] a due: 2026-10-09 b due', '📅 In a week', '- [ ] a b 📅 2026-10-17'],
    ['- [ ] a 📅 2026-10-09 due', 'Remove due date', '- [ ] a'],
    ['- [ ] a 📅 2026-10-09 remind', '⏰ In an hour', '- [ ] a 📅 2026-10-09 ⏰ 2026-10-10 13:00'],
    ['- [ ] a ⏰ 2026-10-10 17:00 b remind', '⏰ Tomorrow', '- [ ] a b ⏰ 2026-10-11 09:00'],
    ['- [ ] a ⏰ 2026-10-10 17:00 remind', 'Remove reminder', '- [ ] a'],
    ['- [ ] a prio', '🔽 Low', '- [ ] a 🔽'],
    ['- [ ] a ⏫ b prio', '🔺 Highest', '- [ ] a b 🔺'],
    ['- [ ] a ⏫ prio', 'Normal (remove priority)', '- [ ] a'],
  ])('%s, then %s', async (note, label, after) => {
    expect(await offers(note, label)).toMatchObject({ after, at: after.length });
  });

  it('writes the picked date where the word stood, and only takes the word away when none is picked', async () => {
    const note = '- [ ] a due';
    await offers(note, '📅 Pick a date…');
    const editor = cm.view.EditorView.findFromDOM(document.querySelector<HTMLElement>('.cm-editor')!)!;
    expect(drey.picks[0]!.value).toBeNull();
    drey.picks[0]!.onCommit('2026-12-24');
    expect(text(editor)).toBe('- [ ] a 📅 2026-12-24');
    editor.dispatch({ changes: { from: 0, to: text(editor).length, insert: note } });
    drey.picks[0]!.onCommit(null);
    expect(text(editor)).toBe('- [ ] a ');
  });
});

describe('Ctrl+Enter', () => {
  const press = (editor: EditorView): boolean =>
    cm.view.runScopeHandlers(editor, new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }), 'editor');
  const toggled = (note: string, extra: Extension = []): string => {
    const editor = drey.editor(note, null, [extra, cm.state.EditorState.allowMultipleSelections.of(true)]);
    editor.dispatch({ selection: { anchor: 0, head: note.length } });
    press(editor);
    return text(editor);
  };

  it.each([
    ['- [ ] a', '- [x] a ✅ 2026-10-10'],
    ['- [X] a ✅ 2026-10-01 b', '- [ ] a b'],
    ['- [x] a done: 2026-10-01', '- [ ] a'],
    ['- [ ] a done: 2026-10-01', '- [x] a done: 2026-10-01'],
    ['- [ ] a ✅ 2026-10-01', '- [x] a ✅ 2026-10-01'],
    ['2) a', '2) [ ] a'],
    ['  prose #task', '- [ ]   prose #task'],
    ['one\n\n* two\n* [ ] three', '- [ ] one\n\n* [ ] two\n* [x] three ✅ 2026-10-10'],
    ['', ''],
  ])('%s', (before, after) => {
    expect(toggled(before)).toBe(after);
  });

  it('changes each line once, in one step, and leaves the caret in its word', () => {
    let steps = 0;
    const counted = cm.view.EditorView.updateListener.of(
      ({ transactions }) => void (steps += transactions.filter((tr) => tr.docChanged).length),
    );
    const editor = drey.editor('- [ ] abc\n- [ ] d', null, [cm.state.EditorState.allowMultipleSelections.of(true), counted]);
    editor.dispatch({
      selection: cm.state.EditorSelection.create([cm.state.EditorSelection.cursor(7), cm.state.EditorSelection.cursor(9)]),
    });
    expect(press(editor)).toBe(true);
    expect(text(editor)).toBe('- [x] abc ✅ 2026-10-10\n- [ ] d');
    expect([steps, editor.state.selection.ranges[0]!.head]).toEqual([1, 7]);
  });

  it('leaves the key alone on an empty line, and the reading view as it is', () => {
    expect(press(drey.editor('  '))).toBe(false);
    expect(toggled('- [ ] a', readOnly)).toBe('- [ ] a');
  });

  it('has a row in the Selection menu, for the editor that had the focus last', () => {
    expect(drey.menuRow).toMatchObject({ menu: 'selection', label: 'Toggle task done', hint: 'Ctrl Enter' });
    drey.menuRow.run();
    const [first, second] = [drey.editor('- a', 0), drey.editor('- b', null)];
    first.contentDOM.dispatchEvent(new FocusEvent('focus'));
    drey.menuRow.run();
    expect([text(first), text(second)]).toEqual(['- [ ] a', '- b']);
  });

  it('dates a box that a click of the editor ticked, and no other change', () => {
    const editor = drey.editor('- [ ] a\n- [ ] b');
    editor.dispatch({ changes: { from: 3, to: 4, insert: 'x' }, userEvent: 'input.toggleTask.click' });
    editor.dispatch({ changes: { from: text(editor).length - 4, to: text(editor).length - 3, insert: 'x' }, userEvent: 'input.type' });
    expect(text(editor)).toBe('- [x] a ✅ 2026-10-10\n- [x] b');
  });
});
