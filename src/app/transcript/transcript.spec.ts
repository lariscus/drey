import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TranscriptEntry } from '../../../shared/plugin-api/renderer';
import { i18n } from '../../../shared/i18n';
import { createTranscript, type TranscriptDeps } from './transcript';
import { renderTranscriptMarkdown } from './transcript-markdown';

const deps: TranscriptDeps = {
  highlight: () => Promise.resolve(null),
  t: (key, params) => i18n.t(key, params),
  formatDayDate: (date, now) => i18n.formatDayDate(date, now),
  formatTime: (date) => i18n.formatTime(date),
  icon: () => document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
};

const md = (text: string): HTMLElement => renderTranscriptMarkdown(deps, text);

describe('a step that showed the model pictures', () => {
  it('has them under its row, folded or not, and drops one that cannot be shown any more', () => {
    const view = createTranscript(deps);
    const tool = { name: 'Looked at', state: 'done' as const, detail: 'x', pictures: [{ src: 'drey-asset://v/looked/1/a.png', alt: 'a.png' }, { src: 'drey-asset://v/looked/2/a.png', alt: 'a.png' }] };
    view.update([{ kind: 'tool', key: 't', tool }]);
    const shown = [...view.element.querySelectorAll<HTMLImageElement>('img.tx-shown-picture')];
    expect(shown.map((img) => [img.getAttribute('src'), img.alt, img.closest('details')])).toEqual(tool.pictures.map(({ src, alt }) => [src, alt, null]));
    shown[0]!.dispatchEvent(new Event('error'));
    expect(view.element.querySelectorAll('img')).toHaveLength(1);
  });
});

describe('renderTranscriptMarkdown', () => {
  it('writes out what cannot be seen in a code block, and Copy takes what it shows', () => {
    const writeText = vi.fn((_text: string) => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const block = md('```sh\necho a\u202eb\u200b\n\techo c\n```');
    const shown = 'echo a\\u202eb\\u200b\n\techo c';
    expect(block.querySelector('.tx-pre')!.textContent).toBe(shown);
    block.querySelector<HTMLButtonElement>('.tx-codeblock-head button')!.click();
    vi.unstubAllGlobals();
    expect(writeText).toHaveBeenCalledWith(shown);
  });

  it('colours a bracketed span, in a paragraph and a table cell (req-432)', () => {
    const node = md('Run [failed **twice**]{.red}, [kept]{.pink}.\n\n| Phase | Outcome |\n|---|---|\n| build | [failed]{.red} |');
    const red = node.querySelector('p .md-color-red') as HTMLElement;
    expect(red.textContent).toBe('failed twice');
    expect(red.querySelector('strong')?.textContent).toBe('twice');
    expect(node.querySelector('p')?.textContent).toBe('Run failed twice, kept.');
    expect(node.querySelector('td .md-color-red')?.textContent).toBe('failed');
  });

  it('builds paragraphs, lists, headings and code blocks as nodes', () => {
    const node = md('## Plan\n\nFirst line\nsecond\n\n- one\n- two\n\n1. a\n\n```ts\nconst x = 1;\n```');
    expect(node.querySelector('.tx-h2')?.textContent).toBe('Plan');
    expect(node.querySelector('p')?.childNodes.length).toBe(3);
    expect(node.querySelectorAll('ul li')).toHaveLength(2);
    expect(node.querySelectorAll('ol li')).toHaveLength(1);
    expect(node.querySelector('pre')?.textContent).toBe('const x = 1;');
  });

  it("draws Pia's recap as its lead and a list right under it (req-554, the memory-card board)", () => {
    const node = md('While you were away:\n- “Export” is done. (T-0042)\n- Gone. (T-0099)');
    expect(node.querySelector('p')?.textContent).toBe('While you were away:');
    expect(Array.from(node.querySelectorAll('ul li')).map((li) => li.textContent)).toEqual(['“Export” is done. (T-0042)', 'Gone. (T-0099)']);
  });

  it('builds a table right after a paragraph line, inline formatting in its cells', () => {
    const node = md('Decisions (the main ones)\n| Decision | Reason |\n|---|---|\n| reuse `reorder` | **no** main changes |\n| pure helpers | a gate |');
    expect(node.querySelector('p')?.textContent).toBe('Decisions (the main ones)');
    expect([...node.querySelectorAll('th')].map((th) => th.textContent)).toEqual(['Decision', 'Reason']);
    expect(node.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(node.querySelector('td code')?.textContent).toBe('reorder');
    expect(node.querySelector('td strong')?.textContent).toBe('no');
  });

  it("colours a fence with the host's highlighter, aliases included, and diffs per line", async () => {
    const asked: string[] = [];
    const node = renderTranscriptMarkdown(
      {
        ...deps,
        highlight: (code, lang) => {
          asked.push(lang);
          return Promise.resolve([{ text: code, className: 'tok-keyword' }]);
        },
      },
      '```ts\nconst x = 1;\n```\n\n```ps1\nGet-Item .\n```\n\n```diff\n@@ a\n+new\n-old\n```',
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(asked).toEqual(['ts', 'powershell']);
    expect(node.querySelector('pre span.tok-keyword')?.textContent).toBe('const x = 1;');
    expect([...node.querySelectorAll('.tx-codeblock-lang')].map((n) => n.textContent)).toEqual(['ts', 'ps1', 'diff']);
    expect([...node.querySelectorAll('pre span[class^="tx-diff"]')].map((n) => n.className)).toEqual(['tx-diff-hunk', 'tx-diff-add', 'tx-diff-del']);
  });

  it('takes the indent of a fence inside a list item off its code lines', () => {
    expect(md('1. Wire it:\n   ```ts\n   if (a) {\n     b();\n   }\n   ```').querySelector('pre')?.textContent).toBe('if (a) {\n  b();\n}');
  });

  it('never interprets HTML in model text', () => {
    const node = md('<img src=x onerror=alert(1)>');
    expect(node.querySelector('img')).toBeNull();
    expect(node.textContent).toBe('<img src=x onerror=alert(1)>');
  });

  it('keeps numbered items split by blank lines one list, numbered on (D-206)', () => {
    const node = md('Findings:\n\n1. **First**: one\n\n2. **Second**: two\n\n3. Third\n\nDone.');
    expect(node.querySelectorAll('ol')).toHaveLength(1);
    expect([...node.querySelectorAll('ol > li')].map((li) => li.textContent)).toEqual(['First: one', 'Second: two', 'Third']);
    expect(node.querySelector('ol')?.hasAttribute('start')).toBe(false);
    expect([...node.querySelectorAll('p')].map((p) => p.textContent)).toEqual(['Findings:', 'Done.']);
  });

  it('starts a list at its first number, and a blank line before other text still ends it (D-206)', () => {
    const node = md('4. four\n5. five\n\nBetween\n\n- a\n\n- b\n\n1. new');
    const lists = [...node.querySelectorAll('ol, ul')];
    expect(lists.map((l) => l.tagName)).toEqual(['OL', 'UL', 'OL']);
    expect((lists[0] as HTMLOListElement).start).toBe(4);
    expect(lists[1]?.querySelectorAll('li')).toHaveLength(2);
    expect(lists[2]?.hasAttribute('start')).toBe(false);
  });

  it("runs plain text through a host's inline grammar, code stays code", () => {
    const node = renderTranscriptMarkdown({ ...deps, inline: (text) => [Object.assign(document.createElement('a'), { textContent: text })] }, 'see `x` here');
    expect([...node.querySelectorAll('a')].map((a) => a.textContent)).toEqual(['see ', ' here']);
    expect(node.querySelector('code')?.textContent).toBe('x');
  });
});

/** Opens a fold the way the reader does: a click on its head. */
const openFold = (fold: HTMLDetailsElement): void => {
  (fold.querySelector(':scope > summary') as HTMLElement).click();
};

const tool = (key: string, state: 'done' | 'running' | 'failed' = 'done'): TranscriptEntry => ({
  kind: 'tool',
  key,
  tool: { name: 'Read', state, time: '09:12', target: 'src/a.ts', ...(state === 'running' ? { startedAt: Date.now() - 42_000 } : { result: '42 lines' }) },
});

describe('createTranscript', () => {
  it('draws words that are no Markdown as they stand', () => {
    const view = createTranscript(deps);
    view.update([{ kind: 'reply', key: 'r', markdown: '- [a](https://a.example) `b` **c**', plain: true }]);
    expect(view.element.querySelector('.tx-reply')!.innerHTML).toBe('<p>- [a](https://a.example) `b` **c**</p>');
  });

  it('is a select-all scope: focusable by click, so Ctrl+A selects its text and not the window (D-207)', () => {
    const view = createTranscript(deps);
    expect(view.element.querySelector('.tx')?.hasAttribute('data-select-scope')).toBe(true);
    expect(view.element.querySelector('.tx')?.getAttribute('tabindex')).toBe('-1');
    view.dispose();
  });

  it('an error row is a headline over its text, so the two stack (req-465)', () => {
    const view = createTranscript(deps);
    view.update([{ kind: 'error', key: 'e', label: 'Mission Control could not answer', text: 'No tickets vault is configured yet.' }]);
    const row = view.element.querySelector('.tx-error');
    expect([...(row?.children ?? [])].map((c) => c.className)).toEqual(['tx-error-label', 'tx-error-text']);
    expect(row?.querySelector('.tx-error-label')?.textContent).toBe('Mission Control could not answer');
    expect(row?.querySelector('.tx-error-text')?.textContent).toBe('No tickets vault is configured yet.');
  });

  it('draws a tool row as time · dot · icon · name · target — result, and the failed state', () => {
    const view = createTranscript(deps);
    view.update([tool('a'), { kind: 'tool', key: 'b', tool: { name: 'Edit', state: 'failed', glyph: 'edit', target: 'x.ts', result: 'no match', changes: { added: 4, removed: 1 } } }]);
    const [row, failed] = [...view.element.querySelectorAll('.tx-step')];
    expect(row?.getAttribute('data-state')).toBe('done');
    expect([...(row?.children ?? [])].map((c) => c.className)).toEqual(['tx-time', 'tx-dot', 'tx-step-icon', 'tx-said', 'tx-outcome']);
    // One run of words, so that a line breaks between two of them.
    expect(row?.querySelector('.tx-said')?.innerHTML).toMatch(/^<span class="tx-tool">.*<\/span> <span class="tx-target"/);
    expect(row?.querySelector('.tx-outcome')?.textContent).toBe('42 lines');
    expect(failed?.querySelector('.tx-tool')?.textContent).toBe('✎ Edit');
    expect(failed?.querySelector('.tx-changes')?.textContent).toBe('+4 −1');
    expect(failed?.querySelector('.tx-outcome')?.textContent).toBe('failed: no match');
  });

  it('draws a locked row with the lock for its dot, named for a reader, and the reason without "failed" (req-819)', () => {
    const view = createTranscript(deps);
    view.update([{ kind: 'tool', key: 'l', tool: { name: 'vault_read', state: 'locked', target: 'journal/j.md', result: '"journal/" in "Notes" is not released' } }]);
    const row = view.element.querySelector('.tx-step');
    expect(row?.getAttribute('data-state')).toBe('locked');
    const lock = row?.querySelector('.tx-dot.tx-lock');
    expect(lock?.getAttribute('aria-label')).toBe('Not allowed');
    expect(lock?.getAttribute('title')).toBe('Not allowed');
    expect(row?.querySelector('.tx-outcome')?.textContent).toBe('"journal/" in "Notes" is not released');
  });

  it('a row with an action is a control that runs the newest action on click and Enter; a row without one stays plain (D-153)', () => {
    const view = createTranscript(deps);
    const first = vi.fn();
    const second = vi.fn();
    const rows = (run: () => void): TranscriptEntry[] => [
      { kind: 'tool', key: 'open', tool: { name: 'Paul started planning', state: 'done', icon: 'play', target: 'T-0002' }, action: { id: 'open', label: 'Open T-0002', run } },
      { kind: 'tool', key: 'plain', tool: { name: 'The breaker tripped on Ralf', state: 'done' } },
    ];
    view.update(rows(first));
    view.update(rows(second));
    const [link, plain] = [...view.element.querySelectorAll<HTMLElement>('.tx-step')];
    expect(link?.classList.contains('tx-step-link')).toBe(true);
    expect(link?.getAttribute('role')).toBe('button');
    expect(link?.getAttribute('aria-label')).toBe('Open T-0002');
    expect(link?.tabIndex).toBe(0);
    link?.click();
    link?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(2);
    expect(plain?.classList.contains('tx-step-link')).toBe(false);
    expect(plain?.hasAttribute('role')).toBe(false);
  });

  it('ticks a running call with its clock', () => {
    const view = createTranscript(deps);
    view.update([tool('a', 'running')]);
    expect(view.element.querySelector('.tx-running')?.textContent).toMatch(/^running · 0:4\d$/);
    view.dispose();
  });

  it('folds thinking with a one-line preview, its body rendered like a reply', () => {
    const view = createTranscript(deps);
    view.update([{ kind: 'thinking', key: 't', text: 'The helper:\n\n```ts\nexport const a = 1;\n```' }]);
    const think = view.element.querySelector('details.tx-think') as HTMLDetailsElement;
    expect(think.open).toBe(false);
    expect(think.querySelector('.tx-think-label')?.textContent).toBe('Thinking');
    expect(think.querySelector('.tx-think-preview')?.textContent).toBe('The helper: ```ts export const a = 1; ```');
    openFold(think);
    expect(think.querySelector('.tx-think-body pre')?.textContent).toBe('export const a = 1;');
  });

  it('holds no body of a closed fold in the page, so a copy across it carries no empty markers (D-206)', async () => {
    // The stream look draws each fold as its own (the chat look folds them into the turn's line, req-848).
    const view = createTranscript(deps);
    view.update([
      { kind: 'thinking', key: 't', text: 'Findings:\n\n1. **One**: a\n\n```ts\nconst a = 1;\n```' },
      { kind: 'tool', key: 'c', tool: { name: 'Commented', state: 'done', target: 'concepts/chestnut.md', detail: '{"quote":"x"}\n\nOpened thread' } },
      { kind: 'fold', key: 'f', label: '2 tool calls', entries: [tool('f.0'), tool('f.1')] },
      { kind: 'details', key: 'd', label: 'Request', text: 'POST /chat' },
      { kind: 'reply', key: 'r', markdown: 'Seven comments.' },
    ]);
    const folds = [...view.element.querySelectorAll<HTMLDetailsElement>('.tx-column > details')];
    expect(folds.map((f) => f.className)).toEqual(['tx-think', 'tx-step-fold', 'tx-group', 'tx-diag']);
    for (const fold of folds) {
      expect([...fold.children].map((c) => c.tagName)).toEqual(['SUMMARY']);
    }
    expect(view.element.querySelectorAll('li, pre, code, .tx-step-detail')).toHaveLength(0);
    const [think, step, group, diag] = folds as [HTMLDetailsElement, HTMLDetailsElement, HTMLDetailsElement, HTMLDetailsElement];
    openFold(think);
    openFold(step);
    openFold(group);
    openFold(diag);
    expect(think.querySelector('li')?.textContent).toBe('One: a');
    expect(think.querySelector('pre')?.textContent).toBe('const a = 1;');
    expect(step.querySelector('.tx-step-detail')?.textContent).toBe('{"quote":"x"}\n\nOpened thread');
    expect(group.querySelectorAll('.tx-group-body .tx-step')).toHaveLength(2);
    expect(diag.querySelector('.tx-diag-body')?.textContent).toBe('POST /chat');
    // Closed again (the click, or the host setting `open`): the body leaves the page once the fold says so.
    think.open = false;
    think.dispatchEvent(new Event('toggle'));
    expect(think.querySelector('.tx-think-body')).toBeNull();
    openFold(think);
    expect(think.querySelector('li')?.textContent).toBe('One: a');
  });

  it('starts the clock of a running call in a closed group when the group opens (D-206)', async () => {
    vi.useFakeTimers();
    try {
      const view = createTranscript(deps);
      view.update([{ kind: 'fold', key: 'f', label: '1 tool call', entries: [tool('f.0', 'running')] }]);
      const group = view.element.querySelector('details.tx-group') as HTMLDetailsElement;
      openFold(group);
      group.dispatchEvent(new Event('toggle'));
      await Promise.resolve();
      vi.advanceTimersByTime(5_000);
      expect(group.querySelector('.tx-running')?.textContent).toBe('running · 0:47');
      view.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('fills a closed live thought, and shows the newest text when it is opened (D-206)', () => {
    const view = createTranscript(deps);
    view.update([{ kind: 'thinking', key: 't', text: 'First', live: true }]);
    view.update([{ kind: 'thinking', key: 't', text: 'First and more', live: true }]);
    const think = view.element.querySelector('details.tx-think') as HTMLDetailsElement;
    expect(think.querySelector('.tx-think-body')).toBeNull();
    openFold(think);
    expect(think.querySelector('.tx-think-body')?.textContent).toBe('First and more');
  });

  it('updates a growing thought in place, so its fold survives the stream (D-109)', () => {
    const view = createTranscript(deps);
    view.update([{ kind: 'thinking', key: 't', text: 'First', live: true }]);
    const think = view.element.querySelector('details.tx-think') as HTMLDetailsElement;
    (think.querySelector('summary') as HTMLElement).click();
    expect(think.open).toBe(true);
    view.update([{ kind: 'thinking', key: 't', text: 'First and then more', live: true }]);
    expect(view.element.querySelector('details.tx-think')).toBe(think);
    expect(think.open).toBe(true);
    expect(think.querySelector('.tx-think-body')?.textContent).toBe('First and then more');
  });

  it('keeps unchanged nodes, and remembers a fold the reader opened when it is rebuilt', () => {
    const view = createTranscript(deps);
    const fold = (label: string): TranscriptEntry => ({ kind: 'fold', key: 'f', label, entries: [tool('f.0'), tool('f.1')] });
    view.update([fold('2 tool calls'), { kind: 'reply', key: 'r', markdown: 'Hi' }]);
    const reply = view.element.querySelector('.tx-reply');
    const group = view.element.querySelector('details.tx-group') as HTMLDetailsElement;
    (group.querySelector('summary') as HTMLElement).click();
    view.update([fold('3 tool calls'), { kind: 'reply', key: 'r', markdown: 'Hi' }]);
    expect(view.element.querySelector('.tx-reply')).toBe(reply);
    const rebuilt = view.element.querySelector('details.tx-group') as HTMLDetailsElement;
    expect(rebuilt).not.toBe(group);
    expect(rebuilt.open).toBe(true);
    expect(rebuilt.querySelectorAll('.tx-group-body .tx-step')).toHaveLength(2);
  });

  it('shows the empty line until the list brings something', () => {
    const view = createTranscript(deps, { emptyText: 'Nothing yet.' });
    view.update([]);
    expect(view.element.querySelector('.tx-empty')?.textContent).toBe('Nothing yet.');
    view.update([{ kind: 'reply', key: 'r', markdown: 'Hi' }]);
    expect(view.element.querySelector('.tx-empty')).toBeNull();
  });

  it('draws the end of a turn as a rule, paused muted', () => {
    const view = createTranscript(deps);
    view.update([{ kind: 'turn-end', key: 'e', label: '⏸ Paused', tone: 'paused', markdown: 'interrupted' }]);
    expect(view.element.querySelector('.tx-result-chip.tx-result-paused')?.textContent).toBe('⏸ Paused');
    expect(view.element.querySelector('.tx-result .tx-reply')?.textContent).toBe('interrupted');
  });

  it('calls the newest callback of a kept node', () => {
    const view = createTranscript(deps);
    const first = vi.fn();
    const second = vi.fn();
    const entry = (run: () => void): TranscriptEntry => ({ kind: 'user', key: 'u', text: 'Hi', actions: [{ id: 'copy', label: 'Copy', icon: 'copy', run }] });
    view.update([entry(first)]);
    const button = view.element.querySelector('.tx-action') as HTMLButtonElement;
    view.update([entry(second)]);
    expect(view.element.querySelector('.tx-action')).toBe(button);
    expect(button.getAttribute('aria-label')).toBe('Copy');
    button.click();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledOnce();
  });

  it('draws a user message with its images and files', () => {
    const open = vi.fn();
    const view = createTranscript(deps);
    view.update([{ kind: 'user', key: 'u', markdown: 'Look at **this**', images: [{ src: 'data:image/png;base64,AA==', alt: 'sketch', open }], attachments: [{ label: 'a.md' }] }]);
    expect(view.element.querySelector('.tx-you-bubble strong')?.textContent).toBe('this');
    const img = view.element.querySelector('img.tx-image') as HTMLImageElement;
    expect(img.alt).toBe('sketch');
    img.click();
    expect(open).toHaveBeenCalledOnce();
    expect(view.element.querySelector('.tx-attachment')?.textContent).toBe('a.md');
  });

  it('shows a card\'s buttons while it is open, strikes a superseded one through without buttons', () => {
    const confirm = vi.fn();
    const card = (state: 'open' | 'done' | 'superseded'): TranscriptEntry => ({
      kind: 'card',
      key: 'c',
      title: 'Create ticket',
      markdown: 'Dark mode for the PDF export',
      state,
      note: state === 'superseded' ? 'Replaced by a newer proposal' : undefined,
      actions: [
        { id: 'confirm', label: 'Confirm', primary: true, run: confirm },
        { id: 'dismiss', label: 'Dismiss', run: () => undefined },
      ],
    });
    const view = createTranscript(deps);
    view.update([card('open')]);
    const buttons = [...view.element.querySelectorAll<HTMLButtonElement>('.tx-card-actions .tx-btn')];
    expect(buttons.map((b) => b.textContent)).toEqual(['Confirm', 'Dismiss']);
    expect(buttons[0]?.classList.contains('primary')).toBe(true);
    buttons[0]?.click();
    expect(confirm).toHaveBeenCalledOnce();
    view.update([card('superseded')]);
    expect(view.element.querySelector('.tx-card')?.getAttribute('data-state')).toBe('superseded');
    expect(view.element.querySelector('.tx-card-actions')).toBeNull();
    expect(view.element.querySelector('.tx-card-note')?.textContent).toBe('Replaced by a newer proposal');
  });

  it('dismisses a notice on a click, but not when its own button is clicked', () => {
    const dismiss = vi.fn();
    const cancel = vi.fn();
    const view = createTranscript(deps);
    view.update([{ kind: 'notice', key: 'n', text: 'Working', dismiss, actions: [{ id: 'cancel', label: 'Cancel', run: cancel }] }]);
    (view.element.querySelector('.tx-notice-actions .tx-btn') as HTMLElement).click();
    expect(cancel).toHaveBeenCalledOnce();
    expect(dismiss).not.toHaveBeenCalled();
    (view.element.querySelector('.tx-system-text') as HTMLElement).click();
    expect(dismiss).toHaveBeenCalledOnce();
  });

  it('marks a live reply with the working mark on its last block', () => {
    const view = createTranscript(deps);
    view.update([{ kind: 'reply', key: 'r', markdown: 'One\n\nTwo', live: true }]);
    expect(view.element.querySelector('.tx-reply.tx-live > p:last-child')?.classList.contains('model-working-after')).toBe(true);
  });

  it('reads an image path from the active vault, and a picture that does not load becomes its chip', () => {
    const open = vi.fn();
    const view = createTranscript({ ...deps, activeVaultId: () => 'v1' });
    view.update([{ kind: 'user', key: 'u', text: 'see', images: [{ path: 'assets/sketch.svg', alt: 'sketch', open }] }]);
    const img = view.element.querySelector('img.tx-image') as HTMLImageElement;
    expect(img.src).toBe('drey-asset://v1/asset/assets/sketch.svg');
    img.dispatchEvent(new Event('error'));
    const chip = view.element.querySelector('.tx-images .tx-attachment') as HTMLButtonElement;
    expect(chip.textContent).toBe('sketch');
    chip.click();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('sets the chat look; every top-level node carries its kind, and no node a time for a column', () => {
    const view = createTranscript(deps, { look: 'chat' });
    view.update([
      { kind: 'user', key: 'u', text: 'Move it', time: '09:41' },
      { kind: 'card', key: 'c', state: 'done', title: 'Start T-0002', time: '09:42' },
      tool('t'),
    ]);
    expect(view.element.classList.contains('tx-chat')).toBe(true);
    const nodes = [...view.element.querySelectorAll<HTMLElement>('.tx-column > *')];
    expect(nodes.map((n) => n.dataset['txEntry'])).toEqual(['user', 'card-done', 'tool']);
    expect(view.element.querySelector('[data-tx-time]')).toBeNull();
  });

  it('keeps the stream look unless asked', () => {
    const view = createTranscript(deps);
    expect(view.element.classList.contains('tx-chat')).toBe(false);
  });
});

describe('req-423: board Transcript A', () => {
  it('writes a fold and a thought with their duration, and updates a growing thought in place', () => {
    const view = createTranscript(deps);
    const think = (duration?: string): TranscriptEntry => ({ kind: 'thinking', key: 't', text: 'Hm', ...(duration !== undefined ? { duration } : {}) });
    view.update([think(), { kind: 'fold', key: 'f', label: 'Read 1 file', duration: '6s', entries: [] }]);
    const thought = view.element.querySelector('.tx-think-head .tx-duration') as HTMLElement;
    expect(thought.hidden).toBe(true);
    expect(view.element.querySelector('.tx-group-head .tx-duration')?.textContent).toBe('· 6s');
    view.update([think('4s'), { kind: 'fold', key: 'f', label: 'Read 1 file', duration: '6s', entries: [] }]);
    expect(view.element.querySelector('.tx-think-head .tx-duration')).toBe(thought);
    expect([thought.textContent, thought.hidden]).toEqual(['· 4s', false]);
  });

  it("leads a running turn's line with the accent dot", () => {
    const view = createTranscript(deps);
    view.update([{ kind: 'notice', key: 'w', tone: 'working', text: 'Working… 3s' }]);
    const line = view.element.querySelector('.tx-system[data-tone="working"]') as HTMLElement;
    expect(line.firstElementChild?.classList.contains('tx-working-dot')).toBe(true);
    expect(line.querySelector('.tx-system-text')?.textContent).toBe('Working… 3s');
  });

  it("puts the model line after the reply's buttons", () => {
    const view = createTranscript(deps, { look: 'chat' });
    view.update([{ kind: 'reply', key: 'r', markdown: 'Done.', meta: 'tool-model · 22:24', actions: [{ id: 'copy', label: 'Copy', icon: 'copy', run: () => undefined }] }]);
    const row = view.element.querySelector('.tx-answer > .tx-actions') as HTMLElement;
    expect([...row.children].map((c) => c.className)).toEqual(['tx-action', 'tx-meta']);
    expect(row.lastElementChild?.textContent).toBe('tool-model · 22:24');
  });
});

describe("req-736: a message's buttons and usage line come on hover only", () => {
  const reply = (key: string): TranscriptEntry => ({
    kind: 'reply',
    key,
    markdown: `Done, ${key}.`,
    meta: 'tool-model · 22:24',
    actions: [{ id: 'copy', label: 'Copy', icon: 'copy', run: () => undefined }],
  });

  it('gives the last answer the same row of buttons and usage line as every other, with nothing in the DOM to tell it apart', () => {
    const view = createTranscript(deps, { look: 'chat' });
    view.update([reply('a'), reply('b')]);
    const answers = [...view.element.querySelectorAll<HTMLElement>('.tx-answer')];
    expect(answers.map((answer) => answer.className)).toEqual(['tx-answer', 'tx-answer']);
    // Every answer carries the same marks and no inline style, so nothing tells the last one apart: whether its row shows
    // is the stylesheet's rule (transcript-css.spec.ts pins it) -- Transcript A's rule that the last reply keeps its buttons in view is reversed.
    for (const answer of answers) {
      expect([...answer.attributes].map((a) => `${a.name}=${a.value}`).sort()).toEqual(['class=tx-answer', 'data-tx-entry=reply']);
      expect(answer.getAttribute('style')).toBeNull();
    }
    expect(answers.map((answer) => [...(answer.querySelector(':scope > .tx-actions')?.children ?? [])].map((c) => c.className))).toEqual([
      ['tx-action', 'tx-meta'],
      ['tx-action', 'tx-meta'],
    ]);
  });

  it('keeps the buttons reachable by the keyboard, so focus inside the message can show them', () => {
    const view = createTranscript(deps, { look: 'chat' });
    view.update([reply('a')]);
    const button = view.element.querySelector<HTMLButtonElement>('.tx-action');
    expect(button?.type).toBe('button');
    expect(button?.tabIndex).toBe(0);
    expect(button?.hasAttribute('disabled')).toBe(false);
    expect(button?.getAttribute('aria-label')).toBe('Copy');
    // The DOM neither hides the row nor takes the pointer off it: rest and reveal are the stylesheet's.
    const row = view.element.querySelector<HTMLElement>('.tx-answer > .tx-actions');
    expect(row?.hidden).toBe(false);
    expect(row?.classList.contains('tx-actions-start')).toBe(true);
  });
});

describe('req-809: a message shows its clock in the line under it; the time column is gone', () => {
  const line = (view: ReturnType<typeof createTranscript>, selector: string): string | undefined => view.element.querySelector(selector)?.textContent;

  it("leads the owner's quiet line and the answer's model line", () => {
    const view = createTranscript(deps, { look: 'chat' });
    view.update([
      { kind: 'user', key: 'u', text: 'Move it', time: '09:41' },
      { kind: 'reply', key: 'r', markdown: 'At nine.', meta: 'glm-5.3-flash · 20 s', time: '09:42' },
    ]);
    expect(line(view, '.tx-you > .tx-actions > .tx-time')).toBe('09:41');
    expect(line(view, '.tx-answer > .tx-actions > .tx-meta')).toBe('09:42 · glm-5.3-flash · 20 s');
  });

  it('gives a message without a clock no line, and a chat without stamps no time at all', () => {
    const view = createTranscript(deps, { look: 'chat' });
    view.update([
      { kind: 'user', key: 'u', text: 'A note without stamps' },
      { kind: 'reply', key: 'r', markdown: 'No time here.' },
    ]);
    expect(view.element.querySelector('.tx-time')).toBeNull();
    expect(view.element.querySelector('.tx-meta')).toBeNull();
    expect(view.element.querySelector('.tx-you .tx-actions')).toBeNull();
    expect(view.element.querySelector('.tx-answer .tx-actions')).toBeNull();
    // An empty chat neither.
    view.update([]);
    expect(view.element.querySelector('.tx-time')).toBeNull();
  });

  it('keeps the buttons of a message beside its clock, the clock first', () => {
    const view = createTranscript(deps, { look: 'chat' });
    const run = vi.fn();
    const copy = { id: 'copy', label: 'Copy', icon: 'copy', run };
    view.update([
      { kind: 'user', key: 'u', text: 'Move it', time: '09:41', actions: [copy] },
      { kind: 'reply', key: 'r', markdown: 'At nine.', time: '09:42', actions: [copy] },
    ]);
    const yours = view.element.querySelector('.tx-you > .tx-actions')!;
    expect([...yours.children].map((child) => child.className)).toEqual(['tx-time', 'tx-action']);
    const mine = view.element.querySelector('.tx-answer > .tx-actions')!;
    expect([...mine.children].map((child) => child.className)).toEqual(['tx-action', 'tx-meta']);
    expect(mine.querySelector('.tx-meta')?.textContent).toBe('09:42');
    (yours.querySelector('button') as HTMLButtonElement).click();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('shows the local time of day of a message that carries only an ISO stamp, and its time when it has both', () => {
    const view = createTranscript(deps, { look: 'chat' });
    view.update([
      { kind: 'reply', key: 'a', markdown: 'Stamped.', at: '2026-11-18T09:12:04' },
      { kind: 'user', key: 'b', text: 'Both.', time: '09:15', at: '2026-11-18T09:12:04' },
      { kind: 'reply', key: 'e', markdown: 'Zulu.', at: '2026-11-18T09:12:04.123Z' },
    ]);
    // A stamp with a zone is read as the moment it names: its clock is the local one.
    const zulu = new Date('2026-11-18T09:12:04.123Z');
    expect(line(view, '.tx-answer > .tx-actions > .tx-meta')).toBe('09:12');
    expect(line(view, '.tx-you > .tx-actions > .tx-time')).toBe('09:15');
    expect([...view.element.querySelectorAll('.tx-answer > .tx-actions > .tx-meta')].map((node) => node.textContent).at(-1)).toBe(
      `${String(zulu.getHours()).padStart(2, '0')}:${String(zulu.getMinutes()).padStart(2, '0')}`,
    );
  });

  it('writes that clock with the formatter the other surfaces use', () => {
    const view = createTranscript({ ...deps, formatTime: (date) => `<${date.getHours()}>` }, { look: 'chat' });
    view.update([{ kind: 'reply', key: 'a', markdown: 'Stamped.', at: '2026-11-18T09:12:04' }]);
    expect(line(view, '.tx-answer > .tx-actions > .tx-meta')).toBe('<9>');
  });

  it('shows no clock for a bare day, a stamp in another form or one that is no date', () => {
    const view = createTranscript(deps, { look: 'chat' });
    view.update([
      { kind: 'reply', key: 'd', markdown: 'A day only.', at: '2026-11-18' },
      { kind: 'user', key: 'f', text: 'Written out.', at: 'Wed, 18 Nov 2026 09:12:04 GMT' },
      { kind: 'reply', key: 'g', markdown: 'Not a date.', at: '2026-13-45T99:99' },
    ]);
    expect(view.element.querySelector('.tx-time')).toBeNull();
    expect(view.element.querySelector('.tx-meta')).toBeNull();
  });

  it('keeps the clock of a message that is kept in place', () => {
    const view = createTranscript(deps, { look: 'chat' });
    const entry: TranscriptEntry = { kind: 'reply', key: 'r', markdown: 'Kept.', time: '09:12' };
    view.update([entry]);
    const node = view.element.querySelector('[data-tx-entry]');
    view.update([entry]);
    expect(view.element.querySelector('[data-tx-entry]')).toBe(node);
    expect(node?.querySelector('.tx-meta')?.textContent).toBe('09:12');
  });

  it('gives a thought no clock, growing in place or landed', () => {
    const view = createTranscript(deps);
    view.update([{ kind: 'thinking', key: 't', text: 'Reading.', live: true }]);
    const node = view.element.querySelector('[data-tx-entry]');
    view.update([{ kind: 'thinking', key: 't', text: 'Reading. Then writing.', time: '09:12' }]);
    expect(view.element.querySelector('[data-tx-entry]')).toBe(node);
    expect(node?.querySelector('.tx-time')).toBeNull();
  });
});

describe('what an answer was given (ADR-0166)', () => {
  it('is one closed line that opens to the lines as they were sent, each with where it comes from', () => {
    const handle = createTranscript(deps, { look: 'chat' });
    const items = [{ text: '`npm run try` copies the notes.', from: 'Revisit · T-0015' }, { text: 'A folder can be missing.', from: 'All workspaces · You' }];
    handle.update([{ kind: 'given', key: 'g', label: 'Given 2 memories', items }, { kind: 'given', key: 'none', label: 'Given no memories', items: [] }]);
    const line = handle.element.querySelector<HTMLDetailsElement>('details.tx-turn')!;
    expect([line.open, line.textContent]).toEqual([false, 'Given 2 memories']);
    line.querySelector('summary')!.click();
    expect([...line.querySelectorAll('.tx-given-text')].map((node) => node.textContent)).toEqual(items.map((item) => item.text.replaceAll('`', '')));
    expect(line.querySelector('.tx-given-text code')?.textContent).toBe('npm run try');
    expect([...line.querySelectorAll('.tx-given-from')].map((node) => node.textContent)).toEqual(items.map((item) => item.from));
    expect(handle.element.querySelector('.tx-given-none')?.textContent).toBe('Given no memories');
  });
});

describe('req-417: steps as quiet rows', () => {
  it('ends a row that opens with a chevron, and opens a note in the read-only editor only while open', () => {
    const view = createTranscript(deps, { look: 'chat' });
    view.update([
      {
        kind: 'tool',
        key: 'r',
        tool: { name: 'Read', icon: 'file-text', state: 'done', target: 'Game brief.md', result: '3 lines', note: { name: 'Game brief.md', text: '## Gameplay loop\n\nA round starts.', firstLine: 14 } },
      },
    ]);
    const fold = view.element.querySelector('details.tx-step-fold') as HTMLDetailsElement;
    expect(fold.querySelector('summary > .tx-chev')).toBeTruthy();
    expect(fold.querySelector('.tx-note-name')).toBeNull();
    expect(fold.querySelector('.cm-editor')).toBeNull();
    fold.open = true;
    fold.dispatchEvent(new Event('toggle'));
    expect(fold.querySelector('.tx-note-name')?.textContent).toBe('Game brief.md');
    const editor = fold.querySelector('.tx-note-body .cm-editor');
    expect(editor).toBeTruthy();
    expect(fold.querySelector('.cm-content')?.getAttribute('contenteditable')).toBe('false');
    expect(fold.querySelector('.cm-gutters')?.textContent).toContain('14');
    fold.open = false;
    fold.dispatchEvent(new Event('toggle'));
    expect(fold.querySelector('.cm-editor')).toBeNull();
  });
});

describe('req-528: day labels', () => {
  const user = (key: string, at?: string): TranscriptEntry => ({ kind: 'user', key, text: key, ...(at !== undefined ? { at } : {}) });
  const reply = (key: string, at?: string): TranscriptEntry => ({ kind: 'reply', key, markdown: key, ...(at !== undefined ? { at } : {}) });
  const labels = (view: ReturnType<typeof createTranscript>): string[] =>
    [...view.element.querySelectorAll<HTMLElement>('.tx-column > .tx-day')].map((node) => node.textContent ?? '');

  afterEach(() => {
    vi.useRealTimers();
  });

  it('labels each new day before its first entry, Yesterday and Today included', () => {
    vi.useFakeTimers({ now: new Date(2026, 10, 24, 10, 0), toFake: ['Date'] });
    const view = createTranscript(deps, { look: 'chat' });
    view.update([user('a', '2026-11-17T16:40:00'), reply('b', '2026-11-17T16:41:00'), user('c', '2026-11-23T09:00:00'), user('d', '2026-11-24T09:12:00'), reply('e', '2026-11-24T09:13:00')]);
    expect(labels(view)).toEqual(['Tue, Nov 17', 'Yesterday', 'Today']);
    const today = view.element.querySelector<HTMLElement>('[data-tx-day="2026-11-24"]')!;
    expect((today.nextElementSibling as HTMLElement).dataset['txEntry']).toBe('user');
    expect(today.nextElementSibling?.textContent).toContain('d');
  });

  it('draws no label in a chat that started today, and none for entries without a stamp', () => {
    vi.useFakeTimers({ now: new Date(2026, 10, 24, 10, 0), toFake: ['Date'] });
    const view = createTranscript(deps, { look: 'chat' });
    view.update([user('a', '2026-11-24T09:12:00'), reply('b'), reply('c', '2026-11-24T09:13:00')]);
    expect(labels(view)).toEqual([]);
  });

  it('keeps the labels in step when entries are added, replaced or removed', () => {
    vi.useFakeTimers({ now: new Date(2026, 10, 24, 10, 0), toFake: ['Date'] });
    const view = createTranscript(deps, { look: 'chat' });
    view.update([user('a', '2026-11-23T16:40:00')]);
    expect(labels(view)).toEqual(['Yesterday']);
    view.update([user('a', '2026-11-23T16:40:00'), reply('b', '2026-11-24T09:00:00')]);
    expect(labels(view)).toEqual(['Yesterday', 'Today']);
    view.update([user('a', '2026-11-23T16:40:00'), { kind: 'reply', key: 'b', markdown: 'changed', at: '2026-11-24T09:00:00' }]);
    expect(labels(view)).toEqual(['Yesterday', 'Today']);
    expect(view.element.querySelector('[data-tx-day="2026-11-24"]')?.nextElementSibling?.textContent).toContain('changed');
    view.update([user('a', '2026-11-23T16:40:00')]);
    expect(labels(view)).toEqual(['Yesterday']);
  });

  it('draws no label in the run view (the stream look)', () => {
    vi.useFakeTimers({ now: new Date(2026, 10, 24, 10, 0), toFake: ['Date'] });
    const view = createTranscript(deps);
    view.update([user('a', '2026-11-20T16:40:00')]);
    expect(labels(view)).toEqual([]);
  });
});

describe('req-531: Jump to latest', () => {
  /** A transcript whose scroller reports a 1000 px tall content in a 200 px view. */
  const mounted = () => {
    const view = createTranscript(deps, { look: 'chat' });
    const scroller = view.element.querySelector<HTMLElement>('.tx')!;
    let height = 1000;
    Object.defineProperty(scroller, 'scrollHeight', { configurable: true, get: () => height });
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, get: () => 200 });
    const jump = view.element.querySelector<HTMLButtonElement>('.tx-jump')!;
    const scrollTo = (top: number): void => {
      scroller.scrollTop = top;
      scroller.dispatchEvent(new Event('scroll'));
    };
    return { view, scroller, jump, scrollTo, grow: (by: number) => (height += by) };
  };
  const reply = (key: string, markdown = key): TranscriptEntry => ({ kind: 'reply', key, markdown });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is an icon button named Jump to latest, hidden at the end', () => {
    const { jump } = mounted();
    expect(jump.hidden).toBe(true);
    expect(jump.title).toBe('Jump to latest');
    expect(jump.getAttribute('aria-label')).toBe('Jump to latest');
    expect(jump.textContent).toBe('');
    expect(jump.querySelector('svg')).not.toBeNull();
  });

  it('shows away from the end, pulsing only once something arrives, and goes at the end', () => {
    const { view, jump, scrollTo, grow } = mounted();
    view.update([reply('a')]);
    scrollTo(300);
    expect(jump.hidden).toBe(false);
    expect(jump.classList.contains('tx-jump-unread')).toBe(false);
    grow(200);
    view.update([reply('a'), reply('b')]);
    expect(jump.hidden).toBe(false);
    expect(jump.classList.contains('tx-jump-unread')).toBe(true);
    expect(jump.querySelector('.tx-jump-new')).toBeNull();
    scrollTo(1000);
    expect(jump.hidden).toBe(true);
    expect(jump.classList.contains('tx-jump-unread')).toBe(false);
  });

  it('stays at the end when what is drawn grows by itself, and not when he opens something there', () => {
    let grew = (): void => undefined;
    vi.stubGlobal('ResizeObserver', class {
      constructor(heard: () => void) {
        grew = heard;
      }
      observe(): void {}
      disconnect(): void {}
    });
    const { view, scroller, scrollTo, grow } = mounted();
    const more = (): number => (grow(100), grew(), scroller.scrollTop);
    view.update([reply('a')]);
    expect(more()).toBe(1100);
    scroller.querySelector<HTMLElement>('.tx-column')!.click();
    expect(more()).toBe(1100);
    view.update([reply('a'), reply('b')]);
    expect(more()).toBe(1300);
    scrollTo(300);
    expect(more()).toBe(300);
  });

  it('follows on when the log grew before the browser told of its own scroll', () => {
    const { view, scroller, jump, grow } = mounted();
    view.update([reply('a', 'First')]);
    grow(300); // a row reads its title
    scroller.dispatchEvent(new Event('scroll')); // of the scroll to the old end
    expect(jump.hidden).toBe(true);
    view.update([reply('a', 'First'), reply('b', 'Second')]);
    expect(scroller.scrollTop).toBe(1300);
  });

  it('does not move a scrolled-up view when output arrives', () => {
    const { view, scroller, scrollTo, grow } = mounted();
    view.update([reply('a')]);
    scrollTo(300);
    grow(200);
    view.update([reply('a', 'a longer')]);
    expect(scroller.scrollTop).toBe(300);
  });

  it('glides to the end and stays hidden on the way', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const { view, scroller, jump, scrollTo } = mounted();
    const glide = vi.fn();
    scroller.scrollTo = glide as unknown as HTMLElement['scrollTo'];
    view.update([reply('a')]);
    scrollTo(300);
    jump.click();
    expect(glide).toHaveBeenCalledWith({ top: 1000, behavior: 'smooth' });
    expect(jump.hidden).toBe(true);
    scrollTo(600);
    expect(jump.hidden).toBe(true);
    scrollTo(1000);
    scroller.dispatchEvent(new Event('wheel'));
    scrollTo(300);
    expect(jump.hidden).toBe(false);
  });

  it('jumps at once under reduced motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const { view, scroller, jump, scrollTo } = mounted();
    const glide = vi.fn();
    scroller.scrollTo = glide as unknown as HTMLElement['scrollTo'];
    view.update([reply('a')]);
    scrollTo(300);
    jump.click();
    expect(glide).not.toHaveBeenCalled();
    expect(scroller.scrollTop).toBe(1000);
    expect(jump.hidden).toBe(true);
  });
});

describe('req-785: a sign of life while a turn runs', () => {
  const user = (key: string): TranscriptEntry => ({ kind: 'user', key, text: key });
  const thought = (live: boolean): TranscriptEntry => ({ kind: 'thinking', key: 't', text: 'Weighing the options', live });
  const working = (view: ReturnType<typeof createTranscript>): boolean => view.element.querySelector<HTMLElement>('.tx-jump')!.hasAttribute('data-working');

  it('marks the jump button while a live entry, a running call or the working line stands, and stops after', () => {
    const view = createTranscript(deps, { look: 'chat' });
    view.update([user('u')]);
    expect(working(view)).toBe(false);
    view.update([user('u'), thought(true)]);
    expect(working(view)).toBe(true);
    view.update([user('u'), thought(false)]);
    expect(working(view)).toBe(false);
    view.update([{ kind: 'tool', key: 'c', tool: { name: 'Read', state: 'running' } }]);
    expect(working(view)).toBe(true);
    view.update([{ kind: 'tool', key: 'c', tool: { name: 'Read', state: 'done' } }]);
    expect(working(view)).toBe(false);
    view.update([{ kind: 'notice', key: 'w', tone: 'working', text: 'Working' }]);
    expect(working(view)).toBe(true);
    view.update([{ kind: 'reply', key: 'r', markdown: 'a', live: true }]);
    expect(working(view)).toBe(true);
    view.update([{ kind: 'reply', key: 'r', markdown: 'a' }]);
    expect(working(view)).toBe(false);
  });

  it('puts tx-live on a live thought and takes it off when the entry is no longer live', () => {
    const view = createTranscript(deps);
    view.update([thought(true)]);
    expect(view.element.querySelector('[data-tx-entry="thinking"]')?.classList.contains('tx-live')).toBe(true);
    view.update([thought(false)]);
    expect(view.element.querySelector('[data-tx-entry="thinking"]')?.classList.contains('tx-live')).toBe(false);
  });
});

describe('D-209: a transcript never scrolls sideways', () => {
  // jsdom has no layout, so the rule is read from the stylesheet: the scroll container clips x, the flex chain may shrink, long paths wrap.
  const css = readFileSync(join(__dirname, 'transcript.css'), 'utf-8');
  const rule = (selector: string): string => new RegExp(`(?:^|\\n)${selector.replace(/[.]/g, '\\.')} \\{([^}]*)\\}`).exec(css)?.[1] ?? '';

  it('clips the scroll container on x and lets the frame and the column shrink', () => {
    expect(rule('.tx')).toMatch(/overflow-x:\s*hidden/);
    expect(rule('.tx-frame')).toMatch(/min-width:\s*0/);
    expect(rule('.tx-column')).toMatch(/min-width:\s*0/);
    expect(rule('.tx-column')).toMatch(/overflow-wrap:\s*anywhere/);
  });
});

describe('req-848: the turn read cleanly', () => {
  const step = (key: string, name: string, extra: Partial<Extract<TranscriptEntry, { kind: 'tool' }>['tool']> = {}): TranscriptEntry => ({
    kind: 'tool',
    key,
    step: true,
    tool: { name, state: 'done', time: '15:57', target: 'concepts/chestnut.md', ...extra },
  });
  const line = (view: ReturnType<typeof createTranscript>): HTMLDetailsElement | null => view.element.querySelector<HTMLDetailsElement>('[data-tx-entry="activity"]');
  const words = (view: ReturnType<typeof createTranscript>): string => line(view)?.querySelector('.tx-turn-label')?.textContent ?? '';

  it("folds the turn's thought and steps into one line before the answer: Thought for 9s · 4 steps", () => {
    const view = createTranscript(deps, { look: 'chat' });
    view.update([
      { kind: 'user', key: 'u', text: 'Please assess the concept.' },
      { kind: 'fold', key: 'f', label: '3 tool calls', steps: true, entries: [step('a', 'Read', { state: 'locked', result: '"concepts/" is not allowed' }), step('b', 'Read ticket', { target: 'T-0001' }), step('c', 'Asked for access to')] },
      { kind: 'tool', key: 'd', step: true, tool: { name: 'Read', state: 'done', target: 'x.md' } },
      { kind: 'thinking', key: 't', text: 'Access was refused.', duration: '9s' },
      { kind: 'reply', key: 'r', markdown: 'I need access.' },
    ]);
    const kinds = [...view.element.querySelectorAll<HTMLElement>('.tx-column > [data-tx-entry]')].map((node) => node.dataset['txEntry']);
    expect(kinds).toEqual(['user', 'activity', 'reply']);
    expect(words(view)).toBe('Thought for 9s · 4 steps');
    expect(line(view)?.hasAttribute('data-live')).toBe(false);
    // Closed, the line holds no body (D-206); opened, the thought in the quiet ink, then a row per step.
    expect(line(view)?.querySelector('.tx-turn-body')).toBeNull();
    openFold(line(view)!);
    expect(line(view)?.querySelector('.tx-turn-body > .tx-turn-thought')?.textContent).toBe('Access was refused.');
    const rows = [...(line(view)?.querySelectorAll('.tx-turn-body > .tx-step') ?? [])];
    expect(rows.map((row) => row.querySelector('.tx-tool')?.textContent)).toEqual(['Read', 'Read ticket', 'Asked for access to', 'Read']);
    // The refusal stands in its row (CSS sets it under the name); the lock is the row's one icon and carries the name.
    expect(rows[0]?.querySelector('.tx-outcome')?.textContent).toBe('"concepts/" is not allowed');
    expect(rows[0]?.querySelector('.tx-step-icon')?.getAttribute('aria-label')).toBe('Not allowed');
  });

  it('leaves a single step with no thought its own row, and a row that is no step out of the line', () => {
    const view = createTranscript(deps, { look: 'chat' });
    view.update([step('a', 'Read'), { kind: 'reply', key: 'r', markdown: 'Done.' }, { kind: 'tool', key: 'e', tool: { name: 'Ben started', state: 'done' } }, { kind: 'thinking', key: 't', text: 'Hm' }]);
    const kinds = [...view.element.querySelectorAll<HTMLElement>('.tx-column > [data-tx-entry]')].map((node) => node.dataset['txEntry']);
    expect(kinds).toEqual(['tool', 'reply', 'tool', 'activity']);
    expect(words(view)).toBe('Thought');
  });

  it('is the one working indicator while the turn runs: the light, what she does now, the count and a clock', () => {
    const view = createTranscript(deps, { look: 'chat' });
    view.update([{ kind: 'user', key: 'u', text: 'Go' }, { kind: 'notice', key: 'w', tone: 'working', text: 'Thinking', since: Date.now() - 4_000 }]);
    expect(line(view)?.hasAttribute('data-live')).toBe(true);
    expect(line(view)?.querySelector('.tx-turn-led')).not.toBeNull();
    expect(words(view)).toBe('Thinking');
    expect(line(view)?.querySelector('.tx-turn-clock')?.textContent).toBe('· 0:04');
    expect(view.element.querySelector('.tx-system')).toBeNull();
    // Her thought arrives, then a call runs: the line says so, and the clock keeps counting from his message.
    view.update([
      { kind: 'user', key: 'u', text: 'Go' },
      { kind: 'thinking', key: 't', text: 'The owner wants an assessment. **Reading the concept**', live: true },
      { kind: 'notice', key: 'w', tone: 'working', text: 'Thinking', since: Date.now() - 6_000 },
    ]);
    expect(words(view)).toBe('Reading the concept');
    view.update([
      { kind: 'user', key: 'u', text: 'Go' },
      { kind: 'thinking', key: 't', text: 'Plan.', live: true },
      step('a', 'Read', { state: 'running' }),
      step('b', 'Read ticket', { target: 'T-0001' }),
      { kind: 'notice', key: 'w', tone: 'working', text: 'Thinking', since: Date.now() - 11_000 },
    ]);
    expect(words(view)).toBe('Read concepts/chestnut.md · 2 steps');
    expect(line(view)?.querySelector('.tx-turn-clock')?.textContent).toBe('· 0:11');
    view.dispose();
  });

  it('settles once the answer writes: the line states what happened, the text carries the working mark', () => {
    const view = createTranscript(deps, { look: 'chat' });
    view.update([
      { kind: 'user', key: 'u', text: 'Go' },
      { kind: 'thinking', key: 't', text: 'Plan.', live: true, duration: '12s' },
      step('a', 'Read'),
      { kind: 'reply', key: 'r', markdown: 'I need', live: true },
      { kind: 'notice', key: 'w', tone: 'working', text: 'Thinking' },
    ]);
    expect(line(view)?.hasAttribute('data-live')).toBe(false);
    expect(words(view)).toBe('Thought for 12s · 1 step');
    expect(view.element.querySelectorAll('[data-tx-entry="activity"]')).toHaveLength(1);
    expect(view.element.querySelector('.tx-live .model-working-after')).not.toBeNull();
  });

  it('draws a working line of its own after an answer that is done (her turn after his click on a card)', () => {
    const view = createTranscript(deps, { look: 'chat' });
    view.update([
      { kind: 'user', key: 'u', text: 'Go' },
      { kind: 'thinking', key: 't', text: 'Plan.' },
      { kind: 'reply', key: 'r', markdown: 'Please allow it.' },
      { kind: 'notice', key: 'w', tone: 'working', text: 'Thinking' },
    ]);
    const lines = [...view.element.querySelectorAll<HTMLElement>('[data-tx-entry="activity"]')];
    expect(lines.map((node) => node.hasAttribute('data-live'))).toEqual([false, true]);
  });

  it("puts a host's own tail (a usage line) after the clock in the answer's hover row", () => {
    const view = createTranscript(deps, { look: 'chat' });
    const usage = (): HTMLElement => Object.assign(document.createElement('span'), { className: 'usage-line', textContent: 'in 350 · out 793' });
    view.update([{ kind: 'reply', key: 'r', markdown: 'Done.', time: '15:58', meta: 'in 350 · out 793', metaNode: usage, actions: [{ id: 'copy', label: 'Copy', icon: 'copy', run: () => undefined }] }]);
    const meta = view.element.querySelector('.tx-answer > .tx-actions > .tx-meta');
    expect(meta?.textContent).toBe('15:58 · in 350 · out 793');
    expect(meta?.querySelector('.usage-line')).not.toBeNull();
  });

  it("ends the button row with a host's details button: no clock and no words stand beside it", () => {
    const view = createTranscript(deps, { look: 'chat' });
    const details = (): HTMLElement => Object.assign(document.createElement('button'), { className: 'tx-action tx-details' });
    view.update([{ kind: 'reply', key: 'r', markdown: 'Done.', time: '15:58', meta: 'v1', metaNode: details, actions: [{ id: 'copy', label: 'Copy', icon: 'copy', run: () => undefined }] }]);
    const row = view.element.querySelector('.tx-answer > .tx-actions')!;
    expect([...row.children].map((child) => child.className)).toEqual(['tx-action', 'tx-action tx-details']);
    expect(row.textContent).toBe('');
  });
});

describe('an entry whose drawing moves or takes away an older node (D-306)', () => {
  const at = (key: string, version: string, render: () => HTMLElement): TranscriptEntry => ({ kind: 'custom', key, version, render });
  const named = (name: string): HTMLElement => Object.assign(document.createElement('div'), { textContent: name });
  const shown = (view: { element: HTMLElement }): string[] => [...view.element.querySelector('.tx-column')!.children].map((node) => node.textContent ?? '');

  it('stands in its place although drawing it removed the node it replaces', () => {
    const view = createTranscript(deps, { look: 'chat' });
    const open = named('open');
    view.update([at('a', '1', () => named('a')), at('q', 'open', () => open), at('z', '1', () => named('z'))]);
    view.update([at('a', '1', () => named('a')), at('q', 'answered', () => (open.remove(), named('answered'))), at('z', '1', () => named('z'))]);
    expect(shown(view)).toEqual(['a', 'answered', 'z']);
  });

  it('keeps a node handed on to another place, with what came before it gone or new', () => {
    const view = createTranscript(deps, { look: 'chat' });
    const [one, two] = [named('one'), named('two')];
    const cards = (version: string): TranscriptEntry[] => [at('one', version, () => one), at('two', version, () => two)];
    view.update([at('a', '1', () => named('a')), ...cards('1')]);
    view.update(cards('2'));
    expect(shown(view)).toEqual(['one', 'two']);
    view.update([at('b', '1', () => named('b')), at('c', '1', () => named('c')), ...cards('3')]);
    expect(shown(view)).toEqual(['b', 'c', 'one', 'two']);
  });
});
