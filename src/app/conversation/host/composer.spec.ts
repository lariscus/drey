import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { ConversationTarget } from '../../../../shared/plugin-api/renderer';
import { stageFromEvent } from './composer-side';
import { mount, pia, settle, sided, withResizeObserver } from './composer-fixtures';

/**
 * req-945 B1: the base composer draws the parts a conversation keeps itself
 * (`ConversationTarget.composer`). Pia keeps none of it: her composer shows and sends exactly what it did before.
 */

withResizeObserver({ beforeAll, afterAll });
afterEach(() => {
  document.body.textContent = '';
});

/** The composer as it stands: every element's class, in order, and the chips row's text. */
function shape(panel: HTMLElement): string[] {
  const footer = panel.querySelector('footer')!;
  return [...footer.querySelectorAll<HTMLElement>('*')].filter((node) => !node.closest('.cm-editor') && node.tagName !== 'svg' && node.closest('svg') === null).map((node) => `${node.tagName.toLowerCase()}.${node.className}${node.hidden ? ' [hidden]' : ''}`);
}

describe("req-945 B1: Pia's composer shows and sends what it did before", () => {
  it('draws the same composer: no note, selection, file, queued or staging part of its own', () => {
    const { panel } = mount(pia);
    expect(shape(panel)).toEqual([
      'div.composer-box',
      'div.composer-chips',
      'div.composer-row',
      'div.composer-input',
      'p.composer-dictation [hidden]',
      'div.composer-meta',
      'div.meta-what',
      'button.icon-btn plus [hidden]',
      'span.composer-tools',
      'span.composer-plugin-chips',
      'span.meta-spacer',
      'button.model-btn',
      'span.model-name',
      'div.meta-speak',
      'button.icon-btn mic [hidden]',
      'button.send',
    ]);
    expect(panel.querySelector('.composer-chips')?.children).toHaveLength(0);
  });

  it('D-293: shows what the store holds for its conversation, also when words came or went there', () => {
    const m = mount(pia);
    m.type('typed');
    m.drafts.move('t.mc|new||4', 't.mc|c1');
    m.drafts.set('t.mc|new||4', 'typed before the read');
    expect(m.editor.state.doc.toString()).toBe('typed');
    m.drafts.move('t.mc|new||4', 't.mc|c1');
    expect(m.editor.state.doc.toString()).toBe('typed\n\ntyped before the read');
  });

  it('sends the words with no note and no attachment; what he sends while she answers waits', async () => {
    const m = mount(pia);
    m.type('Plan the day');
    m.send();
    expect(m.sends.map((one) => [one.text, one.options])).toEqual([['Plan the day', { chips: [], typed: true, note: null, noteVault: null, attachments: [], landed: expect.any(Function) }]]);
    m.composer.render();
    expect(m.panel.querySelector<HTMLButtonElement>('button.send')?.classList.contains('stop')).toBe(true);
    m.type('More');
    m.send();
    expect([m.sends.length, m.panel.querySelector('.chip.queued')?.textContent?.includes('More')]).toEqual([1, true]);
    m.sends[0]!.answer(true);
    await settle();
    expect(m.sends.map((one) => one.text)).toEqual(['Plan the day', 'More']);
  });
});

describe('a target reference with accent emphasis', () => {
  it('marks the reference chip and the composer box without knowing the target kind', () => {
    const m = mount(pia);
    m.reference({ id: 'talk:r-1', label: 'Build · T-0012', drop: 'Back to Pia', emphasis: 'accent' });
    m.composer.render();
    expect(m.panel.querySelector('.composer-box')?.classList.contains('is-accent')).toBe(true);
    expect(m.panel.querySelector('.chip.reference')?.classList.contains('is-accent')).toBe(true);
    const css = readFileSync(join(__dirname, 'conversation-host.css'), 'utf8');
    const rule = '.assistant-composer .composer-box.is-accent';
    const accent = css.lastIndexOf(rule);
    expect(accent).toBeGreaterThan(css.lastIndexOf('.assistant-composer .composer-box {'));
    expect(css.slice(accent)).toContain('box-shadow: 0 0 0 1px var(--accent-muted) inset');
  });
});

const names = (panel: HTMLElement): string[] => [...panel.querySelectorAll('.composer-chips > .chip')].map((chip) => chip.className);

describe('req-945 B1: a conversation that keeps its composer parts', () => {
  it('draws its note, selection and attachments, and follows its changes', () => {
    const s = sided();
    const m = mount(s.target);
    expect(names(m.panel)).toEqual(['chip selection', 'chip note', 'chip']);
    s.change([]);
    expect(names(m.panel)).toEqual(['chip selection', 'chip note']);
  });

  it('sends its note and attachments, tells it the send began and what rode', async () => {
    const s = sided();
    const m = mount(s.target);
    m.type('Explain');
    m.send();
    // Review of B1: the selection its chip showed rides, never the editor's read anew; once.
    expect(m.sends[0]?.options).toEqual({ chips: ['note', 'selection'], typed: true, note: 'notes/open.md', noteVault: null, attachments: [{ kind: 'file', path: 'notes/a.md' }], selection: { text: 'picked', path: 'notes/open.md' }, landed: expect.any(Function) });
    expect(s.calls).toEqual(['sent']);
    m.sends[0]!.answer(true);
    await settle();
    // req-945 B2: what it keeps is its own to take off — it hears what rode; nothing is dropped over its head.
    expect(s.attachments()).toHaveLength(1);
    expect(s.calls).toEqual(['sent', 'taken:notes/a.md']);
  });

  it('queues what is sent while it answers and sends it when the turn is in (req-464)', async () => {
    const s = sided();
    const m = mount(s.target);
    m.type('First');
    m.send();
    m.composer.render();
    m.type('Second');
    expect(m.panel.querySelector('button.send')?.hasAttribute('disabled')).toBe(false);
    m.send();
    m.type('Third');
    m.send();
    expect(m.sends).toHaveLength(1);
    expect(m.panel.querySelector('.chip.queued')?.textContent).toContain('Second');
    m.sends[0]!.answer(true);
    await settle();
    expect(m.sends.map((one) => one.text)).toEqual(['First', 'Second\n\nThird']);
    expect(m.panel.querySelector('.chip.queued')).toBeNull();
  });

  it('gives the words and the queue back when the turn was not taken', async () => {
    const s = sided();
    const m = mount(s.target);
    m.type('First');
    m.send();
    m.type('Second');
    m.send();
    m.type('typed meanwhile');
    m.sends[0]!.answer(false);
    await settle();
    expect(m.editor.state.doc.toString()).toBe('First\n\nSecond\n\ntyped meanwhile');
    expect(s.attachments()).toHaveLength(1);
  });

  it('hands pasted files to it and opens its attach rows first', () => {
    const s = sided();
    const m = mount(s.target);
    const paste = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(paste, 'clipboardData', { value: { files: [new File(['x'], 'p.png')] } });
    m.editor.contentDOM.dispatchEvent(paste);
    expect(s.calls).toEqual(['stage:p.png']);
    const plus = m.panel.querySelector<HTMLButtonElement>('button.plus')!;
    expect(plus.hidden).toBe(false);
    plus.click();
    document.querySelector<HTMLElement>('[role="menuitem"]')?.click();
    expect(s.calls).toEqual(['stage:p.png', 'run:icon-btn plus']);
  });

  it('req-945 B2: the selection goes out with the file and vault it was made in, the note with its vault, the reference with its options', () => {
    const s = sided();
    Object.assign(s.side, { selection: () => ({ text: 'picked', file: { path: 'other/b.md', vaultId: 'v2' } }), noteVault: () => 'v1', reference: () => ({ on: ['x.chats'], options: { 'x.chats': [1] } }) });
    const m = mount(s.target);
    m.type('Explain');
    m.send();
    expect(m.sends[0]?.options).toMatchObject({ note: 'notes/open.md', noteVault: 'v1', selection: { text: 'picked', path: 'other/b.md', vaultId: 'v2' }, reference: { on: ['x.chats'], options: { 'x.chats': [1] } } });
  });

  it('req-945 B2: a draft kept while no panel showed the conversation stands in the composer, and it hears when he comes', () => {
    const s = sided();
    const visits: string[] = [];
    Object.assign(s.side, { visited: () => visits.push('visited') });
    const m = mount(s.target, { draft: 'asked again' });
    expect(m.editor.state.doc.toString()).toBe('asked again');
    m.panel.querySelector('footer')!.dispatchEvent(new Event('pointerenter'));
    expect(visits).toEqual(['visited']);
  });

  it('req-945 B2: a conversation answered by a responder asks "Send question"', () => {
    const m = mount({ ...sided().target, responder: 'assistant' } as ConversationTarget);
    expect(m.button().getAttribute('aria-label')).toBe('Send question');
    expect(mount(pia).button().getAttribute('aria-label')).not.toBe('Send question');
  });

  it("Pia's paste is the editor's: no files are taken", () => {
    const paste = new Event('paste') as ClipboardEvent;
    Object.defineProperty(paste, 'clipboardData', { value: { files: [new File(['x'], 'p.png')] } });
    expect(stageFromEvent(null, paste)).toBe(false);
    expect(stageFromEvent({ ...sided().side, stage: undefined }, paste)).toBe(false);
  });
});
