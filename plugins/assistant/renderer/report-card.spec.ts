// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConversationCardDrawn, ModelTurn } from '../../../shared/plugin-api/renderer';
import type { ChatToolEntry } from '../shared/chat-note.js';
import { LONG_ANSWER_CHARS, REPORT_IPC, type ReportFiled, type ReportLook } from '../shared/report.js';
import { ReportCards, reportCards, savable, saveCards } from './report-card';

const t = (key: string, params?: Record<string, unknown>): string => (params === undefined ? key : `${key}:${JSON.stringify(params)}`);
const LOOK: ReportLook = {
  place: { vaultId: 'v', path: 'Research/AI/Models.md' },
  why: 'Two are there.',
  folders: ['', 'Garden', 'Research'].map((path) => ({ vaultId: 'v', vault: 'Notes', path })),
  private: false,
  foreign: ['Web search'],
};
const REPORT: ChatToolEntry = { kind: 'report', id: 'r-1', vault: 'v', path: 'Research/AI/Models.md', text: 'SECRET TEXT', state: 'open' };
const turnOf = (text: string, tool: readonly ChatToolEntry[] = []): ModelTurn => ({ id: 'c.md#t3', chat: 'c.md', turn: { text, tool } }) as unknown as ModelTurn;

function world(at: ModelTurn, look: ReportLook | null = LOOK) {
  const taken = new Set<string>();
  const answers: { file: ReportFiled } = { file: { kind: 'filed', place: { vaultId: 'v', path: 'Garden/Models.md' }, added: false } };
  const invoke = vi.fn(async (channel: string, payload: unknown): Promise<unknown> => {
    const { place } = payload as { place: { path: string } };
    return channel === REPORT_IPC.look ? look : channel === REPORT_IPC.check ? (taken.has(place.path) ? 'taken' : 'free') : channel === REPORT_IPC.file ? answers.file : true;
  });
  const open = vi.fn();
  const api = {
    i18n: { t },
    backend: { invoke },
    documents: { active: () => ({ kind: 'text', vaultId: 'v', path: 'Garden/Beds.md' }), open },
    ui: { icon: (name: string) => Object.assign(document.createElement('i'), { title: name }), holdOverlay: () => () => undefined },
  } as unknown as ConstructorParameters<typeof ReportCards>[0];
  const act = vi.fn(async () => undefined);
  const cards = new ReportCards(api);
  const renderer = cards.renderer(['x']);
  const draw = (): HTMLElement => {
    const drawn = [...reportCards(at), ...saveCards(at)].map((card) => renderer.draw(card, { act } as never) as ConversationCardDrawn);
    document.body.replaceChildren(...drawn.map(({ node }) => node as HTMLElement));
    return document.body;
  };
  return { taken, answers, invoke, open, act, cards, draw, calls: (channel: string) => invoke.mock.calls.filter(([name]) => name === channel).map(([, payload]) => payload) };
}

const button = (label: string): HTMLButtonElement => [...document.querySelectorAll('button')].find((one) => one.textContent === label)!;
const name = (): HTMLInputElement => document.querySelector('.report-name')!;
const visible = (selector: string): string[] => [...document.querySelectorAll<HTMLElement>(selector)].filter((one) => !one.hidden).map((one) => one.textContent ?? '');
const type = (words: string): void => {
  name().value = words;
  name().dispatchEvent(new Event('input'));
};

beforeEach(() => document.body.replaceChildren());

describe('the question where a report goes', () => {
  it('shows folder, reason, name, what was read and two buttons, and no text of the report', async () => {
    world(turnOf('In short.', [REPORT])).draw();
    await vi.waitFor(() => expect(name()?.value).toBe('Models'));
    expect(document.querySelector('.report-folder')?.textContent).toBe('Research/AIassistant.report.new_folder');
    expect(visible('.report-note')).toEqual(['Two are there.']);
    expect(visible('.report-reads')).toEqual(['assistant.report.foreign:{"sources":"Web search"}']);
    expect(visible('.target-card-btn')).toEqual(['assistant.report.keep', 'assistant.report.create']);
    expect(document.body.textContent).not.toContain('SECRET TEXT');
  });

  it('files in the folder and under the name he chose, and the chat is read again', async () => {
    const w = world(turnOf('In short.', [REPORT]));
    w.draw();
    await vi.waitFor(() => expect(name()).not.toBeNull());
    document.querySelector<HTMLButtonElement>('.report-folder')!.click();
    expect(visible('.assistant-picker-row')).toEqual(['Research/AIassistant.report.new_folder · assistant.report.suggested', 'Notes', 'Garden', 'Research']);
    const filter = document.querySelector<HTMLInputElement>('.report-folders-filter input')!;
    filter.value = 'gard';
    filter.dispatchEvent(new Event('input'));
    filter.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(document.querySelector('.report-folders')).toBeNull();
    type('Mine');
    await vi.waitFor(() => expect(button('assistant.report.create').disabled).toBe(false));
    button('assistant.report.create').click();
    await vi.waitFor(() => expect(document.querySelector('.report-filed')).not.toBeNull());
    expect(w.calls(REPORT_IPC.file)).toEqual([{ chat: 'c.md', at: { id: 'r-1' }, place: { vaultId: 'v', path: 'Garden/Mine.md' }, add: false, told: { private: false, foreign: ['Web search'] } }]);
    expect(w.act).toHaveBeenCalledWith('reread');
    document.querySelector<HTMLButtonElement>('.report-filed')!.click();
    expect(w.open).toHaveBeenCalledWith('Garden/Models.md', undefined, { vaultId: 'v' });
  });

  it('a name that exists is said and offers to add to that note, keeping the caret in the field', async () => {
    const w = world(turnOf('In short.', [REPORT]));
    w.taken.add('Research/AI/Old.md');
    w.draw();
    await vi.waitFor(() => expect(name()).not.toBeNull());
    const field = name();
    type('Old');
    await vi.waitFor(() => expect(visible('.report-note')).toContain('assistant.report.taken'));
    expect(name()).toBe(field);
    button('assistant.report.add').click();
    await vi.waitFor(() => expect(w.calls(REPORT_IPC.file)).toEqual([expect.objectContaining({ add: true })]));
  });

  it('a note that came to the name meanwhile changes the button instead of being touched', async () => {
    const w = world(turnOf('In short.', [REPORT]));
    w.answers.file = { kind: 'moved', state: 'taken' };
    w.draw();
    await vi.waitFor(() => expect(button('assistant.report.create')?.disabled).toBe(false));
    button('assistant.report.create').click();
    await vi.waitFor(() => expect(button('assistant.report.add').disabled).toBe(false));
  });

  it('keeps what he typed when the chat is drawn again, and keep in the chat settles it', async () => {
    const w = world(turnOf('In short.', [REPORT]));
    w.draw();
    await vi.waitFor(() => expect(name()).not.toBeNull());
    type('Mine');
    w.draw();
    expect(name().value).toBe('Mine');
    await vi.waitFor(() => expect(button('assistant.report.keep').disabled).toBe(false));
    button('assistant.report.keep').click();
    await vi.waitFor(() => expect(w.act).toHaveBeenCalledWith('reread'));
    expect(w.calls(REPORT_IPC.keep)).toEqual([{ chat: 'c.md', at: { id: 'r-1' } }]);
  });
});

describe('an answer saved as a note', () => {
  it('stands unseen until its button opens it, and Cancel shuts it', async () => {
    const w = world(turnOf('Short words.'));
    w.draw();
    expect(document.querySelector<HTMLElement>('.report-slot')!.hidden).toBe(true);
    expect(w.invoke).not.toHaveBeenCalled();
    w.cards.save('c.md#t3.a');
    await vi.waitFor(() => expect(name()).not.toBeNull());
    expect(w.calls(REPORT_IPC.look)).toEqual([{ chat: 'c.md', at: { turn: 3, text: 'Short words.' }, near: { vaultId: 'v', path: 'Garden/Beds.md' } }]);
    button('assistant.report.cancel').click();
    expect(document.querySelector<HTMLElement>('.report-slot')!.hidden).toBe(true);
  });

  it('a long one with headings shows the button', () => {
    world(turnOf(`## a\n\n## b\n\n## c\n\n${'x'.repeat(LONG_ANSWER_CHARS)}`)).draw();
    expect(visible('button')).toEqual(['assistant.report.save']);
  });

  it('is not offered where a report waits or was filed; a filed one is a line, unless the changed note has one', () => {
    const filed = { ...REPORT, state: 'filed' } as ChatToolEntry;
    expect([savable(turnOf('a', [REPORT])), savable(turnOf('a', [filed])), savable(turnOf('')), savable(turnOf('a', [{ ...REPORT, state: 'kept' } as ChatToolEntry]))]).toEqual([false, false, false, true]);
    world(turnOf('a', [filed])).draw();
    expect(visible('.report-filed')).toEqual(['ModelsResearch/AI']);
    const step: ChatToolEntry = { kind: 'written', path: 'Research/AI/Models.md', sections: [], vault: 'v', step: 's', places: 1 };
    expect(reportCards(turnOf('a', [filed, step]))).toEqual([]);
  });
});
