import { describe, expect, it, vi } from 'vitest';
import type { MetaBarMenu } from '../../../../shared/plugin-api/renderer';
import { errandNames, placeOf, type ErrandPlace } from '../../../../shared/errands';
import { ErrandMenu } from './errand-menu.js';
import { ErrandRunner } from './errand-runner.js';
import { markdownTree } from '../../../../shared/markdown/tree';
import { OpenErrands, type ErrandDoc } from './open-errands.js';

const TRIP = '# Reise\n\n- Fähre: !fennek trag die Abfahrten ein\n- (!pia such das)\n';

function world(docs: ErrandDoc[] = [{ vaultId: 'v', path: 'reise.md', kind: 'text', buffer: TRIP }]) {
  const on = { llm: true, foreign: false, agrees: true };
  const errands = new OpenErrands({ documents: () => docs, llmEnabled: () => on.llm, treeOf: markdownTree, ownNote: (path) => path.startsWith('chats/') });
  errands.names = errandNames('Pia', 'Fennek');
  const menus = new Map<string, MetaBarMenu>();
  const started: (readonly ErrandPlace[])[] = [];
  const menu = new ErrandMenu(errands, {
    t: (key) => key,
    setMenu: (vaultId, path, one) => void (one === null ? menus.delete(`${vaultId}:${path}`) : menus.set(`${vaultId}:${path}`, one)),
    foreign: () => on.foreign,
    start: (places) => started.push(places),
  });
  const sent: { readonly words: string; readonly into: string | null; readonly seen: boolean }[] = [];
  const [changed, confirmed]: [string[], string[]] = [[], []];
  const answers: (() => void)[] = [];
  const runner = new ErrandRunner(errands, {
    foreign: async () => on.foreign,
    confirm: async (place) => (confirmed.push(place.line), on.agrees),
    changed: (place) => changed.push(place.line),
    send: (errand, into) => {
      sent.push({ words: errand.words, into, seen: errand.place.seen === true });
      return new Promise((resolve) => answers.push(() => resolve(`chat-${sent.length}`)));
    },
    redraw: () => menu.refresh(),
  });
  const places = (index = 0): readonly ErrandPlace[] => {
    const doc = docs[index]!;
    const found = errands.in(doc.buffer);
    return found.map((_errand, at) => placeOf({ vaultId: doc.vaultId!, path: doc.path }, found, at));
  };
  const settle = async (): Promise<void> => {
    for (let round = 0; round < 10; round++) {
      await Promise.resolve();
    }
  };
  return { on, docs, errands, menu, menus, started, runner, sent, changed, confirmed, places, settle, answer: () => answers.shift()!() };
}

describe('where errands stand', () => {
  it('is an open Markdown note of his, not a chat, a read-only file or another kind of tab', () => {
    const base = { vaultId: 'v', kind: 'text', buffer: TRIP };
    const w = world([{ ...base, path: 'a.md' }, { ...base, path: 'chats/x.md' }, { ...base, path: 'b.md', readOnly: true }, { ...base, path: 'c.csv' }, { ...base, path: 'd.md', kind: 'drawio' }]);
    expect(w.errands.notes().map(({ path }) => path)).toEqual(['a.md']);
    expect(w.errands.docAt('chats/x.md', 'v')).toBeNull();
  });

  it('cannot start in a note that was never saved, nor while the model is off, and says which', () => {
    const w = world([{ vaultId: null, path: 'Untitled.md', kind: 'text', buffer: TRIP }]);
    const found = w.errands.in(TRIP);
    expect(w.errands.reason({ vaultId: null, path: 'Untitled.md' }, found, 0)).toBe('assistant.errand.unsaved');
    w.on.llm = false;
    expect(w.errands.reason({ vaultId: 'v', path: 'reise.md' }, found, 0)).toBe('assistant.errand.off');
  });
});

describe('the menu in the head', () => {
  it('counts the errands, says each in full and starts one or all', () => {
    const w = world();
    w.menu.refresh();
    const menu = w.menus.get('v:reise.md')!;
    expect(menu.params).toEqual({ count: 2 });
    expect(menu.groups.map((group) => group.map(({ text, count }) => [text, count]))).toEqual([[['assistant.errand.start_all', 2]], [['trag die Abfahrten ein', undefined], ['such das', undefined]]]);
    menu.groups[0]![0]!.run();
    menu.groups[1]![1]!.run();
    expect(w.started).toEqual([w.places(), [w.places()[1]]]);
  });

  it('has no Start all in a folder with text from others, nor for one errand, and goes with the last errand', () => {
    const w = world();
    w.on.foreign = true;
    w.menu.refresh();
    expect(w.menus.get('v:reise.md')!.groups).toHaveLength(1);
    w.docs[0] = { ...w.docs[0]!, buffer: 'Fertig' };
    w.menu.refresh();
    expect(w.menus.size).toBe(0);
  });
});

describe('a press', () => {
  it('sends the errand of the line he saw, and the marks say that it runs until the answer stands', async () => {
    const w = world();
    const done = w.runner.start([w.places()[0]!]);
    await w.settle();
    expect(w.sent).toEqual([{ words: 'trag die Abfahrten ein', into: null, seen: false }]);
    expect(w.menus.get('v:reise.md')!.groups[1]![0]!.disabled).toBe('assistant.errand.running');
    void w.runner.start([w.places()[0]!]);
    w.answer();
    await done;
    await w.settle();
    expect(w.sent).toHaveLength(1);
    expect(w.errands.isRunning(w.places()[0]!)).toBe(false);
  });

  it('does several one after the other in one chat, each found again in the text the one before left', async () => {
    const w = world();
    const done = w.runner.start(w.places());
    await w.settle();
    expect(w.sent).toHaveLength(1);
    w.docs[0] = { ...w.docs[0]!, buffer: TRIP.replace('!fennek trag die Abfahrten ein', 'um 12:40\nNeue Zeile') };
    w.answer();
    await w.settle();
    expect(w.sent[1]).toEqual({ words: 'such das', into: 'chat-1', seen: false });
    w.answer();
    await done;
  });

  it('sends nothing when the line changed, and says so', async () => {
    const w = world();
    const [place] = w.places();
    w.docs[0] = { ...w.docs[0]!, buffer: TRIP.replace('Abfahrten', 'Konten') };
    await w.runner.start([place!]);
    expect([w.sent, w.changed]).toEqual([[], [place!.line]]);
  });

  it('asks with the whole line in a folder with text from others, and sends nothing without his yes', async () => {
    const w = world();
    w.on.foreign = true;
    w.on.agrees = false;
    await w.runner.start([w.places()[0]!]);
    expect([w.confirmed, w.sent]).toEqual([['- Fähre: !fennek trag die Abfahrten ein'], []]);
    w.on.agrees = true;
    const done = w.runner.start([w.places()[0]!]);
    await w.settle();
    expect(w.sent[0]!.seen).toBe(true);
    w.answer();
    await done;
  });

  it('goes on with the next one after a failure', async () => {
    const w = world();
    const send = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue('c');
    const runner = new ErrandRunner(w.errands, { foreign: async () => false, confirm: async () => true, changed: () => undefined, send, redraw: () => undefined });
    await runner.start([w.places()[0]!]).catch(() => undefined);
    await runner.start([w.places()[0]!]);
    expect(send).toHaveBeenCalledTimes(2);
  });
});
