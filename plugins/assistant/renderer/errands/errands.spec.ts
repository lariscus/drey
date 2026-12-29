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
  const [changed, confirmed, nth]: [string[], string[], (readonly [number, number])[]] = [[], [], []];
  const answers: ((went: boolean) => void)[] = [];
  const runner = new ErrandRunner(errands, {
    foreign: async () => on.foreign,
    confirm: async (place) => (confirmed.push(place.line), on.agrees),
    changed: (place) => changed.push(place.line),
    send: (errand, into) => {
      nth.push([errand.place.nth, errand.place.of]);
      sent.push({ words: errand.words, into, seen: errand.place.seen === true });
      return new Promise((resolve) => answers.push((went) => resolve(went ? `chat-${sent.length}` : null)));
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
  return { on, docs, errands, menu, menus, started, runner, sent, nth, changed, confirmed, places, settle, answer: (went = true) => answers.shift()!(went) };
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
    expect(w.errands.reasons({ vaultId: null, path: 'Untitled.md' }, found)[0]).toBe('assistant.errand.unsaved');
    w.on.llm = false;
    expect(w.errands.reasons({ vaultId: 'v', path: 'reise.md' }, found)[0]).toBe('assistant.errand.off');
  });
});

describe('the cost of a long note', () => {
  it('is one search for a text, whoever asks, and a new one once the names are others', () => {
    let trees = 0;
    const errands = new OpenErrands({ documents: () => [], llmEnabled: () => true, treeOf: (text) => ((trees += 1), markdownTree(text)), ownNote: () => false });
    errands.names = errandNames('Fennek', '');
    const found = errands.in(TRIP);
    expect([errands.in(`${TRIP} `).length, errands.in(TRIP) === found, trees]).toEqual([2, true, 2]);
    errands.names = errandNames('Juno', '');
    expect([errands.in(TRIP).map(({ words }) => words), trees]).toEqual([['such das'], 3]);
  });

  it('does not grow by itself with the number of errands', () => {
    const w = world([{ vaultId: 'v', path: 'reise.md', kind: 'text', buffer: '- !fennek such das\n'.repeat(3000) }]);
    let read = 0;
    const found = w.errands.in(w.docs[0]!.buffer).map((one) => ({ ...one, get line() { read += 1; return one.line; } }));
    expect(w.errands.reasons(w.docs[0]!, found)).toHaveLength(3000);
    expect(read).toBeLessThan(10_000);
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

  it('ends all that wait when he stops one or nothing goes out, also what he pressed by itself', async () => {
    const w = world([{ vaultId: 'v', path: 'reise.md', kind: 'text', buffer: `${TRIP}- !pia noch eins\n` }]);
    const done = w.runner.start(w.places().slice(0, 2));
    void w.runner.start([w.places()[2]!]);
    await w.settle();
    w.answer(false);
    await done;
    expect(w.sent).toHaveLength(1);
    expect(w.places().map((place) => w.errands.isRunning(place))).toEqual([false, false, false]);
    void w.runner.start([w.places()[1]!]);
    await w.settle();
    expect(w.sent[1]).toMatchObject({ words: 'such das', into: null });
  });

  it('goes on after a line that changed, and after his no to one', async () => {
    const w = world();
    const [first, second] = w.places();
    w.docs[0] = { ...w.docs[0]!, buffer: TRIP.replace('Abfahrten', 'Konten') };
    void w.runner.start([first!, second!]);
    await w.settle();
    expect([w.changed, w.sent.map(({ words }) => words)]).toEqual([[first!.line], ['such das']]);
  });

  it('does every one of several equal lines, also when the result of one is not written', async () => {
    const line = '- !fennek such eine Quelle\n';
    const w = world([{ vaultId: 'v', path: 'reise.md', kind: 'text', buffer: `${line}A\n${line}B\n${line}` }]);
    const done = w.runner.start(w.places());
    await w.settle();
    w.docs[0] = { ...w.docs[0]!, buffer: `- eins\nA\n${line}B\n${line}` };
    expect(w.errands.isRunning(w.places()[1]!)).toBe(true);
    w.answer();
    await w.settle();
    expect(w.places().map((place) => w.errands.isRunning(place))).toEqual([true, true]);
    w.answer(); // answered in words alone: its line still stands
    await w.settle();
    w.docs[0] = { ...w.docs[0]!, buffer: `- eins\nA\n${line}B\n- drei\n` };
    w.answer();
    await done;
    expect([w.sent.length, w.nth, w.changed]).toEqual([3, [[0, 3], [0, 2], [1, 2]], []]);
    expect(w.places().map((place) => w.errands.isRunning(place))).toEqual([false]);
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
