// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkChange, parseChange, type CodeReading, type ReadPage } from '../../../shared/architecture-change';
import type { ChangeReportCallbacks, ChangeReportView } from '../../../shared/cards';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the spec reads the real catalog; the card itself only gets `t` from its host
import { i18n } from '../../../shared/i18n';
import { createChangedPage, createChangeReport } from './change-report';

const PAGE = '# Saving\n\nOne class writes.\n\n1. You never write twice.\n';
const FACTS: CodeReading = {
  names: [
    { name: 'Saver', file: 'src/save/saver.ts', members: ['save'], users: ['src/app/editor.ts'] },
    { name: 'Editor', file: 'src/app/editor.ts', members: ['open'], users: [] },
  ],
  decisions: [{ id: 'ADR-0060', path: 'docs/adr/0060-x.md', status: 'Accepted' }],
  leftOut: [],
};
const ROWS = ['- decision: ADR-0060 replaced: the lock goes', '- gone: Saver.open', '- change: Saver.save: waits', '- new: Queue in src/save; decides: when; not: whether', '- edge: Saver -> Queue: later'];

const chapter = (rows: readonly string[], page = ''): string =>
  ['# Saves wait', '', '### Architecture change', '', '- verdict: changes', '- why: A save gives up.', '- asks: behaviour; false: "One class writes." in docs/a.md', ...rows, ...(page === '' ? [] : ['', '<!-- page: docs/a.md -->', '', '````markdown', page, '````']), '', '<!-- end of pages -->', ''].join('\n');
const viewOf = (text: string, code: CodeReading = FACTS, pageOf: ReadPage = () => PAGE): ChangeReportView => ({ key: 'p1', change: checkChange(parseChange(text), code, pageOf, ['docs/a.md']) });

function open(view: ChangeReportView, callbacks: ChangeReportCallbacks = {}) {
  const card = createChangeReport(view, { t: i18n.t.bind(i18n), icon: () => document.createElement('i') }, callbacks);
  document.body.append(card.element);
  const all = (selector: string): HTMLElement[] => [...card.element.querySelectorAll<HTMLElement>(selector)];
  const part = (id: string): string => all(`[data-part="${id}"] dd`)[0]?.textContent ?? '';
  const action = (id: string): HTMLElement => all(`[data-action="${id}"]`)[0]!;
  return { card, all, part, action, status: () => all('.cr-status')[0]!.textContent };
}

afterEach(() => document.body.replaceChildren());

const FITS = (...rows: readonly string[]): string => ['### Architecture change', '', '- verdict: fits', '- why: Only styles change.', ...rows, ''].join('\n');

describe('the report of a planned change', () => {
  it('has its parts in a fixed order, and says "Not checked" where nobody looked', () => {
    const { all, part } = open(viewOf(chapter(ROWS), { unread: 'there is no reader' }));
    expect(all('[data-part]').map((row) => row.dataset['part'])).toEqual(['why', 'new', 'changed', 'gone', 'affected', 'decisions', 'not_affected']);
    expect(part('new')).toContain('Queue decides when. It does not decide whether.');
    expect(part('decisions')).toBe('ADR-0060 would change: the lock goes');
    expect([part('affected'), part('not_affected')]).toEqual(['Not checked', 'Not checked']);
    expect(all('.cr-state')[0]!.textContent).toBe('Not checked against the code');
    expect(all('.cr-unread')[0]!.textContent).toBe('The code was not read: there is no reader');
  });

  it('names under Why the sentences that become false and those that are missing', () => {
    const text = chapter(['- asks: component; missing: "A queue decides when a save is tried again."', '- change: Saver.save: x']);
    const { all, part } = open(viewOf(text));
    expect(all('[data-part="why"] .cr-entry').map((one) => one.firstElementChild!.textContent)).toEqual([
      'A save gives up.',
      'No longer true: “One class writes.”',
      'True from then on: “A queue decides when a save is tried again.”',
    ]);
    expect(all('[data-part="why"] [title="docs/a.md"]')).toHaveLength(1);
    expect(part('why')).not.toContain('Not checked');
    const twice = open(viewOf(chapter(['- asks: behaviour; false: "Two classes write." in docs/a.md', '- change: Saver.save: x'])));
    expect(twice.all('[data-part="why"] .cr-finding')[0]!.textContent).toBe('docs/a.md does not say this as a whole sentence, word for word: Two classes write.');
  });

  it('never says that nobody is affected while that is not known', () => {
    const unread = open(viewOf(chapter(['- change: Saver: x']), { ...FACTS, leftOut: ['src/huge.ts'], names: [{ name: 'Saver', file: 'a.ts', members: [], users: [] }] }));
    expect(unread.part('affected')).toBe('Not all of the code was read. Left out: src/huge.ts');
    expect(unread.all('.cr-state.is-partly')).toHaveLength(1);
    expect(open(viewOf(chapter(['- change: Editor: x']))).part('affected')).toBe('Nobody besides what the plan names');
    expect(open(viewOf(chapter(['- change: Saver: x']))).part('affected')).toContain('Editor uses Saver');
  });

  it('names the calls nobody could place, and says of a caller that may mean another class only that', () => {
    const change = checkChange(parseChange(chapter(['- change: Editor.open: x'])), { ...FACTS, unsure: { open: [1, 2, 3, 4].map((line) => ({ file: 'src/a.ts', line, name: null })) } }, () => PAGE);
    expect(open({ key: 'p1', change }).part('affected')).toBe('4 calls of this name could not be traced and may mean what changes: src/a.ts:1, src/a.ts:2, src/a.ts:3, …');
    const may = { ...change, unsure: [], affected: [{ file: 'src/b.ts', names: ['Desk'], uses: 'open', may: true as const }] };
    expect(open({ key: 'p2', change: may }).part('affected')).toContain('Desk may use open');
  });

  it('says how many names of the page texts nobody found, and is not green then', () => {
    const { all } = open(viewOf(chapter(['- change: Saver.save: x'], '# Saving\n\n`SaveQueue` and `Saver.flushAll()`.')));
    expect([all('.cr-state.is-partly')[0]?.textContent, all('.cr-state.is-agrees').length]).toEqual(['2 names in the new page text were not found in the code', 0]);
  });

  it('puts a finding at the entry it is about, and one without a place on top', () => {
    const { all } = open(viewOf(chapter(['- change: Saver.open: x', '- new: Saver in src/save; decides: x', 'and more words', '', 'Stray words.'], '## Not there\n\nx')));
    const own = (selector: string): string[] => all(`${selector} .cr-finding`).map((one) => `${one.querySelector('[aria-label]')!.getAttribute('aria-label')}: ${one.textContent}`);
    expect(own('[data-part="changed"]')).toEqual(['Not found: open was not found among the public members of Saver.']);
    expect(own('[data-part="new"]')[0]).toBe('Contradiction: Saver is said to be new, but it is there already: src/save/saver.ts');
    expect(own('.cr-page')[0]).toContain('has no section "## Not there"');
    expect(all('.cr-findings')[0]!.textContent).toContain('Stray words.');
    expect(all('.cr-state')[0]!.textContent).toBe('2 contradictions');
  });

  it('is one line without actions when the plan fits', () => {
    const { card, all } = open(viewOf('### Architecture change\n\n- verdict: fits\n- why: Only styles change.\n'), { onConfirm: vi.fn() });
    expect(card.element.textContent).toBe('Fits the architecture. Only styles change.');
    expect(all('button')).toHaveLength(0);
  });

  it.each([
    ['a decision that would change', FITS('- decision: ADR-0060 replaced: the lock goes'), '.is-refused', 'would change'],
    ['a decision to be written', FITS('- decision: new: a server opens'), '.is-refused', 'Still to be written'],
    ['a line that says something goes', FITS('- gone: Saver'), '.is-refused', 'something changes'],
    ['a page', FITS('', '<!-- page: docs/a.md -->', '', '<!-- end of pages -->'), '.is-refused', 'something changes'],
    ['a decision nobody knows', FITS('- decision: ADR-0999 fits: x'), '.cr-state:not(.is-agrees)', 'ADR-0999'],
  ])('is the whole report when it says "fits" and has %s', (_, text, state, says) => {
    const { card, all } = open(viewOf(text), { onConfirm: vi.fn() });
    expect(all(state)).toHaveLength(1);
    expect(card.element.textContent).toContain(says);
    expect(card.element.textContent).not.toContain('Fits the architecture.');
    expect(all('[data-action]')).toHaveLength(3);
  });

  it('shows every finding of a plan that fits', () => {
    const view = viewOf(FITS('* why again', '', 'Stray words.'));
    const { card } = open({ ...view, change: { ...view.change, findings: [{ kind: 'unread_text', weight: 'noted', line: 9, names: { name: 'On a page' } }], pagesNotCompared: ['docs/a.md'], change: { ...view.change.change, pages: [{ page: 'docs/a.md', place: 'section', heading: '', text: '', line: 9 }] } } });
    expect(card.element.textContent).toMatch(/^Fits the architecture\..*On a page/);
  });
});

describe('its actions', () => {
  it('stay in their place, greyed with their reason, when they cannot be used', () => {
    const onConfirm = vi.fn();
    const { all, action, status } = open({ ...viewOf(chapter(ROWS)), closed: { confirm: 'The plan is written anew.' } }, { onConfirm });
    expect(all('[data-action]').map((one) => [one.dataset['action'], one.getAttribute('aria-disabled'), one.title])).toEqual([
      ['picture', 'true', 'Not possible here.'],
      ['sendBack', 'true', 'Not possible here.'],
      ['confirm', 'true', 'The plan is written anew.'],
    ]);
    action('confirm').click();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(status()).toBe('The plan is written anew.');
  });

  it('confirm anyway when something contradicts, and never a text that cannot be used', async () => {
    const onConfirm = vi.fn(() => Promise.reject(new Error('x')));
    const { action, status } = open(viewOf(chapter(['- new: Saver in src/save'])), { onConfirm });
    expect(action('confirm').textContent).toBe('Confirm anyway');
    action('confirm').click();
    expect(action('confirm').title).toBe('Wait until the last step is done.');
    await vi.waitFor(() => expect(status()).toBe('That did not go through. Try again.'));
    expect(onConfirm).toHaveBeenCalledWith('p1', true);
    expect(open(viewOf(chapter(['- move: Saver to b'])), { onConfirm }).action('confirm').title).toContain('Send it back');
  });

  it('send back with words, and show what was decided', async () => {
    const onSendBack = vi.fn();
    const view = viewOf(chapter(ROWS));
    const { card, all, action, status } = open(view, { onSendBack, onConfirm: vi.fn() });
    action('sendBack').click();
    const field = all('textarea')[0] as HTMLTextAreaElement;
    expect(document.activeElement).toBe(field);
    all('.cr-send .cr-button')[0]!.click();
    expect(status()).toBe('Write what should be different.');
    field.value = 'Leave the lock';
    card.update({ ...view, notAffected: ['Editor'] });
    expect(field.value).toBe('Leave the lock');
    all('.cr-send .cr-button')[0]!.click();
    await vi.waitFor(() => expect(onSendBack).toHaveBeenCalledWith('p1', 'Leave the lock'));
    card.update({ ...view, outcome: { kind: 'sent_back', by: 'Kim', at: '2026-12-25T10:05:00', words: 'Leave the lock' } });
    expect(status()).toBe('Sent back by Kim, 25 Dec 2026, 10:05Leave the lock');
    expect(all('[data-action]').map((one) => one.getAttribute('aria-disabled'))).toEqual(['true', 'true', 'true']);
    card.update({ ...view, key: 'p2' });
    expect([status(), field.value]).toEqual(['Waits for you.', '']);
  });
});

describe('its actions, one after the other', () => {
  const plan = viewOf(chapter(ROWS));
  const settled = (): Promise<void> => new Promise((done) => setTimeout(done));

  it('go through once: both rest until the next view', async () => {
    const [onConfirm, onSendBack, onShowPicture] = [vi.fn(), vi.fn(), vi.fn()];
    const { card, all, action, status } = open(plan, { onConfirm, onSendBack, onShowPicture });
    action('sendBack').click();
    (all('textarea')[0] as HTMLTextAreaElement).value = 'No';
    action('confirm').click();
    await settled();
    expect(status()).toBe('Passed on. The answer is not here yet.');
    action('picture').click();
    await settled();
    action('confirm').click();
    all('.cr-send .cr-button')[0]!.click();
    await settled();
    expect([onConfirm.mock.calls, onSendBack.mock.calls, onShowPicture.mock.calls]).toEqual([[['p1', false]], [], [['p1']]]);
    card.update(plan);
    action('confirm').click();
    await settled();
    expect(onConfirm).toHaveBeenCalledTimes(2);
  });

  it('are free again when the next view came while they ran', async () => {
    const { card, action, status } = open(plan, { onConfirm: () => card.update(plan) });
    action('confirm').click();
    await settled();
    expect([action('confirm').getAttribute('aria-disabled'), status()]).toEqual(['false', 'Waits for you.']);
  });

  it('are told which report was on screen, and forget a late answer to the one before', async () => {
    let answer: (isDone: boolean) => void = () => undefined;
    const onConfirm = vi.fn(() => new Promise<boolean>((done) => (answer = done)));
    const { card, action, status } = open(plan, { onConfirm });
    action('confirm').click();
    await settled();
    const late = answer;
    card.update({ ...plan, key: 'p2' });
    action('confirm').click();
    await settled();
    expect(onConfirm.mock.calls).toEqual([['p1', false], ['p2', false]]);
    late(false);
    await settled();
    expect([action('confirm').getAttribute('aria-disabled'), status()]).toEqual(['true', 'Waits for you.']);
  });

  it('propose to confirm only what was checked in full', () => {
    const isProposed = (code: CodeReading, row: string): boolean => open(viewOf(chapter([row]), code), { onConfirm: vi.fn() }).action('confirm').classList.contains('is-primary');
    expect(isProposed(FACTS, '- change: Saver: x')).toBe(true);
    expect([isProposed({ ...FACTS, leftOut: ['a.ts'] }, '- change: Saver: x'), isProposed({ unread: 'x' }, '- change: Saver: x'), isProposed(FACTS, '- change: Nobody: x')]).toEqual([false, false, false]);
  });
});

describe('another view of the same report', () => {
  it('leaves the focus where it is, also on a page that is drawn again', () => {
    const view = viewOf(chapter(ROWS, '# Saving\n\nTwo classes write.'));
    const { card, all, action } = open(view, { onSendBack: vi.fn() });
    all('.cr-fold')[0]!.click();
    action('sendBack').click();
    const field = all('textarea')[0] as HTMLTextAreaElement;
    const lost = vi.fn();
    field.addEventListener('blur', lost);
    card.update({ ...view });
    card.update({ ...view, notAffected: ['Editor'] });
    expect([document.activeElement, lost.mock.calls.length]).toEqual([field, 0]);
    all('.cr-seg-part')[1]!.focus();
    card.update({ ...view, notAffected: ['Saver'] });
    expect(document.activeElement).toBe(all('.cr-seg-part')[1]);
    expect(card.element.contains(document.activeElement)).toBe(true);
  });
});

describe('a changed page', () => {
  it('opens with its changes, and Final shows no trace of them', () => {
    const { all } = open(viewOf(chapter([], '# Saving\n\nOne class writes, `Queue` waits.\n\n4. You ~~never~~ write twice.')));
    expect(all('.cr-text ins')).toHaveLength(0);
    all('.cr-fold')[0]!.click();
    expect(all('.cr-text ins').map((one) => one.textContent).join('|')).toContain('Queue');
    expect(all('.cr-written figcaption').map((one) => one.textContent)).toEqual(['The words stay, only signs change. In the file:']);
    expect(all('.cr-line').map((one) => one.textContent)).toEqual(['\u22121. You never write twice.', '+4. You ~~never~~ write twice.']);
    all('.cr-seg-part')[1]!.click();
    expect(all('.cr-text')[0]!.classList.contains('is-final')).toBe(true);
    // What the page strikes out itself is no trace of the change: it stays struck.
    expect(all('.cr-text s').map((one) => one.textContent)).toEqual(['never']);
    expect(all('.cr-seg-part').map((one) => one.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
  });

  it('is where a name of the report leads', () => {
    const { all } = open(viewOf(chapter(['- change: Saver: x'], '# Saving\n\n`Saver` writes.')));
    all('[data-part="changed"] .cr-name')[0]!.click();
    expect(all('.is-target')[0]!.textContent).toContain('Saver writes.');
  });
});

describe('a report whose pages stand beside it', () => {
  it('lists none, hands over the names that were clicked, and still says what speaks against a page', () => {
    const onShowPlace = vi.fn();
    const { all, part } = open(viewOf(chapter(['- change: Saver.save: waits'], '# Saving\n\n`Saver` writes.'), FACTS, () => null), { onShowPlace });
    expect(all('.cr-page, .cr-actions')).toHaveLength(0);
    expect(all('.cr-finding').some((one) => one.textContent!.includes('docs/a.md'))).toBe(true);
    all('[data-part="changed"] .cr-name')[0]!.click();
    expect(onShowPlace).toHaveBeenLastCalledWith(['Saver.save', 'save', 'Saver']);
    expect(part('affected')).toContain('Editor');
    all('[data-part="affected"] .cr-name')[0]!.click();
    expect(onShowPlace).toHaveBeenLastCalledWith(['Editor']);
  });

  it('has each finding on top with its line, marks the name that is wrong, and opens files and functions', () => {
    const calls = { onShowPlace: vi.fn(), onShowLine: vi.fn(), onOpenFile: vi.fn(), onShowFunction: vi.fn() };
    const view = viewOf(chapter(['- change: Saver.open: x', '- change: Saver.save: waits', '- decision: ADR-0060 fits: x']), { ...FACTS, leftOut: ['a.ts', 'b.ts'] });
    const { all, part } = open({ ...view, notAffected: ['Clock'], inPicture: 3, alsoServes: [{ id: 'print', name: 'Print it' }] }, calls);
    expect(all('.cr-state')[0]!.textContent).toBe('1 point does not fit the code');
    expect(all('.cr-findings')).toHaveLength(1);
    expect(all('.cr-wrong').map((one) => one.textContent)).toEqual(['Saver.open']);
    expect(part('not_affected')).toBe('1 of 3 components in this picture: Clock');
    expect(part('affected')).toContain('The same interfaces serve: Print it2 files of the project were not read in full, so something can be missing here.');
    all('.cr-finding .cr-link')[0]!.click();
    all('[data-part="affected"] .cr-link')[0]!.click();
    all('[data-part="affected"] .cr-name')[0]!.click();
    all('[data-part="decisions"] .cr-name')[0]!.click();
    expect([calls.onShowLine.mock.calls, calls.onShowFunction.mock.calls, calls.onOpenFile.mock.calls]).toEqual([[[8]], [['print']], [['src/app/editor.ts', 'Editor'], ['docs/adr/0060-x.md', 'ADR-0060']]]);
  });

  it('gives the page on its own, which goes to a name and keeps the choice between Changes and Final', () => {
    const page = viewOf(chapter(['- change: Saver: x'], '# Saving\n\nOne class writes.\n\n`Saver` waits.')).change.pages[0]!;
    const deps = { t: i18n.t.bind(i18n), icon: () => document.createElement('i') };
    const one = createChangedPage({ page, isPlanned: true }, deps);
    document.body.append(one.element);
    expect([one.goTo(['Nobody']), one.goTo(['Saver'])]).toEqual([false, true]);
    expect(one.element.querySelector('.is-target')!.textContent).toContain('waits');
    one.element.querySelectorAll<HTMLElement>('.cr-seg-part')[1]!.click();
    expect(one.isFinal).toBe(true);
    const next = createChangedPage({ page, isPlanned: true, isFinal: true }, deps);
    expect(next.element.querySelector('.cr-text')!.classList.contains('is-final')).toBe(true);
  });
});

describe('words a model wrote', () => {
  it('stay words: no markup, no link that leads away, no picture that loads', () => {
    const bad = '<img src="https://x.example/a.png" onerror="alert(1)"><script>alert(1)</script>';
    const page = `# Saving\n\n${bad}\n\n[go](javascript:alert(1)) [out](https://x.example) ![pic](https://x.example/p.png) text ${bad}\n\n\`\`\`mermaid\n${bad}\n\`\`\``;
    const view = viewOf(chapter([`- change: Saver: ${bad}`, `- new: Queue in src/save; decides: ${bad}`], page).replace('A save gives up.', bad));
    const { card, all } = open({ ...view, notAffected: [bad], closed: { confirm: bad }, outcome: { kind: 'confirmed', by: bad, at: bad } }, { onConfirm: vi.fn() });
    all('.cr-fold')[0]!.click();
    expect(card.element.querySelectorAll('a, img, script, iframe, object, [src], [href], [onerror]')).toHaveLength(0);
    expect(all('[data-part="why"] .cr-entry')[0]!.textContent).toBe(bad);
    expect(all('.cr-text')[0]!.textContent).toContain('https://x.example/p.png');
  });

  it('show a sign that turns the text around', () => {
    expect(open(viewOf(chapter(['- change: Saver: a\u202eb']))).part('changed')).toContain('a[U+202E]b');
    const sign = '\u202e';
    const page = `# Saving\n\n## A ${sign} b\n\nIt is ${sign}never \`a${sign}\` so.\n\n\`\`\`\na ${sign} b\nc\n\`\`\`\n\n\`\`\`mermaid\ngraph ${sign}\n\`\`\``;
    const { card, all } = open({ ...viewOf(chapter([], page), FACTS, () => PAGE), closed: { confirm: sign }, outcome: { kind: 'confirmed', by: sign, at: sign } }, { onConfirm: vi.fn() });
    all('.cr-fold')[0]!.click();
    expect(all('.cr-text')[0]!.textContent).toContain('It is [U+202E]never a[U+202E] so.');
    expect(all('.cr-text pre').map((one) => one.textContent)).toEqual(['a [U+202E] b\nc\n', 'graph [U+202E]\n']);
    expect(card.element.outerHTML).not.toContain(sign);
  });
});
