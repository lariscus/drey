// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkChange, parseChange, type CodeReading, type ReadPage } from '../../../shared/architecture-change';
import type { ChangeReportCallbacks, ChangeReportView } from '../../../shared/cards';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the spec reads the real catalog; the card itself only gets `t` from its host
import { i18n } from '../../../shared/i18n';
import { createChangeReport } from './change-report';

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
  ['# Saves wait', '', '### Architecture change', '', '- verdict: changes', '- why: A save gives up.', ...rows, ...(page === '' ? [] : ['', '<!-- page: docs/a.md -->', '', '````markdown', page, '````']), '', '<!-- end of pages -->', ''].join('\n');
const viewOf = (text: string, code: CodeReading = FACTS, pageOf: ReadPage = () => PAGE): ChangeReportView => ({ key: 'p1', change: checkChange(parseChange(text), code, pageOf) });

function open(view: ChangeReportView, callbacks: ChangeReportCallbacks = {}) {
  const card = createChangeReport(view, { t: i18n.t.bind(i18n), icon: () => document.createElement('i') }, callbacks);
  document.body.append(card.element);
  const all = (selector: string): HTMLElement[] => [...card.element.querySelectorAll<HTMLElement>(selector)];
  const part = (id: string): string => all(`[data-part="${id}"] dd`)[0]?.textContent ?? '';
  const action = (id: string): HTMLElement => all(`[data-action="${id}"]`)[0]!;
  return { card, all, part, action, status: () => all('.cr-status')[0]!.textContent };
}

afterEach(() => document.body.replaceChildren());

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

  it('never says that nobody is affected while that is not known', () => {
    const unread = open(viewOf(chapter(['- change: Saver: x']), { ...FACTS, leftOut: ['src/huge.ts'], names: [{ name: 'Saver', file: 'a.ts', members: [], users: [] }] }));
    expect(unread.part('affected')).toBe('Not all of the code was read. Left out: src/huge.ts');
    expect(unread.all('.cr-state.is-partly')).toHaveLength(1);
    expect(open(viewOf(chapter(['- change: Editor: x']))).part('affected')).toBe('Nobody besides what the plan names');
    expect(open(viewOf(chapter(['- change: Saver: x']))).part('affected')).toContain('Editor uses Saver');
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
    expect(onConfirm).toHaveBeenCalledWith(true);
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
    await vi.waitFor(() => expect(onSendBack).toHaveBeenCalledWith('Leave the lock'));
    card.update({ ...view, outcome: { kind: 'sent_back', by: 'Kim', at: '2026-12-25T10:05:00', words: 'Leave the lock' } });
    expect(status()).toBe('Sent back by Kim, 25 Dec 2026, 10:05Leave the lock');
    expect(all('[data-action]').map((one) => one.getAttribute('aria-disabled'))).toEqual(['true', 'true', 'true']);
    card.update({ ...view, key: 'p2' });
    expect([status(), field.value]).toEqual(['Waits for you.', '']);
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

describe('words a model wrote', () => {
  it('stay words: no markup, no link that leads away, no picture that loads', () => {
    const bad = '<img src="https://x.example/a.png" onerror="alert(1)"><script>alert(1)</script>';
    const page = `# Saving\n\n${bad}\n\n[go](javascript:alert(1)) [out](https://x.example) ![pic](https://x.example/p.png) text ${bad}\n\n\`\`\`mermaid\n${bad}\n\`\`\``;
    const view = viewOf(chapter([`- change: Saver: ${bad}`, `- new: Queue in src/save; decides: ${bad}`], page).replace('A save gives up.', bad));
    const { card, all } = open({ ...view, notAffected: [bad], closed: { confirm: bad }, outcome: { kind: 'confirmed', by: bad, at: bad } }, { onConfirm: vi.fn() });
    all('.cr-fold')[0]!.click();
    expect(card.element.querySelectorAll('a, img, script, iframe, object, [src], [href], [onerror]')).toHaveLength(0);
    expect(all('[data-part="why"] dd')[0]!.textContent).toBe(bad);
    expect(all('.cr-text')[0]!.textContent).toContain('https://x.example/p.png');
  });

  it('show a sign that turns the text around', () => {
    expect(open(viewOf(chapter(['- change: Saver: a\u202eb']))).part('changed')).toContain('a[U+202E]b');
  });
});
