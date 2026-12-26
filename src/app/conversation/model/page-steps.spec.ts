import { describe, expect, it } from 'vitest';
import type { ChatNoteTurn } from '../../../../shared/conversation';
import { createI18n, loadCatalog } from '../../../../shared/i18n';
import type { WebTabPage } from '../../../../shared/plugin-api/web-tabs';
import { applyToolStep } from './streaming';
import { ChatMessages, turnMessages } from './turn-messages';

const i18n = createI18n({ locale: 'en', catalog: loadCatalog('en') });
const t = i18n.t.bind(i18n);
const ARGS = '{"url":"https://ferries.example/fares"}';
const page: WebTabPage = { site: 'ferries.example', address: 'https://ferries.example/fares', title: 'Norderwiek Ferries', state: 'opened', plain: 'no-text' };

function live(shown: WebTabPage): unknown {
  const call = { id: 'c', name: 'web_fetch', argsJson: ARGS };
  const tools = applyToolStep(applyToolStep([], { phase: 'start', ...call }), { phase: 'page', ...call, page: shown });
  const messages = new ChatMessages(t, undefined, ({ id }) => [{ id: `${id}.page`, kind: 'card', text: 'card' }]).live(null, null, { question: null, streaming: { taskId: 'x', text: '', reasoning: '', tools } });
  return { rows: messages[0]?.steps?.tools.map((tool) => [tool.name, tool.target, tool.result, tool.state]), cards: messages[0]?.cards?.length };
}

describe('the rows of a page read in a tab', () => {
  it('say while it runs how plain reading ended, that the tab is open, and why it waits', () => {
    const plain = ['Fetched', 'ferries.example', 'no text without scripts', 'done'];
    expect(live(page)).toEqual({ rows: [plain, ['Opened in a tab', 'Norderwiek Ferries', undefined, 'running']], cards: 1 });
    expect(live({ ...page, state: 'waiting', need: { id: 'n', kind: 'check' } })).toEqual({ rows: [plain, ['Opened in a tab', 'Norderwiek Ferries', 'asks for a check', 'running']], cards: 1 });
  });

  it('stand the same in the chat read again, with the program’s own line about the source', () => {
    const turn: ChatNoteTurn = {
      role: 'assistant', at: '2026-12-26T14:33:00', text: 'It costs 96 euro.', attachments: [], context: [], contextStatus: null, start: 0,
      meta: { pages: [{ call: 0, ...page, title: 'Ferries --> <!-- x', state: 'read', at: '2026-12-26T13:32:00.000Z', lines: 38 }] },
      tool: [{ kind: 'call', id: 'c', name: 'web_fetch', arguments: { url: 'https://ferries.example/fares' } }, { kind: 'result', id: 'c', content: 'text' }],
    };
    const [message] = turnMessages(t, 'chats/a.md', { turns: [turn] });
    expect(message?.steps?.tools.map((tool) => [tool.name, tool.result])).toEqual([['Fetched', 'no text without scripts'], ['Opened in a tab', undefined], ['Read in the tab', '38 lines']]);
    const source = message?.cards?.find((card) => card.icon === 'globe');
    expect(source).toMatchObject({ line: true, title: expect.stringMatching(/^Ferries --> <!-- x · read Dec 26, 2026, \d\d:32$/) });
  });
});
