// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createDecisionCard } from '../../../../libs/cards/src/decision-card';
import { createQuestionCard } from '../../../../libs/cards/src/question-card';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the fault lies between the plugin's cards and the base's transcript, so the spec runs both
import { assistantWorld, settle, type DrawnParts } from '../../../../plugins/assistant/renderer/base-host-fixtures';
import { i18n } from '../../../../shared/i18n';
import type { ConversationCardRenderer, TranscriptEntry } from '../../../../shared/plugin-api/renderer';
import { createTranscript, type TranscriptDeps } from '../../transcript';
import { CardRenderersService } from '../card-renderers.service';
import { withResizeObserver } from './composer-fixtures';

/** The Assistant's question cards in the base host's thread, drawn by the app's transcript and the plugin's renderers. */
withResizeObserver({ beforeAll, afterAll });

const icon = (): SVGSVGElement => document.createElementNS('http://www.w3.org/2000/svg', 'svg');

/** What a thread is drawn with: the app's transcript, its question card and the plugins' card renderers; `told` hears each update. */
function drawnParts(told: (entries: readonly TranscriptEntry[]) => void): DrawnParts {
  const renderers = new CardRenderersService();
  const deps: TranscriptDeps = { highlight: () => Promise.resolve(null), t: i18n.t.bind(i18n), formatDayDate: (date, now) => i18n.formatDayDate(date, now), formatTime: (date) => i18n.formatTime(date), icon };
  return {
    ui: {
      icon,
      createDecisionCard: (view, callbacks, begun) => createDecisionCard(view, { t: i18n.t.bind(i18n), icon }, callbacks, begun),
      createQuestionCard: (view, callbacks) => createQuestionCard(view, { t: i18n.t.bind(i18n) }, callbacks),
      createTranscript: (options) => {
        const transcript = createTranscript(deps, options?.look === undefined ? {} : { look: options.look });
        return { ...transcript, update: (entries) => (told(entries), transcript.update(entries)) };
      },
    },
    conversations: (pluginId: string) => ({
      registerCardRenderer: (renderer: ConversationCardRenderer) => renderers.register(pluginId, renderer),
      cardRenderer: (id: string, target: string) => renderers.get(id, target, target.startsWith('assistant.') ? 'assistant' : null),
      onCardRenderers: (listener: () => void) => renderers.onChange(listener),
    }),
  };
}

let stop: (() => void) | null = null;
afterEach(() => {
  stop?.();
  stop = null;
  document.body.textContent = '';
});

async function start(notes: Readonly<Record<string, string>>) {
  const w = assistantWorld({ notes, drawn: drawnParts });
  stop = w.stop;
  w.mount();
  await settle();
  return w;
}

describe('his answers to question cards (D-306)', () => {
  const now = new Date();
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const CHAT = `chats/${day}-q.md`;
  const questions = [
    { q: 'Platform?', options: ['macOS', 'Linux'] },
    { q: 'Keeper?', options: ['Family', 'Squirrel'] },
    { q: 'Visit?', options: ['Timer', 'Command'] },
  ];
  const note = `---\nkind: chat\ntitle: Chestnut\nupdated: ${day}T12:00:00\n---\n\n## User\n\nWhat is open?\n\n## Pia\n<!-- drey: ${JSON.stringify({ questions })} -->\n\nThree things.\n`;
  const OTHER = `---\nkind: chat\ntitle: Other\nupdated: 2026-01-01T10:00:00\n---\n\n## User\n\nHi\n\n## Pia\n\nHello.\n`;

  it('the answered card and the questions he left stay: after the answer, the next turn, a reload, and the chat opened again', async () => {
    const w = await start({ [CHAT]: note, 'chats/other.md': OTHER });
    const thread = (): string[] => [...w.body.querySelectorAll('.tx-column > *')].flatMap((node) => (node.matches('.qc.is-answered') ? ['answered'] : node.matches('.dc') ? ['open'] : node.matches('.question-left') ? [`left ${node.textContent}`] : node.matches('.question-send-bar') ? ['send'] : []));
    expect(thread()).toEqual(['open', 'open', 'open', 'send']);
    w.body.querySelector<HTMLElement>('.dc .dc-option')!.click();
    await settle();
    w.body.querySelector<HTMLButtonElement>('.question-send')!.click();
    await settle();
    expect(w.started).toHaveLength(1);
    const closed = ['answered', 'left Keeper?', 'left Visit?'];
    await w.started[0]!.answer('Agreed.', { answers: [{ q: 'Platform?', ticks: [0] }] });
    expect(thread()).toEqual(closed);
    expect(w.body.querySelector('.qc.is-answered')?.textContent).toContain('macOS');
    await w.ask('What else?');
    await w.started[1]!.answer('Nothing.');
    expect(thread()).toEqual(closed);
    await w.select('chats/other.md');
    expect(thread()).toEqual([]);
    await w.select(CHAT);
    expect(thread()).toEqual(closed);
    const notes = Object.fromEntries(w.notes);
    w.stop();
    document.body.textContent = '';
    const again = await start(notes);
    await again.select(CHAT);
    expect([...again.body.querySelectorAll('.qc.is-answered, .question-left')]).toHaveLength(3);
  });
});
