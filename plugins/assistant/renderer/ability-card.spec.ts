// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { ConversationCard, DreyPluginApi, ModelTurn } from '../../../shared/plugin-api/renderer';
import strings from '../strings.en.json';
import { ABILITY_IPC, seenOf, THINGS_CHANGED, type CardPressed } from '../shared/ability-card';
import type { ChatCardEntry, ChatToolEntry } from '../shared/chat-note';
import { abilityCards, AbilityCardViews } from './ability-card';

const card = (more: Partial<ChatCardEntry> = {}, ask: Partial<ChatCardEntry['ask']> = {}): ChatCardEntry => ({ kind: 'card', ask: { id: 'a1', ability: 'demo', source: 'Demo', tool: 'plant', args: { what: 'an oak' }, title: 'Plant a tree', does: 'changes', workspaceId: 'w', foreign: [], ...ask }, state: 'open', ...more });
const call = (shows: readonly string[]): ChatToolEntry => ({ kind: 'call', id: 'c', name: 'look', arguments: '{}', done: { ability: 'demo', title: 'Look', shows, files: [] } });
const turnOf = (tool: readonly ChatToolEntry[]): ModelTurn => ({ id: 'c.md#t1', chat: 'c.md', turn: { text: 'x', tool } }) as unknown as ModelTurn;

function world(answers: Partial<Record<string, unknown>> = {}) {
  const invoke = vi.fn(async (channel: string): Promise<unknown> => (typeof answers[channel] === 'function' ? (answers[channel] as () => unknown)() : answers[channel]));
  const listeners: (() => void)[] = [];
  const t = (key: string, params: Record<string, string> = {}): string => (strings as Record<string, string>)[key]!.replace(/\{(\w+)\}/g, (_, name: string) => params[name]!);
  const api = { backend: { invoke, on: (name: string, run: () => void) => (name === THINGS_CHANGED && listeners.push(run), () => undefined) }, i18n: { t }, ui: { icon: (name: string) => document.createElement(`i-${name}`) } } as unknown as DreyPluginApi;
  const renderers = new AbilityCardViews(api).renderers([]);
  const act = vi.fn(async () => undefined);
  let shown: ConversationCard[] = [];
  const draw = (): void => {
    document.body.replaceChildren(...shown.map((one) => renderers.find(({ id }) => id === one.render!.renderer)!.draw(one, { act, busy: () => false, rerender: draw }).node));
  };
  const show = (...tool: ChatToolEntry[]): void => {
    shown = abilityCards(turnOf(tool));
    draw();
  };
  return { answers, invoke, act, show, changed: () => listeners.forEach((run) => run()) };
}
const button = (label: string): HTMLButtonElement | undefined => [...document.querySelectorAll('button')].find((one) => one.textContent === label);
const words = (): string => document.body.textContent ?? '';

describe('the card of a call that waits', () => {
  it('shows the whole input, what a click does and what the chat read', () => {
    const long = 'x'.repeat(5000);
    world().show(card({}, { args: { what: long, how: { deep: 1 }, sly: 'a\u202eb' }, does: 'deletes', outside: 'world', foreign: ['Mails'], text: 'Next to the pond.', button: 'Plant' }));
    expect(words()).toContain(long);
    expect(words()).toContain('"deep": 1');
    expect(words()).toContain('a[U+202E]b');
    for (const line of ['Plant a tree', 'Next to the pond.', 'Demo deletes something.', 'Demo sends this over the internet or to another service.', 'Text from others went into it: Mails.']) {
      expect(words()).toContain(line);
    }
    expect(button('Plant')?.classList.contains('primary')).toBe(true);
  });

  it('leaves out what its title names already, once for each time', () => {
    const rows = (ask: Partial<ChatCardEntry['ask']>): readonly string[] => (world().show(card({}, ask)), [...document.querySelectorAll('dt')].map((one) => one.textContent!));
    const title = 'Start “Print a recipe” (T-0001) with Build, 2 agents';
    expect(rows({ title, button: 'Start', args: { ticket: 'T-0001', profile: 'Build', agents: 2 } })).toEqual([]);
    expect(document.querySelector('.ability-input')).toBeNull();
    expect(rows({ title, button: 'Start', args: { ticket: 'T-000', profile: 'build', again: true, note: '' } })).toEqual(['ticket', 'profile', 'again', 'note']);
    expect(rows({ title, button: 'Start', args: { ticket: 'T-0001', other: 'T-0001' } })).toEqual(['other']);
    expect(rows({ title, button: 'Start', args: { ticket: 't-1' } })).toEqual([]);
    expect(rows({ title, button: 'Start', args: { ticket: 't-10' } })).toEqual(['ticket']);
    expect(rows({ title: 'Delete old/a.md', button: 'Delete', args: { file: 'a.md', folder: 'old' } })).toEqual(['file', 'folder']);
    expect(rows({ title: 'Plant a tree', args: { what: 'a tree' } })).toEqual(['what']); // the tool's own title says nothing of this call
  });

  it('says nothing under the input where nothing leaves the computer, or the title says all that does', () => {
    world().show(card());
    expect(document.querySelector('.report-note')).toBeNull();
    world().show(card({}, { title: 'Start T-0001', button: 'Start', args: { ticket: 't-1' }, outside: 'model' }));
    expect(document.querySelector('.report-note')).toBeNull();
  });

  it('writes signs nobody sees out in the names too', () => {
    world().show(card({}, { source: 'De\u200bmo', outside: 'model', foreign: ['Ma\u202eils'] }));
    expect(words()).toContain('De[U+200B]mo gives this to another AI model.');
    expect(words()).toContain('Ma[U+202E]ils');
  });

  it('runs once on a double click, offers Stop meanwhile, and the chat is read again', async () => {
    let end!: (value: CardPressed) => void;
    const w = world({ [ABILITY_IPC.press]: () => new Promise((resolve) => (end = resolve)) });
    w.show(card());
    const run = button('Do it')!;
    run.click();
    run.click();
    expect(w.invoke.mock.calls).toEqual([[ABILITY_IPC.press, { chat: 'c.md', id: 'a1', seen: seenOf(card().ask) }]]);
    button('Stop')!.click();
    expect(w.invoke).toHaveBeenLastCalledWith(ABILITY_IPC.stop, { chat: 'c.md', id: 'a1' });
    end({ kind: 'settled' });
    await vi.waitFor(() => expect(w.act).toHaveBeenCalledWith('reread'));
  });

  it('says why nothing ran, and keeps the card open', async () => {
    const w = world({ [ABILITY_IPC.press]: { kind: 'refused', why: 'private' } });
    w.show(card());
    button('Do it')!.click();
    await vi.waitFor(() => expect(words()).toContain('The chat has read something private since'));
    w.answers[ABILITY_IPC.press] = { kind: 'changed' };
    button('Do it')!.click();
    await vi.waitFor(() => expect(words()).toContain('This is different by now.'));
    expect(button('Discard')).toBeDefined();
  });

  it('a settled one says what came of it and has no button', () => {
    const w = world();
    const said = (entry: ChatCardEntry): string => (w.show(entry), expect(document.querySelectorAll('button')).toHaveLength(0), document.querySelector('[role=status]')!.textContent!);
    expect(said(card({ state: 'done', answer: 'ok' }))).toBe('Done');
    expect(said(card({ state: 'done', done: { ability: 'demo', title: 'x', brief: '1 tree', files: [] } }))).toBe('1 tree');
    expect(said(card({ state: 'failed', answer: 'Error: no soil' }))).toBe('This did not work: no soil');
    expect(said(card({ state: 'declined' }))).toBe('Discarded');
    expect(said(card({ state: 'unsure' }))).toBe('Interrupted. This may have been done.');
  });

  it('one that runs in the note is looked at: it runs, or the chat is read again', async () => {
    const w = world({ [ABILITY_IPC.look]: true });
    w.show(card({ state: 'running' }));
    await vi.waitFor(() => expect(w.invoke).toHaveBeenCalledWith(ABILITY_IPC.look, { chat: 'c.md', id: 'a1' }));
    expect(words()).toContain('Running');
    expect(w.act).not.toHaveBeenCalled();
    w.answers[ABILITY_IPC.look] = false;
    w.changed();
    await vi.waitFor(() => expect(w.act).toHaveBeenCalledWith('reread'));
  });
});

describe('the row of a thing', () => {
  it('stands once, as it is now, is read again on a change and hidden where it is gone', async () => {
    const w = world({ [ABILITY_IPC.thing]: { title: 'Orchard', state: '1 of 3 done' } });
    w.show(call(['t1']), call(['t1']));
    await vi.waitFor(() => expect(document.querySelector('.ability-thing')?.textContent).toBe('Orchard1 of 3 done'));
    const rows = document.querySelectorAll<HTMLButtonElement>('.ability-thing');
    expect(rows).toHaveLength(1);
    rows[0]!.click();
    expect(w.invoke).toHaveBeenLastCalledWith(ABILITY_IPC.openThing, { ability: 'demo', id: 't1' });
    w.answers[ABILITY_IPC.thing] = { title: 'Orchard', state: 'Done' };
    w.changed();
    await vi.waitFor(() => expect(rows[0]!.textContent).toBe('OrchardDone'));
    w.answers[ABILITY_IPC.thing] = null;
    w.changed();
    await vi.waitFor(() => expect(rows[0]!.hidden).toBe(true));
  });
});
