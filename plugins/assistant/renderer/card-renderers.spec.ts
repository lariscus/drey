// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- a spec draws the real card; the plugin itself gets it as `api.ui.createDecisionCard`
import { createDecisionCard } from '../../../libs/cards/src/decision-card';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the spec stands in for the host, which owns the catalog at runtime
import { i18n } from '../../../shared/i18n';
import type { ConversationCard, ConversationCardContext, ConversationCardDrawn, ConversationCardRenderer, DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { assistantCardRenderers, CARD_RENDERER, MODEL_CHAT } from './card-renderers';
import { ReportCards } from './report-card';

/**
 * req-942 (SDK 1.167): the Assistant's own rows as card renderers — each draws what its own thread draws, from the
 * card's data, in the plugin's namespace; the questions share one Send that goes out as the card's `answer` and rests
 * while a turn runs.
 */

const QUESTIONS = [
  { q: 'Platform?', options: ['macOS', 'Linux'] },
  { q: 'Keeper?', options: ['Family', 'Squirrel'] },
];

function setup() {
  const search = { ready: true };
  const opened: string[] = [];
  const kept: string[] = [];
  const api = {
    i18n: { t: (key: string, params?: Record<string, unknown>) => (params === undefined ? key : `${key}:${JSON.stringify(params)}`), formatNumber: String },
    documents: { open: (path: string) => (opened.push(path), Promise.resolve()) },
    backend: { invoke: () => Promise.resolve([]), on: () => () => undefined },
    editor: { openHandOver: () => undefined },
    commands: { run: (id: string, payload: unknown) => (opened.push(`${id} ${JSON.stringify(payload)}`), Promise.resolve()) },
    ui: {
      icon: () => document.createElement('span'),
      createDecisionCard: (view: never, callbacks: never) => createDecisionCard(view, { t: i18n.t.bind(i18n), icon: () => document.createElement('i') }, callbacks),
      viewProposals: { keep: (view: { label: string }) => (kept.push(view.label), Promise.resolve({ ok: true })) },
    },
  } as unknown as DreyPluginApi;
  const renderers = new Map(assistantCardRenderers(api, { searchReady: () => search.ready, refreshWeb: async () => undefined, subscribe: () => () => undefined }, new ReportCards(api)).map((renderer) => [renderer.id, renderer]));
  const acted: [string, string | undefined, string][] = [];
  let busy = false;
  let redraws = 0;
  /** A thread's context: what it acts on is recorded under its name (review of req-942: two threads on screen). */
  const contextOf = (thread: string): ConversationCardContext => ({
    act: (actionId, value) => (acted.push([actionId, value, thread]), Promise.resolve()),
    busy: () => busy,
    rerender: () => void (redraws += 1),
  });
  const context = contextOf('main');
  const card = (renderer: string, data: unknown): ConversationCard => ({ id: 'p-1', kind: 'card', text: '', render: { renderer, data } });
  const drawn = (renderer: string, data: unknown, on: ConversationCardContext = context): ConversationCardDrawn =>
    (renderers.get(renderer) as ConversationCardRenderer).draw(card(renderer, data), on);
  const draw = (renderer: string, data: unknown, on?: ConversationCardContext): HTMLElement => drawn(renderer, data, on).node;
  const version = (renderer: string, data: unknown): string => renderers.get(renderer)?.version?.(card(renderer, data)) ?? '';
  return { search, renderers, draw, drawn, contextOf, version, acted, opened, kept, redraws: () => redraws, setBusy: (on: boolean) => void (busy = on) };
}

describe("the Assistant's rows as card renderers (req-942)", () => {
  it('below an answer that lacked the web: the press goes to the chat, or to the settings while no search is set up', () => {
    const { draw, version, search, acted, opened, setBusy } = setup();
    const button = draw(CARD_RENDERER.web, { keep: false }) as HTMLButtonElement;
    expect(button.textContent).toBe('assistant.web.ask_again');
    button.click();
    draw(CARD_RENDERER.web, { keep: true }).click();
    expect(acted.map(([action, value]) => [action, value])).toEqual([['web', 'replace'], ['web', 'keep']]);
    const before = version(CARD_RENDERER.web, { keep: false });
    setBusy(true);
    expect((draw(CARD_RENDERER.web, { keep: false }) as HTMLButtonElement).disabled).toBe(true);
    expect(version(CARD_RENDERER.web, { keep: false })).not.toBe(before);
    search.ready = false;
    const settings = draw(CARD_RENDERER.web, { keep: false }) as HTMLButtonElement;
    expect([settings.textContent, settings.disabled]).toEqual(['assistant.web.set_up', false]);
    settings.click();
    expect(opened).toEqual(['settings.open {"category":"web"}']);
  });

  it('what an answer left beside a note is one line with the note and its counts, and a click opens the note', () => {
    const { draw, acted } = setup();
    const node = draw(CARD_RENDERER.left, { path: 'home:trips/reisen.md', proposals: 2, questions: 1, comments: 0 });
    expect(node.querySelector('.changed-note-name')!.textContent).toBe('reisen.md');
    expect(node.querySelector('.changed-note-count')!.textContent).toMatch(/^assistant\.thread\.left\.proposals.*, assistant\.thread\.left\.questions[^,]*$/);
    node.querySelector('button')!.click();
    expect(acted.map(([action]) => action)).toEqual(['open']);
  });

  it('registers every renderer in its own namespace', () => {
    const { renderers } = setup();
    expect([...renderers.keys()].sort()).toEqual(Object.values(CARD_RENDERER).sort());
    expect([...renderers.keys()].every((id) => id.startsWith('assistant.'))).toBe(true);
  });

  it("names the Assistant's own chat, which no plugin registers as a target, so its cards are drawn (req-943)", () => {
    const { renderers } = setup();
    expect([...renderers.values()].every((renderer) => renderer.targets?.includes(MODEL_CHAT) === true)).toBe(true);
  });

  it('draws the vault-context chip, which folds open on a click and opens a cited note', () => {
    const s = setup();
    const data = { key: 'chat#t1', context: [{ path: 'notes/plan.md', heading: 'Goals', line: 3 }], status: null };
    const closed = s.draw(CARD_RENDERER.context, data);
    expect(closed.textContent).toBe('assistant.context_chip.sections:{"count":1}');
    expect(s.version(CARD_RENDERER.context, data)).toBe('false');
    closed.querySelector<HTMLButtonElement>('.tool-chip-summary')!.click();
    expect(s.redraws()).toBe(1);
    expect(s.version(CARD_RENDERER.context, data)).toBe('true');
    s.draw(CARD_RENDERER.context, data).querySelector<HTMLButtonElement>('.context-cite')!.click();
    expect(s.opened).toEqual(['notes/plan.md']);
  });

  it('draws the task block and the written-in-section line from their data', () => {
    const s = setup();
    const record = { path: 'a.md', vaultId: 'v', line: 2, text: 'Call the gardener', done: false, kind: 'checkbox', heading: null, tags: [], due: null, priority: null };
    const block = s.draw(CARD_RENDERER.tasks, { records: [record], truncated: 0, filter: ['open'] });
    expect(block.classList.contains('task-block')).toBe(true);
    expect(block.textContent).toContain('Call the gardener');
    expect(s.draw(CARD_RENDERER.written, { section: 'Goals', phase: 'done' }).textContent).toContain('assistant.thread.written');
  });

  it('draws the view a turn proposed; Keep hands it to the host, and the card redraws as kept', async () => {
    const s = setup();
    const data = { id: 'chat#t2', view: { label: 'Writing', layout: {}, plan: { columns: [] }, sentence: 'For writing.' } };
    const before = s.version(CARD_RENDERER.view, data);
    s.draw(CARD_RENDERER.view, data).querySelector<HTMLButtonElement>('.target-card-btn.primary')!.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(s.kept).toEqual(['Writing']);
    expect(s.version(CARD_RENDERER.view, data)).not.toBe(before);
    expect(s.draw(CARD_RENDERER.view, data).querySelector('.view-card-actions')).toBeNull();
  });

  it("shares one Send across a turn's questions: it goes out as the card's answer, and rests while a turn runs", async () => {
    const s = setup();
    const first = s.draw(CARD_RENDERER.question, { group: 'chat#t3', questions: QUESTIONS, qi: 0, state: 'open' });
    first.querySelectorAll<HTMLElement>('.dc-option')[1]!.click();
    const send = { group: 'chat#t3', questions: QUESTIONS };
    expect(s.version(CARD_RENDERER.send, send)).toBe('[1,false,false]');
    s.setBusy(true);
    expect(s.draw(CARD_RENDERER.send, send).querySelector<HTMLButtonElement>('.question-send')!.disabled).toBe(true);
    s.setBusy(false);
    s.draw(CARD_RENDERER.send, send).querySelector<HTMLButtonElement>('.question-send')!.click();
    await Promise.resolve();
    expect(s.acted).toHaveLength(1);
    const [action, value] = s.acted[0]!;
    expect(action).toBe('answer');
    expect(s.acted[0]![2]).toBe('main');
    const sent = JSON.parse(value!) as { text: string; answers: { q: string }[] };
    expect(sent.text).toBe('> Platform?\nLinux');
    expect(sent.answers.map((answer) => answer.q)).toEqual(['Platform?']);
  });
});

describe('review of req-942: each card answers to the thread that drew it', () => {
  it("two threads' questions on screen: each Send reaches its own thread only, whichever was drawn last", async () => {
    const s = setup();
    const one = s.contextOf('one');
    const two = s.contextOf('two');
    s.draw(CARD_RENDERER.question, { group: 'a#t0', questions: QUESTIONS, qi: 0, state: 'open' }, one).querySelectorAll<HTMLElement>('.dc-option')[0]!.click();
    const sendOne = s.draw(CARD_RENDERER.send, { group: 'a#t0', questions: QUESTIONS }, one);
    s.draw(CARD_RENDERER.question, { group: 'b#t0', questions: QUESTIONS, qi: 0, state: 'open' }, two).querySelectorAll<HTMLElement>('.dc-option')[1]!.click();
    const sendTwo = s.draw(CARD_RENDERER.send, { group: 'b#t0', questions: QUESTIONS }, two);
    sendOne.querySelector<HTMLButtonElement>('.question-send')!.click();
    await Promise.resolve();
    sendTwo.querySelector<HTMLButtonElement>('.question-send')!.click();
    await Promise.resolve();
    expect(s.acted.map((entry) => entry[2])).toEqual(['one', 'two']);
  });

  it('a card that leaves lets go: an open question card gives back its handle, and a turn with no card left rests its Send', () => {
    const s = setup();
    const data = { group: 'c#t0', questions: QUESTIONS, qi: 0, state: 'open' };
    const first = s.drawn(CARD_RENDERER.question, data);
    expect(s.draw(CARD_RENDERER.question, data)).toBe(first.node);
    first.destroy?.();
    expect(s.draw(CARD_RENDERER.question, data)).not.toBe(first.node);
    const send = s.drawn(CARD_RENDERER.send, { group: 'd#t0', questions: QUESTIONS });
    send.destroy?.();
    expect(s.version(CARD_RENDERER.send, { group: 'd#t0', questions: QUESTIONS })).toBe('[0,false,true]');
  });

  it('checks the data before it draws: a shape it does not draw throws, so the host shows the text', () => {
    const s = setup();
    expect(() => s.draw(CARD_RENDERER.send, { group: 'x', questions: 'not a list' })).toThrow(/send data/);
    expect(() => s.draw(CARD_RENDERER.question, { group: 'x', questions: QUESTIONS, qi: 9, state: 'open' })).toThrow(/question data/);
    expect(() => s.draw(CARD_RENDERER.context, { key: 'k', context: [{ path: 1 }], status: null })).toThrow(/context data/);
    expect(() => s.draw(CARD_RENDERER.tasks, null)).toThrow(/tasks data/);
  });
});
