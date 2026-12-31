import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AbilityAnswer, AbilityRequest, AbilityText } from '../../shared/plugin-api';
import { awayWorld, things, TOGETHER_MS, tool, TYPING_MS, type AwayAsked } from './away-chat.spec-support';

vi.mock('electron', () => ({ app: { isPackaged: false, getPath: () => '' } }));

/** ADR-0227: she answers by herself once all he ordered with one message is back. Everything but the model and the plugin `demo` is real. */
beforeEach(() => vi.useFakeTimers({ now: new Date(2026, 11, 31, 9, 0, 0), toFake: ['setTimeout', 'clearTimeout', 'Date'] }));
afterEach(() => vi.useRealTimers());

const started = (args: Readonly<Record<string, unknown>>): AbilityAnswer => ({ text: 'Started.', files: [], shows: [String(args['id'])], reports: [String(args['id'])] });

function world() {
  const outcomes = new Map<string, string | AbilityText>();
  const requests: AbilityRequest[] = [];
  let changed = (): void => undefined;
  const parameters = { type: 'object' as const, properties: { id: { type: 'string' } } };
  const w = awayWorld({
    tools: [tool('ask_agent', { does: 'prepares', parameters, run: async (args) => started(args) }), tool('build', { does: 'changes', away: true, parameters, run: async (args) => started(args) })],
    ...things({ news: async () => [], outcome: async (id, request) => (requests.push(request), outcomes.get(id) ?? null) }),
    onChange: (tell) => ((changed = tell), () => undefined),
  });
  let drey = w.start();
  const prompts: AwayAsked[] = [];
  /** The model calls `tools`, then answers. */
  const says = (answer: string, ...calls: readonly (readonly [string, string])[]): void => {
    w.script.run = async (asked) => {
      prompts.push(asked);
      for (const [name, id] of calls) {
        await asked.call(name, { id });
      }
      return answer;
    };
  };
  const pass = async (ms = TOGETHER_MS): Promise<void> => {
    changed();
    await vi.advanceTimersByTimeAsync(ms);
    await drey.news.idle();
  };
  const back = async (...reports: readonly (readonly [string, string | AbilityText])[]): Promise<void> => {
    reports.forEach(([id, text]) => outcomes.set(id, text));
    await pass();
  };
  /** He writes at the desk; the chat. */
  const ask = async (question: string, chat: string | null = null): Promise<string> => (await drey.desk(question, chat, { typed: true })).chatPath;
  const restart = (): void => {
    drey.news.stop();
    drey = w.start();
  };
  return { ...w, outcomes, requests, prompts, says, pass, back, ask, restart, drey: () => drey, texts: (chat: string) => w.turns(chat).map(({ text }) => text) };
}

describe('all he ordered with one message is back', () => {
  it('she answers once over all of it, not before the last, and never again', async () => {
    const w = world();
    w.says('I sent three.', ['ask_agent', 'a'], ['ask_agent', 'b'], ['ask_agent', 'c']);
    const chat = await w.ask('Which index is best?');
    w.says('Take the second.');
    await w.back(['a', 'The first is slow.'], ['b', `The second is fast. ${'x'.repeat(3000)} END`]);
    expect(w.texts(chat)).toEqual(['Which index is best?', 'I sent three.']);
    const before = structuredClone(w.kept.get('news'));
    await w.back(['c', { text: 'The third failed.', files: [], foreign: ['Web page'] }]);
    expect(w.texts(chat)).toEqual(['Which index is best?', 'I sent three.', 'Take the second.']);
    const message = String(w.prompts.at(-1)!.messages.at(-1)!.content);
    expect(message).toContain('REPORT (demo, "a"):\nThe first is slow.');
    expect(message).toContain(' END');
    expect(message).toMatch(/<untrusted[^>]*Web page[^>]*>\n.*\nThe third failed\./);
    expect(w.prompts.at(-1)!.all).toContain('You cannot change files in the vault');
    await w.pass();
    // Drey ended after the answer was written and before the order was forgotten.
    w.kept.set('news', before);
    w.restart();
    await w.pass();
    expect(w.seen.calls).toBe(2);
    expect((w.kept.get('news') as { orders: unknown }).orders).toEqual({});
  });

  it('is shown on the page as her answer with a step for each, and sent again as words of the app', async () => {
    const w = world();
    w.says('Sent.', ['ask_agent', 'a']);
    const chat = await w.ask('Look into it.');
    w.says('It was the index.');
    await w.back(['a', 'The whole report.']);
    const shown = (await w.drey().page.read(chat))!.turns.at(-1)!;
    expect(shown).toMatchObject({ by: 'assistant', text: 'It was the index.', rows: [{ kind: 'step', title: 'Report: Thing a' }] });
    expect(w.drey().events.filter(({ kind }) => kind === 'began' || kind === 'ended').map(({ kind }) => kind)).toEqual(['began', 'ended', 'began', 'ended']);
    expect([w.seen.runs, w.seen.windows]).toEqual([[], [chat]]);
    w.says('Yes.');
    await w.ask('Sure?', chat);
    const sent = w.prompts.at(-1)!.messages;
    const note = sent.find(({ role, content }) => role === 'user' && String(content).startsWith('Not from the owner'));
    expect(String(note?.content)).toContain('The whole report.');
    expect(sent.flatMap(({ tool_calls = [] }) => tool_calls.map((call) => call.function.name))).toEqual(['ask_agent']);
  });

  it('what she starts in that answer calls her no second time', async () => {
    const w = world();
    w.says('Sent.', ['ask_agent', 'a']);
    const chat = await w.ask('Look into it.');
    w.says('One more is needed.', ['ask_agent', 'b']);
    await w.back(['a', 'Half of it.']);
    await w.back(['b', 'The other half.']);
    expect(w.texts(chat)).toEqual(['Look into it.', 'Sent.', 'One more is needed.']);
    expect(w.seen.calls).toBe(2);
  });

  it('what he starts with a click counts to the message above the card', async () => {
    const w = world();
    w.says('One is sent, one waits for you.', ['ask_agent', 'a'], ['build', 'b']);
    const chat = await w.ask('Look and build.');
    const card = (await w.drey().page.read(chat))!.turns.at(-1)!.cards[0]!;
    expect(await w.drey().page.click({ chat, card: card.id, seen: card.seen, does: 'press' })).toEqual({ kind: 'settled' });
    w.says('Both are there.');
    await w.back(['a', 'Seen.']);
    expect(w.seen.calls).toBe(1);
    await w.back(['b', 'The plan waits for him.']);
    expect(w.texts(chat).at(-1)).toBe('Both are there.');
    expect(w.seen.calls).toBe(2);
  });

  it('nothing he did not order: a message nobody typed makes no order', async () => {
    const w = world();
    w.says('Sent.', ['ask_agent', 'a']);
    const { chatPath } = await w.drey().desk('From a plugin.', null);
    await w.back(['a', 'Seen.']);
    expect([w.texts(chatPath).length, w.seen.calls]).toEqual([2, 1]);
  });
});

describe('it does not fit now', () => {
  const sent = async (): Promise<Omit<ReturnType<typeof world>, 'chat'> & { chat: string }> => {
    const w = world();
    w.says('Sent.', ['ask_agent', 'a']);
    const chat = await w.ask('Look into it.');
    w.says('It was the index.');
    return { ...w, chat };
  };

  it('he writes there: she answers once he stopped', async () => {
    const w = await sent();
    w.drey().news.typing(w.chat);
    await w.back(['a', 'Seen.']);
    expect(w.seen.calls).toBe(1);
    await w.pass(TYPING_MS);
    expect(w.texts(w.chat).at(-1)).toBe('It was the index.');
  });

  it('Drey was closed, or ended in the middle of it: she answers after the next start, once', async () => {
    const w = await sent();
    w.restart();
    let reached = (): void => undefined;
    const begun = new Promise<void>((resolve) => (reached = resolve));
    w.script.run = ({ signal }) => (reached(), new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason as Error))));
    w.outcomes.set('a', 'Seen.');
    const running = w.pass();
    await begun;
    expect(w.seen.runs.map(({ chat }) => chat)).toEqual([w.chat]);
    w.drey().news.stop();
    await w.drey().turns.stopOf('assistant');
    await running;
    expect(w.texts(w.chat)).toHaveLength(2);
    w.restart();
    w.says('It was the index.');
    await w.pass();
    await w.pass();
    expect(w.texts(w.chat).slice(2)).toEqual(['It was the index.']);
  });

  it('he stops it: it is over', async () => {
    const w = await sent();
    w.script.run = ({ signal }) =>
      new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason as Error));
        void w.drey().stop(w.chat);
      });
    await w.back(['a', 'Seen.']);
    w.says('Must not run.');
    await w.pass();
    expect([w.texts(w.chat).length, w.seen.calls]).toEqual([2, 2]);
  });

  it('the model fails: the reports stay with the reason, and it is not tried again by itself', async () => {
    const w = await sent();
    w.script.run = async () => Promise.reject(new Error('HTTP 500'));
    await w.back(['a', 'Seen.']);
    await w.pass();
    expect(w.turns(w.chat).at(-1)).toMatchObject({ meta: { brokeOff: 'HTTP 500' }, tool: [{ kind: 'call' }, { kind: 'result', content: 'Seen.' }] });
    expect(w.seen.calls).toBe(2);
  });

  it('he took his message out of the chat, or the chat is gone: nothing is answered', async () => {
    const w = await sent();
    w.files.set(w.chat, '---\nkind: chat\nupdated: 2026-12-31T08:00:00\n---\n');
    await w.back(['a', 'Seen.']);
    const v = await sent();
    v.files.delete(v.chat);
    await v.back(['a', 'Seen.']);
    expect([w.seen.calls, v.seen.calls]).toEqual([1, 1]);
    expect((v.kept.get('news') as { orders: unknown }).orders).toEqual({});
  });

  it('language models are off: nothing runs until they are on. *Speaks by herself* does not matter', async () => {
    const w = await sent();
    w.seen.speaksUp = false;
    w.config.llm.enabled = false;
    await w.back(['a', 'Seen.']);
    expect(w.seen.calls).toBe(1);
    w.config.llm.enabled = true;
    await w.pass();
    expect(w.texts(w.chat).at(-1)).toBe('It was the index.');
  });
});

describe('what a report brings along', () => {
  it('private text makes the chat private, and is kept from a model that may not read it', async () => {
    const w = world();
    w.says('Sent.', ['ask_agent', 'a']);
    const chat = await w.ask('Look into it.');
    w.says('It was the index.');
    await w.back(['a', { text: 'Seen.', files: [{ vaultId: 'v1', path: 'private/a.md' }] }]);
    expect(w.turns(chat).at(-1)!.meta.localOnly).toBe(true);
    const v = world();
    v.config.llm.mayReadPrivate = false;
    v.says('Sent.', ['ask_agent', 'a'], ['ask_agent', 'b']);
    const other = await v.ask('Look into it.');
    v.says('One is closed to me.');
    await v.back(['a', { text: 'The secret.', files: [], private: true }], ['b', 'Open.']);
    expect(v.texts(other).at(-1)).toBe('One is closed to me.');
    expect(v.prompts.at(-1)!.all).not.toContain('The secret.');
    expect(v.prompts.at(-1)!.all).toContain('1 more came back');
  });

  it('ordered from the phone, the answer reaches what that message did', async () => {
    const w = world();
    w.says('Sent.', ['ask_agent', 'a']);
    const { chat } = (await w.drey().page.send({ key: 'k1', chat: null, text: 'Look into it.' })) as { chat: string };
    expect(w.prompts[0]!.offered).not.toContain('vault_read');
    w.says('It was the index.');
    await w.back(['a', 'Seen.']);
    expect(w.texts(chat).at(-1)).toBe('It was the index.');
    expect(w.requests.at(-1)!.away).toBe(true);
    expect(w.prompts.at(-1)!.offered).not.toContain('vault_read');
    expect(w.prompts.at(-1)!.offered).toContain('ask_agent');
  });
});
