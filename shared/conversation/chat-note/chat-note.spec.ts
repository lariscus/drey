import {
  CHAT_KIND,
  appendEditOutcome,
  appendTurn,
  chatNotePathFor,
  isAttachmentLine,
  parseChatNote,
  readChatNoteFrontmatter,
  serializeTurn,
  slugifyChatTitle,
  toolEntriesFromTrace,
  toolEntryLine,
  truncateFrom,
  uniqueChatPath,
  ChatNoteTurn,
} from './index';
import type { ChatMessage } from '../../llm';

function userTurn(overrides: Partial<ChatNoteTurn> = {}): ChatNoteTurn {
  return {
    role: 'user',
    at: '2026-09-13T14:32:00',
    meta: {},
    text: 'Please summarise the attached note.',
    attachments: [{ kind: 'note', path: 'daily/2026/09/2026-09-13.md' }],
    tool: [],
    context: [],
    contextStatus: null,
    start: 0,
    ...overrides,
  };
}

describe('chat-note grammar — parse/serialize round-trip', () => {
  const note = [
    '---',
    `${'kind'}: chat`,
    "provider: 'zai-glm'",
    'title: How do I rig the spinnaker',
    "created: '2026-09-13'",
    "updated: '2026-09-13T14:32:00'",
    '---',
    '',
    '## User — 2026-09-13T14:32:00',
    '',
    'Please summarise the attached note.',
    '',
    '[[daily/2026/09/2026-09-13.md]]',
    '![photo](attachments/20260913-ab12cd.png)',
    '',
    '## Assistant — 2026-09-13T14:32:09',
    '<!-- drey: {"durationMs":8123,"model":"glm-4.7"} -->',
    '',
    'Here is the summary …',
    '',
    '```drey-tool',
    '{"call":{"id":"t1","name":"vault_search","arguments":{"query":"sailing"}}}',
    '{"result":{"id":"t1","content":"3 hits"}}',
    '```',
    '',
  ].join('\n');

  it('reads frontmatter, turns, attachments, meta and tool lines', () => {
    const view = parseChatNote(note);
    expect(view.frontmatter.kind).toBe(CHAT_KIND);
    expect(view.frontmatter.provider).toBe('zai-glm');
    expect(view.frontmatter.title).toBe('How do I rig the spinnaker');
    expect(view.turns).toHaveLength(2);

    const [user, assistant] = view.turns;
    expect(user.role).toBe('user');
    expect(user.at).toBe('2026-09-13T14:32:00');
    expect(user.text).toBe('Please summarise the attached note.');
    expect(user.attachments).toEqual([
      { kind: 'note', path: 'daily/2026/09/2026-09-13.md' },
      { kind: 'image', path: 'attachments/20260913-ab12cd.png', alt: 'photo' },
    ]);
    expect(assistant.role).toBe('assistant');
    expect(assistant.meta).toEqual({ durationMs: 8123, model: 'glm-4.7' });
    expect(assistant.text).toBe('Here is the summary …');
    expect(assistant.tool).toEqual([
      { kind: 'call', id: 't1', name: 'vault_search', arguments: { query: 'sailing' } },
      { kind: 'result', id: 't1', content: '3 hits' },
    ]);
  });

  it('round-trips: appending serialized parsed turns reproduces the note', () => {
    const view = parseChatNote(note);
    const body = view.turns.reduce((text, turn) => appendTurn(text, turn), '');
    // `start` is the offset in ITS text — a rebuilt body has different offsets.
    const withoutStart = (turns: ChatNoteTurn[]) =>
      turns.map(({ start, ...rest }) => rest);
    expect(withoutStart(parseChatNote(body).turns)).toEqual(withoutStart(view.turns));
  });

  it('a new answer is headed `## Assistant`, or with the name in force; what stands in the note is never rewritten', () => {
    expect(note).toContain('## Assistant');
    const next = appendTurn(note, { ...parseChatNote(note).turns[1]!, at: '2026-09-13T14:41:00' });
    expect(next.startsWith(note)).toBe(true);
    expect(next.slice(note.length)).toMatch(/^\r?\n?## Assistant — 2026-09-13T14:41:00\r?\n/);
    const turns = parseChatNote(next).turns;
    expect(turns.map((turn) => turn.role)).toEqual(['user', 'assistant', 'assistant']);
    expect(turns[2]!.text).toBe(turns[1]!.text);
    expect(appendTurn(note, parseChatNote(note).turns[1]!, 'Pia').slice(note.length)).toMatch(/^\r?\n?## Pia( |\r?\n)/);
  });

  it('reads one chat whose answers carry several names: Assistant, Pia and any other the turn itself names', () => {
    const answer = (text: string): ChatNoteTurn => ({ ...userTurn({ attachments: [] }), role: 'assistant', text });
    const names = ['Assistant', 'Pia', 'Juno', 'Dr. Ada O’Neil'];
    const chat = names.reduce((text, name) => appendTurn(text, answer(`I am ${name}.`), name), '---\nkind: chat\n---\n');
    expect(chat.match(/^## .*$/gm)?.map((line) => line.split(' — ')[0])).toEqual(names.map((name) => `## ${name}`));
    const { turns } = parseChatNote(chat);
    expect(turns.map((turn) => [turn.role, turn.at, turn.text])).toEqual(names.map((name) => ['assistant', answer('').at, `I am ${name}.`]));
    // A heading inside an answer is text: only the turn's own line makes another name a speaker.
    expect(parseChatNote(appendTurn('', answer('## Juno — 1\n\nA section.'))).turns).toHaveLength(1);
    // A name that would read as something else is not written.
    for (const name of ['User', 'A\nB', '--> x', '', ' ']) {
      expect(appendTurn('', answer('x'), name)).toContain('\n## Assistant');
    }
  });

  it('appending a turn to a note keeps existing content byte-exact', () => {
    const next = appendTurn(note, userTurn({ at: '2026-09-13T14:40:00', attachments: [] }));
    expect(next.startsWith(note)).toBe(true);
    const view = parseChatNote(next);
    expect(view.turns).toHaveLength(3);
    expect(view.turns[2].text).toBe('Please summarise the attached note.');
  });
});

describe('chat-note grammar — model thinking (req-371)', () => {
  const turn: ChatNoteTurn = {
    role: 'assistant',
    at: '2026-09-13T14:32:09',
    meta: { model: 'glm-4.7' },
    thinking: 'Let me think about this.\n\n```js\nconst x = 1;\n```',
    text: 'The answer.',
    attachments: [],
    tool: [],
    context: [],
    contextStatus: null,
    start: 0,
  };

  it('serializes thinking in a four-backtick fence and parses it back', () => {
    const body = appendTurn('', turn);
    expect(body).toContain('````drey-thinking');
    const parsed = parseChatNote(body).turns[0];
    expect(parsed.thinking).toBe(turn.thinking);
    expect(parsed.text).toBe('The answer.');
  });

  it('a code fence inside the thinking does not close the block', () => {
    // The case above carries one: had a plain ``` closed the block, the
    // fence body would end early and the parsed thinking lose the code.
    const parsed = parseChatNote(appendTurn('', turn)).turns[0];
    expect(parsed.thinking).toContain('const x = 1;');
  });

  it('round-trips a turn with thinking', () => {
    const body = appendTurn('', turn);
    const rebuilt = appendTurn('', parseChatNote(body).turns[0]);
    expect(rebuilt).toBe(body);
  });

  it('a turn without thinking keeps its serialization and no field', () => {
    const without: ChatNoteTurn = { ...turn, thinking: undefined };
    const body = appendTurn('', without);
    expect(body).not.toContain('drey-thinking');
    expect(parseChatNote(body).turns[0].thinking).toBeUndefined();
  });
});

describe('chat-note grammar — defensive parse', () => {
  it('returns empty turns for a note without headings and never throws', () => {
    expect(parseChatNote('just prose\n')).toEqual({
      frontmatter: {
        kind: null,
        provider: null,
        model: null,
        session: null,
        title: null,
        created: null,
        updated: null,
        note: null,
      },
      turns: [],
    });
  });

  it('drops malformed tool lines and keeps the parseable ones', () => {
    const note = [
      '## Assistant',
      '',
      'text',
      '',
      '```drey-tool',
      'not json at all',
      '{"nonsense":true}',
      '{"call":{"name":"vault_read","arguments":"{}"}}',
      '```',
      '',
    ].join('\n');
    const view = parseChatNote(note);
    expect(view.turns[0].tool).toEqual([
      { kind: 'call', id: '', name: 'vault_read', arguments: '{}' },
    ]);
  });

  it('tolerates CRLF and a -- separator in the heading', () => {
    const view = parseChatNote('## User -- 2026-09-13T10:00:00\r\n\r\nhello\r\n');
    expect(view.turns).toHaveLength(1);
    expect(view.turns[0].at).toBe('2026-09-13T10:00:00');
    expect(view.turns[0].text).toBe('hello');
  });

  it('keeps a link line as prose when it is not a trailing blank-separated block', () => {
    const view = parseChatNote('## User\n\nsee [[daily/x.md]] for details\n');
    expect(view.turns[0].attachments).toEqual([]);
    expect(view.turns[0].text).toBe('see [[daily/x.md]] for details');
  });
});

describe('chat-note grammar — tool helpers', () => {
  it('maps a provider toolTrace onto persisted entries in order', () => {
    const trace: ChatMessage[] = [
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          { id: 'a', type: 'function', function: { name: 'vault_search', arguments: '{"query":"x"}' } },
        ],
      },
      { role: 'tool', tool_call_id: 'a', content: 'hits' },
    ];
    expect(toolEntriesFromTrace(trace)).toEqual([
      { kind: 'call', id: 'a', name: 'vault_search', arguments: '{"query":"x"}' },
      { kind: 'result', id: 'a', content: 'hits' },
    ]);
    expect(toolEntriesFromTrace(undefined)).toEqual([]);
  });

  it('round-trips entries through their JSON line form', () => {
    const line = toolEntryLine({
      kind: 'edit',
      path: 'daily/a.md',
      applied: true,
      after: '# doc',
    });
    expect(line).toBe(
      '{"edit":{"path":"daily/a.md","applied":true,"after":"# doc"}}',
    );
  });
});

describe('chat-note grammar — edit outcomes', () => {
  it('appends the outcome line into the last assistant fence before its closing fence', () => {
    const note = [
      '## User',
      '',
      'fix the heading',
      '',
      '## Assistant',
      '',
      '[Proposed a change to `daily/a.md`]',
      '',
      '```drey-tool',
      '{"call":{"id":"t","name":"vault_read","arguments":{}}}',
      '{"result":{"id":"t","content":"…"}}',
      '```',
      '',
    ].join('\n');
    const out = appendEditOutcome(note, { path: 'daily/a.md', applied: true, after: '# fixed' });
    expect(out).toContain(
      '{"result":{"id":"t","content":"…"}}\n{"edit":{"path":"daily/a.md","applied":true,"after":"# fixed"}}\n```',
    );
    // and it parses back
    const view = parseChatNote(out);
    expect(view.turns[1].tool).toEqual([
      { kind: 'call', id: 't', name: 'vault_read', arguments: {} },
      { kind: 'result', id: 't', content: '…' },
      { kind: 'edit', path: 'daily/a.md', applied: true, after: '# fixed' },
    ]);
  });

  it('creates a fence when the proposal turn had no tool rounds', () => {
    const note = '## Assistant\n\n[Proposed a change to `a.md`]\n';
    const out = appendEditOutcome(note, { path: 'a.md', applied: false });
    expect(parseChatNote(out).turns[0].tool).toEqual([
      { kind: 'edit', path: 'a.md', applied: false },
    ]);
  });
});

describe('chat-note grammar — truncation', () => {
  it('drops every turn from the given index on and keeps earlier text', () => {
    const note = appendTurn(
      appendTurn('---\nkind: chat\n---\n', userTurn()),
      {
        role: 'assistant',
        at: '2026-09-13T14:32:09',
        meta: {},
        text: 'Summary.',
        attachments: [],
        tool: [],
        context: [],
        contextStatus: null,
        start: 0,
      },
    );
    const third = appendTurn(note, userTurn({ at: '2026-09-13T15:00:00', attachments: [] }));
    const cut = truncateFrom(third, 2);
    expect(parseChatNote(cut).turns).toHaveLength(2);
    expect(cut.startsWith('---\nkind: chat\n---')).toBe(true);
  });

  it('returns the note unchanged for an out-of-range index', () => {
    const note = '## User\n\nhi\n';
    expect(truncateFrom(note, 7)).toBe(note);
  });
});

describe('chat-note grammar — paths and slugs', () => {
  it('nests per year/month like daily/', () => {
    expect(chatNotePathFor('2026-09-13', 'rigging-question')).toBe(
      'chats/2026/09/2026-09-13-rigging-question.md',
    );
  });

  it('uniques with numeric suffixes, not copy-style', () => {
    const existing = ['chats/2026/09/2026-09-13-rigging.md'];
    expect(uniqueChatPath('chats/2026/09/2026-09-13-rigging.md', existing)).toBe(
      'chats/2026/09/2026-09-13-rigging-2.md',
    );
    expect(uniqueChatPath('chats/2026/09/2026-09-13-new.md', existing)).toBe(
      'chats/2026/09/2026-09-13-new.md',
    );
  });

  it('slugifies umlauts and caps on a dash boundary', () => {
    // German: a title comes in the language of the question.
    expect(slugifyChatTitle('Was ist die Nuss-Aufteilung?')).toBe('was-ist-die-nuss-aufteilung');
    expect(slugifyChatTitle('')).toBe('chat');
    expect(slugifyChatTitle('x'.repeat(100)).length).toBeLessThanOrEqual(60);
  });
});

describe('chat-note grammar — small helpers', () => {
  it('recognises exactly-one-link lines only', () => {
    expect(isAttachmentLine('[[a.md]]')).toEqual({ kind: 'note', path: 'a.md' });
    expect(isAttachmentLine('![alt](img/a.png)')).toEqual({
      kind: 'image',
      path: 'img/a.png',
      alt: 'alt',
    });
    expect(isAttachmentLine('look at [[a.md]]')).toBeNull();
    expect(isAttachmentLine('- [[a.md]]')).toBeNull();
  });

  it('reads frontmatter scalars with quote stripping', () => {
    expect(
      readChatNoteFrontmatter('---\nsession: "abc"\nmodel: plain\nnote: "v1::a.md"\n---\n'),
    ).toEqual({
      kind: null,
      provider: null,
      model: 'plain',
      session: 'abc',
      title: null,
      created: null,
      updated: null,
      note: 'v1::a.md',
    });
  });

  it('serializeTurn puts the meta comment under the heading and the fence last', () => {
    const text = serializeTurn({
      role: 'assistant',
      at: '2026-09-13T14:32:09',
      meta: { durationMs: 100 },
      text: 'Answer.',
      attachments: [],
      tool: [{ kind: 'call', id: 'a', name: 'vault_search', arguments: '{}' }],
      context: [],
      contextStatus: null,
      start: 0,
    });
    expect(text).toBe(
      [
        '## Assistant — 2026-09-13T14:32:09',
        '<!-- drey: {"durationMs":100} -->',
        '',
        'Answer.',
        '',
        '```drey-tool',
        '{"call":{"id":"a","name":"vault_search","arguments":"{}"}}',
        '```',
      ].join('\n'),
    );
  });
});

describe('the thinking and tool spans (req-423)', () => {
  it('round-trip through the meta comment, and a mangled span is dropped', () => {
    const turn: ChatNoteTurn = {
      role: 'assistant',
      at: '2026-11-20T10:00:00',
      meta: { durationMs: 9000, thinkingMs: 4000, toolsMs: 3000 },
      text: 'Done.',
      attachments: [],
      tool: [],
      context: [],
      contextStatus: null,
      start: 0,
    };
    expect(parseChatNote(appendTurn('---\nkind: chat\n---\n', turn)).turns[0].meta).toEqual(turn.meta);
    const mangled = '---\nkind: chat\n---\n\n## Assistant — 2026-11-20T10:00:00\n<!-- drey: {"thinkingMs":-1,"toolsMs":"3"} -->\n\nDone.\n';
    expect(parseChatNote(mangled).turns[0].meta).toEqual({});
  });
});

describe('the proposed view (req-746)', () => {
  it('round-trips through the meta comment, and a mangled one is dropped', () => {
    const view = { label: 'Review week', layout: { left: { size: 320, panels: ['files'] } }, plan: { left: { size: 320, panels: ['Files'] }, columns: [{ tabs: [{ name: 'a.md' }] }] }, sentence: 'Files left.' };
    const turn: ChatNoteTurn = { role: 'assistant', at: '2026-12-07T10:00:00', meta: { view }, text: 'Here is one.', attachments: [], tool: [], context: [], contextStatus: null, start: 0 };
    expect(parseChatNote(appendTurn('---\nkind: chat\n---\n', turn)).turns[0].meta).toEqual({ view });
    const mangled = '---\nkind: chat\n---\n\n## Pia — 2026-12-07T10:00:00\n<!-- drey: {"view":{"label":"R","plan":{}}} -->\n\nDone.\n';
    expect(parseChatNote(mangled).turns[0].meta).toEqual({});
  });
});

describe('the written entry', () => {
  it('round-trips through a drey-tool fence on an assistant turn', () => {
    const user: ChatNoteTurn = {
      role: 'user',
      at: '2026-11-17T10:00:00',
      meta: {},
      text: 'Rate-limit it like I wrote.',
      attachments: [],
      tool: [],
      context: [],
      contextStatus: null,
      start: 0,
    };
    const assistant: ChatNoteTurn = {
      ...user,
      role: 'assistant',
      text: 'Wrote it.',
      tool: [
        { kind: 'written', path: 'docs/c.md', sections: ['Event kinds', ''] },
        { kind: 'written', path: 'docs/d.md', sections: [''], vault: 'v', step: 's1', places: 6 },
      ],
    };

    const parsed = parseChatNote(appendTurn(appendTurn('---\nkind: chat\n---\n', user), assistant));

    expect(parsed.turns[0].tool).toEqual(user.tool);
    expect(parsed.turns[1].tool).toEqual(assistant.tool);
    expect(parsed.turns[0].text).toBe('Rate-limit it like I wrote.');
  });
});

describe('chat note — the build of a turn (req-684)', () => {
  const turnWith = (meta: Record<string, unknown>): ChatNoteTurn => ({ role: 'assistant', at: '2026-12-02T10:00:00', meta, text: 'Started.', attachments: [], tool: [], context: [], contextStatus: null, start: 0 });

  it('keeps the ticket and the note of a started build through a round trip', () => {
    const note = appendTurn('---\nkind: chat\n---\n', turnWith({ build: { ticket: 'T-0012', note: 'nuts.md' } }));
    expect(parseChatNote(note).turns[0]?.meta.build).toEqual({ ticket: 'T-0012', note: 'nuts.md' });
  });

  it('a plain order keeps the ticket only; a meta without a ticket is dropped', () => {
    const order = appendTurn('---\nkind: chat\n---\n', turnWith({ build: { ticket: 'T-7' } }));
    expect(parseChatNote(order).turns[0]?.meta.build).toEqual({ ticket: 'T-7' });
    const junk = appendTurn('---\nkind: chat\n---\n', turnWith({ build: { note: 'nuts.md' } }));
    expect(parseChatNote(junk).turns[0]?.meta.build).toBeUndefined();
  });
});
