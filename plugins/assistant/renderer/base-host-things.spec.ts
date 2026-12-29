// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { askOfTurn } from '../shared/ask-turn';
import { OPEN_THING_CHAT, THINGS_CHANGED } from '../shared/ability-card';
import { assistantWorld, chatNote, doc, settle, type WorldOptions } from './base-host-fixtures';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the spec stands in for the host
import { withResizeObserver } from '../../../src/app/conversation/host/composer-fixtures';

/** The chats of the things of an ability (ADR-0204), drawn by the base host. */
withResizeObserver({ beforeAll, afterAll });

let stop: (() => void) | null = null;
afterEach(() => {
  stop?.();
  stop = null;
  document.body.textContent = '';
});

const TAB = doc('demo://1', { kind: 'demo', vaultId: null });
const THINGS = { 'demo://1': { id: '1', title: 'Print a recipe' }, 'demo://2': { id: '2', title: 'Bake it' } };
const about = (title: string, updated: string, key: string): string => chatNote(title, updated).replace('---\n', `---\nabout: "${key}"\n`);

async function start(options: WorldOptions = {}) {
  const w = assistantWorld({ things: THINGS, ...options });
  stop = w.stop;
  w.mount();
  await settle();
  return w;
}
type World = Awaited<ReturnType<typeof start>>;
const marks = (w: World): readonly string[] => [...w.body.querySelectorAll('.composer-chips > .chip.lead .chip-name')].map((node) => node.textContent ?? '');
const takeOff = (w: World): void => w.body.querySelector<HTMLButtonElement>('.composer-chips > .chip.lead button')!.click();
const sent = (w: World) => askOfTurn(w.started.at(-1)!.turn);

describe('a chat beside a thing of an ability', () => {
  it('marks the thing of the tab above the message field, sends it along and belongs to it', async () => {
    const w = await start({ open: [TAB] });
    expect(marks(w)).toEqual(['Print a recipe']);
    expect(w.body.textContent).not.toContain('Attach a note or file');
    await w.ask('How far?');
    expect(sent(w)).toMatchObject({ about: 'demo::1', things: [{ ability: 'demo', id: '1' }], note: null });
  });

  it('takes a page over a file for the thing its plugin says it is, and any other file for a note', async () => {
    const page = doc('orders/1/order.md');
    const w = await start({ open: [doc('notes/a.md')], things: { [page.path]: { id: '1', title: 'Print a recipe' } } });
    const chips = (): readonly string[] => [...w.body.querySelectorAll('.composer-chips > .chip')].map((node) => node.textContent ?? '');
    expect(chips()).toEqual(['notes/a.md']);
    await w.open([page]);
    expect(chips()).toEqual(['Print a recipe']);
    await w.ask('How far?');
    expect(sent(w)).toMatchObject({ about: 'demo::1', things: [{ ability: 'demo', id: '1' }], note: null });
    await w.started.at(-1)!.answer();
    takeOff(w);
    expect(chips()).toEqual([]);
    await w.open([doc('notes/a.md')]);
    expect(chips()).toEqual(['notes/a.md']);
  });

  it('leaves a page a note while its thing cannot be read', async () => {
    const page = doc('orders/1/order.md');
    const things: Record<string, { id: string; title?: string }> = { [page.path]: { id: '1' } };
    const w = await start({ open: [page], things });
    await w.ask('Hm?');
    expect(sent(w)).toMatchObject({ note: { path: page.path } });
    await w.started.at(-1)!.answer();
    things[page.path] = { id: '1', title: 'Back' };
    await w.push(THINGS_CHANGED);
    expect(marks(w)).toEqual(['Back']);
    await w.ask('And now?');
    expect(sent(w).note).toBeNull();
  });

  it('leaves out what he took off, until he looks at another one', async () => {
    const w = await start({ open: [TAB] });
    takeOff(w);
    expect(marks(w)).toEqual([]);
    await w.ask('In general?');
    expect(sent(w).about).toBeUndefined();
    expect(sent(w).things).toBeUndefined();
    await w.started.at(-1)!.answer();
    expect(marks(w)).toEqual([]);
    await w.open([doc('demo://2', { kind: 'demo', vaultId: null })]);
    expect(marks(w)).toEqual(['Bake it']);
    await w.open([TAB]);
    expect(marks(w)).toEqual(['Print a recipe']);
  });

  it('stays the chat of its thing while he looks elsewhere, and carries both', async () => {
    const w = await start({ notes: { 'chats/a.md': about('Alpha', '2026-12-01T10:00:00', 'demo::1') } });
    await w.select('chats/a.md');
    expect(marks(w)).toEqual(['Print a recipe']);
    await w.open([doc('demo://2', { kind: 'demo', vaultId: null })]);
    expect(marks(w)).toEqual(['Print a recipe', 'Bake it']);
    await w.ask('And?');
    expect(sent(w)).toMatchObject({ chatPath: 'chats/a.md', things: [{ id: '1' }, { id: '2' }] });
    expect(sent(w).about).toBeUndefined();
  });

  it('carries what was marked at Send, whatever he opens or takes off while the message is made', async () => {
    const w = await start({ open: [TAB] });
    const release = w.holdFiles();
    w.attach('notes/plan.md');
    await w.ask('How far?');
    expect(w.started).toHaveLength(0);
    await w.open([doc('demo://2', { kind: 'demo', vaultId: null })]);
    await release();
    expect(sent(w)).toMatchObject({ about: 'demo::1', things: [{ ability: 'demo', id: '1' }] });
    expect(sent(w).things).toHaveLength(1);
  });

  it('keeps the words of a chat he had not sent when the plugin opens another one', async () => {
    const w = await start({ notes: { 'chats/a.md': about('Alpha', '2026-12-01T10:00:00', 'demo::1') } });
    await w.select(null);
    w.type('Half a thought');
    await w.push(OPEN_THING_CHAT, { ability: 'demo', id: '1' });
    expect(w.typed()).toBe('');
    w.actions.querySelector<HTMLButtonElement>('.chat-back')!.click();
    await settle();
    expect(w.typed()).toBe('Half a thought');
    await w.push(OPEN_THING_CHAT, { ability: 'demo', id: '1' });
    w.type('About the recipe');
    await w.push(OPEN_THING_CHAT, { ability: 'demo', id: '2' });
    expect(w.typed()).toBe('');
    w.type('About baking');
    await w.push(OPEN_THING_CHAT, { ability: 'demo', id: '1' });
    expect(w.typed()).toBe('About the recipe');
  });

  it('marks nothing that is gone, and marks it once it is there', async () => {
    const things: Record<string, { id: string; title?: string }> = { 'demo://1': { id: '1' } };
    const w = await start({ open: [TAB], things });
    expect(marks(w)).toEqual([]);
    await w.ask('Hm?');
    expect(sent(w).things).toBeUndefined();
    await w.started.at(-1)!.answer();
    things['demo://1'] = { id: '1', title: 'Back' };
    await w.push(THINGS_CHANGED);
    expect(marks(w)).toEqual(['Back']);
  });

  it('is opened by the plugin: the newest of the thing, or a new one that belongs to it', async () => {
    const w = await start({ notes: { 'chats/a.md': about('Alpha', '2026-12-01T10:00:00', 'demo::1'), 'chats/b.md': about('Beta', '2026-12-02T10:00:00', 'demo::1') } });
    await w.push(OPEN_THING_CHAT, { ability: 'demo', id: '1' });
    expect([w.shows('A of Beta'), marks(w)]).toEqual([true, ['Print a recipe']]);
    await w.push(OPEN_THING_CHAT, { ability: 'demo', id: '2' });
    expect([w.shows('A of Beta'), marks(w)]).toEqual([false, ['Bake it']]);
    await w.ask('Begin.');
    expect(sent(w)).toMatchObject({ chatPath: null, about: 'demo::2', things: [{ id: '2' }] });
    await w.push(OPEN_THING_CHAT, { ability: 'demo', id: '1' });
    expect([w.toasts.length, w.shows('Begin.')]).toEqual([1, true]);
  });

  it('hands nothing of its thing to a new chat he begins after it', async () => {
    const w = await start();
    await w.push(OPEN_THING_CHAT, { ability: 'demo', id: '2' });
    await w.select(null);
    expect(marks(w)).toEqual([]);
    await w.ask('Else?');
    expect([sent(w).about, sent(w).things]).toEqual([undefined, undefined]);
  });

  it('stands in the list under its thing, or names it', async () => {
    const w = await start({ open: [TAB], notes: { 'chats/a.md': about('Alpha', '2026-12-01T10:00:00', 'demo::1'), 'chats/b.md': about('Beta', '2026-12-02T10:00:00', 'demo::2'), 'chats/c.md': about('Gone', '2026-12-03T10:00:00', 'demo::9') } });
    const chats = await w.targets().find(({ id }) => id === 'assistant.chat')!.chats!();
    expect(chats.map(({ title, group, about: names }) => [title, group, names]).sort()).toEqual([['Alpha', 'Print a recipe', ''], ['Beta', undefined, 'Bake it'], ['Gone', undefined, '']]);
  });
});
