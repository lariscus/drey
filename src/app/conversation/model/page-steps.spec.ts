import { describe, expect, it } from 'vitest';
import type { ChatNoteTurn } from '../../../../shared/conversation';
import { createI18n, loadCatalog } from '../../../../shared/i18n';
import type { WebTabPage } from '../../../../shared/plugin-api/web-tabs';
import { applyToolStep } from './streaming';
import { ChatMessages, turnMessages } from './turn-messages';
import { OWN_TABS_SOURCE } from '../../../../shared/web-tab-tools';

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

it('a picture that waits stands on its call until it is answered', () => {
  const call = { id: 'c', name: 'vault_insert_picture', argsJson: '{}' };
  const waits = applyToolStep(applyToolStep([], { phase: 'start', ...call }), { phase: 'picture', ...call, picture: { id: 'picture-1' } as never });
  expect([waits[0]?.picture?.id, waits[0]?.state, applyToolStep(waits, { phase: 'picture', ...call })[0]?.picture]).toEqual(['picture-1', 'running', undefined]);
});

describe('the rows of the owner’s own tabs', () => {
  const own = { own: true, site: '', address: '', title: '' } as const;
  const kept = (meta: object, name: string, content: string) => {
    const turn: ChatNoteTurn = {
      role: 'assistant', at: '2026-12-26T14:33:00', text: 'Yes, it fits.', attachments: [], context: [], contextStatus: null, start: 0,
      meta: { pages: [{ call: 0, ...own, ...meta } as never] },
      tool: [{ kind: 'call', id: 'c', name, arguments: { tab: 'tab-1f2e' } }, { kind: 'result', id: 'c', content }],
    };
    const [message] = turnMessages(t, 'chats/a.md', { turns: [turn] });
    return { rows: message?.steps?.tools.map((tool) => [tool.name, tool.target, tool.result, tool.opens]), sources: message?.cards?.filter((card) => card.icon === 'globe').map((card) => card.title) };
  };

  it('say how many were listed, and never the name a tab has for the model', () => {
    expect(kept({ state: 'listed', count: 2 }, 'web_tabs_list', 'text')).toEqual({ rows: [['Listed your web tabs', '2 tabs', undefined, undefined]], sources: [] });
    expect(kept({ state: 'failed' }, 'web_tab_read', 'Error: there is no such tab.').rows).toEqual([['Read no web tab', undefined, 'it was closed or kept changing', undefined]]);
  });

  it('name the page that was read, in its row and under the answer', () => {
    const read = kept({ state: 'read', site: 'ferries.example', title: 'My trip', at: '2026-12-26T13:32:00.000Z', lines: 14 }, 'web_tab_read', 'text');
    expect(read.rows).toEqual([['Read your tab', 'My trip', 'ferries.example, 14 lines', undefined]]);
    expect(read.sources).toEqual([expect.stringMatching(/^My trip · your tab, read Dec 26, 2026, \d\d:32\nferries\.example$/)]);
  });

  it('say what he allowed, and each step in a tab he released', () => {
    const released = { at: '2026-12-26T13:36:00.000Z' };
    const base = { via: 'use', site: 'ferries.example', title: 'My trip', lines: 9 };
    const rows = (meta: object) => kept({ state: 'read', ...base, ...meta }, 'web_tab_use', 'text').rows ?? [];
    const allowed = ['May use this tab', 'ferries.example', expect.stringMatching(/^allowed by you, \d\d:36$/), undefined];
    expect(rows({ released })).toEqual([allowed]);
    expect(rows({ released: { ...released, app: true }, site: 'localhost:4300' })[0]?.slice(0, 2)).toEqual(['May use this app', 'localhost:4300']);
    expect(rows({ did: { filled: [{ label: 'Item', value: 'Binoculars' }], pressed: 'Add' } }).map((row) => row.slice(0, 2))).toEqual([['Filled in', 'Item Binoculars'], ['Pressed', 'Add']]);
    expect(rows({ did: { filled: [], opened: 'Change booking' } })).toEqual([['Opened', 'Change booking', undefined, undefined]]);
    expect(rows({ state: 'denied' })).toEqual([['Used your tab', 'My trip', 'you said no', undefined]]);
    expect(rows({ state: 'left', did: { filled: [], pressed: 'Pay' } })).toEqual([['Pressed', 'Pay', undefined, undefined], ['Used your tab', 'My trip', 'led to another site', undefined]]);
  });

  it('open the list of blocked sites where it cannot be used', () => {
    expect(kept({ state: 'no-list', line: 7 }, 'web_tabs_list', 'Error: closed').rows).toEqual([['Read no web tab', 'Blocked sites, line 7', 'press to open the file', 'blocked-sites']]);
  });
});

describe('the rows of a page the Assistant worked with', () => {
  const turn = (pages: readonly object[]): ChatNoteTurn => ({
    role: 'assistant', at: '2026-12-26T14:33:00', text: 'It costs 128 euro.', attachments: [], context: [], contextStatus: null, start: 0,
    meta: { pages: pages.map((one, index) => ({ call: index * 2, site: 'ferries.example', address: 'https://ferries.example/fares', title: 'Norderwiek Ferries', state: 'read', at: '2026-12-26T13:32:00.000Z', lines: 38, ...one })) as never },
    tool: pages.flatMap((one, index) => [{ kind: 'call' as const, id: `c${index}`, name: 'via' in one && one.via === 'use' ? 'web_page_use' : 'web_page_open', arguments: {} }, { kind: 'result' as const, id: `c${index}`, content: 'text' }]),
  });
  const shown = (pages: readonly object[]) => {
    const [message] = turnMessages(t, 'chats/a.md', { turns: [turn(pages)] });
    return { rows: message?.steps?.tools.map((tool) => [tool.name, tool.target, tool.result]), sources: message?.cards?.filter((card) => card.icon === 'globe').map((card) => card.title?.replace(/, \d\d:/, ', hh:')) };
  };
  const did = { filled: [{ label: 'Date', value: '2027-07-03' }, { label: 'Adults', value: '2' }], pressed: 'Show sailings' };

  it('say what was typed and pressed, and name the page once', () => {
    expect(shown([{ via: 'open' }, { via: 'use', did }, { via: 'use', did: { filled: [], pressed: 'Show more' }, lines: 60 }])).toEqual({
      rows: [
        ['Opened in a tab', 'Norderwiek Ferries', undefined],
        ['Filled in', 'Date Jul 3, 2027, Adults 2', undefined], ['Pressed', 'Show sailings', undefined], ['Read in the tab', 'Norderwiek Ferries', '38 lines'],
        ['Pressed', 'Show more', undefined], ['Read in the tab', 'Norderwiek Ferries', '60 lines'],
      ],
      sources: ['Norderwiek Ferries · read Dec 26, 2026, hh:32'],
    });
  });

  it('say that he is asked first', () => {
    const need = { id: 'n', kind: 'send', send: { fields: [], button: 'Pay' } } as const;
    expect(live({ ...page, plain: undefined, via: 'use', state: 'waiting', need })).toMatchObject({ rows: [['Asks you first', 'Norderwiek Ferries', undefined, 'running']] });
  });

  it('say that he said no', () => {
    expect(shown([{ via: 'use', state: 'denied' }]).rows).toEqual([['Used the page', 'Norderwiek Ferries', 'you said no']]);
  });
});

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

describe('a chat that read one of the owner’s own tabs', () => {
  const messages = new ChatMessages(t, undefined);
  const view = (readForeign?: readonly string[]) => ({ frontmatter: { readForeign }, turns: [{ role: 'user', text: 'Hi', at: null, meta: {}, attachments: [], tool: [], context: [], contextStatus: null, start: 0 }] }) as never;

  it('asks for whole addresses, by its record and already while the turn that reads runs', () => {
    expect([view([OWN_TABS_SOURCE]), view(['example.org']), view()].map((one) => messages.of('a', one)[0]!.fullAddresses)).toEqual([true, undefined, undefined]);
    const live = (name: string) => messages.live('a', null, { question: null, streaming: { taskId: 'x', text: '', reasoning: '', tools: [{ id: '1', name, argsJson: '{}', state: 'done' }] } })[0]!.fullAddresses;
    expect([live('web_tab_read'), live('web_tabs_list'), live('web_fetch')]).toEqual([true, true, undefined]);
  });
});
