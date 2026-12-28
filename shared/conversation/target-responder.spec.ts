import { describe, expect, it } from 'vitest';
import { responderOfTarget, runTargetTurn, runWholeTurn, type AdaptedTarget } from './target-responder';

const thread = (answer: string) => ({
  id: 's1',
  title: 'Chat',
  messages: [
    { id: 'u', role: 'user' as const, text: 'Hi' },
    { id: 'a', role: 'agent' as const, text: answer },
  ],
});

function target(overrides: Partial<AdaptedTarget> = {}) {
  const sent: { text: string; options: Parameters<AdaptedTarget['send']>[1] }[] = [];
  const value: AdaptedTarget = {
    id: 'tickets.mc',
    label: 'Pia',
    icon: 'rocket',
    send: async (text, options) => {
      sent.push({ text, options });
      return thread('Hello');
    },
    ...overrides,
  };
  return { value, sent };
}

describe('the conversation target adapter (req-878)', () => {
  it('names the responder by the target\'s id, label and icon', () => {
    expect(responderOfTarget(target().value)).toMatchObject({ id: 'tickets.mc', label: 'Pia', icon: 'rocket' });
  });

  it("offers the target's model menu only where it takes a pick, its effort only where it takes one (req-880)", async () => {
    const MODELS = { default: { label: 'opus' }, options: [{ id: 'sonnet', label: 'sonnet' }], selected: null, effort: { options: [{ id: 'high', label: 'High' }], selected: null } };
    const picks: string[] = [];
    expect(await responderOfTarget({ ...target().value, models: () => MODELS }).models!({ id: null })).toBeNull();
    const takesModel = responderOfTarget({ ...target().value, models: () => MODELS, setModel: async (id) => void picks.push(`model ${id}`) });
    expect(await takesModel.models!({ id: null })).toEqual({ default: { label: 'opus' }, options: [{ id: 'sonnet', label: 'sonnet' }], selected: null });
    await takesModel.choose!({ id: null }, { model: 'sonnet' });
    await expect(takesModel.choose!({ id: null }, { effort: 'high' })).rejects.toThrow(/takes no effort/);
    const takesBoth = responderOfTarget({ ...target().value, models: () => MODELS, setModel: async () => undefined, setEffort: async (id) => void picks.push(`effort ${id}`) });
    expect((await takesBoth.models!({ id: null }))?.effort?.options).toHaveLength(1);
    await takesBoth.choose!({ id: null }, { effort: 'high' });
    expect(picks).toEqual(['model sonnet', 'effort high']);
  });

  it('sends the turn\'s text, chat (D-293), reference and vaults, and answers the last message and the thread', async () => {
    const t = target();
    const result = await runTargetTurn(t.value, { turnId: 'x', conversation: { id: 's1' }, text: 'Hi', typed: '￼ Hi', context: 'NOTE', vaults: ['v1'] }, new AbortController().signal);
    expect(t.sent).toEqual([{ text: 'Hi', options: { conversation: { id: 's1' }, context: 'NOTE', vaults: ['v1'], typed: '￼ Hi' } }]);
    expect(result).toEqual({ text: 'Hello', detail: thread('Hello') });
  });

  it("milestone 857's third later change: a turn stopped before its send sends nothing", async () => {
    const t = target();
    const stop = new AbortController();
    stop.abort();
    expect(await runTargetTurn(t.value, { turnId: 'y', conversation: { id: null }, text: 'Hi' }, stop.signal)).toEqual({ text: '', cancelled: true });
    expect(t.sent).toEqual([]);
  });

  it('flattens the turn\'s blocks after the deprecated string into the one context `send` takes (req-883)', async () => {
    const t = target();
    await runTargetTurn(t.value, { turnId: 'b', conversation: { id: null }, text: 'Hi', context: 'OLD', blocks: [{ source: 'a', text: 'ONE' }, { source: 'b', text: '' }, { source: 'c', text: 'TWO' }] }, new AbortController().signal);
    expect(t.sent[0]!.options).toEqual({ conversation: { id: null }, context: 'OLD\n\nONE\n\nTWO' });
  });

  it("adds the turn's attachments after the blocks; a remote turn reaches it as the one rule leaves it (req-944, D-253)", async () => {
    const t = target();
    const attachments = [{ kind: 'file' as const, path: 'a.md', text: 'Inhalt' }];
    await runTargetTurn(t.value, { turnId: 'c', conversation: { id: null }, text: 'Hi', blocks: [{ source: 'a', text: 'ONE' }], attachments }, new AbortController().signal);
    const remote = { turnId: 'd', conversation: { id: null }, text: 'Hi', context: 'OLD', blocks: [{ source: 'a', text: 'ONE' }], vaults: ['v1'], attachments, remote: true as const };
    await runTargetTurn(t.value, remote, new AbortController().signal);
    expect(t.sent.map((one) => one.options)).toEqual([{ conversation: { id: null }, context: 'ONE\n\nATTACHED FILE a.md — read-only reference.\nInhalt' }, { conversation: { id: null }, vaults: [] }]);
  });

  it('names the long files its model reads itself; a short one rides, and what no tool finds as he sees it keeps its text (SDK 1.230)', async () => {
    const long = '.'.repeat(6000);
    const attachments = [
      { kind: 'file' as const, path: 'a.md', vaultId: 'v1', text: `TEXT-A${long}\n` },
      { kind: 'file' as const, path: 's.md', vaultId: 'v1', text: 'TEXT-S' },
      { kind: 'file' as const, path: 'b.md', vaultId: 'v1', text: `TEXT-B${long}`, edited: true as const },
      { kind: 'file' as const, path: 'c.md', vaultId: 'v9', text: `TEXT-C${long}` },
      { kind: 'scratch' as const, path: 'untitled.md', text: 'TEXT-D' },
    ];
    const turn = { turnId: 't', conversation: { id: null }, text: 'q', vaults: ['v1'], attachments };
    const contextOf = async (reads?: boolean): Promise<string> => {
      const one = target(reads === undefined ? {} : { readsFiles: () => reads });
      await runTargetTurn(one.value, turn, new AbortController().signal);
      return one.sent[0]?.options?.context ?? '';
    };
    const named = await contextOf(true);
    expect(named).toContain('ATTACHED FILE v1:a.md [named only: Markdown note, 1 line, 6007 characters]. Read what you need of it with vault_read.');
    expect(named).not.toContain('TEXT-A');
    expect(named).toMatch(/TEXT-S[\s\S]*TEXT-B[\s\S]*TEXT-C[\s\S]*TEXT-D/);
    expect(await contextOf(false)).toContain('TEXT-A');
    expect(await contextOf()).toContain('TEXT-A');
  });

  it('hands the signal only to a target that stops', async () => {
    const plain = target();
    await runTargetTurn(plain.value, { turnId: 'x', conversation: { id: null }, text: 'Hi' }, new AbortController().signal);
    expect(plain.sent[0]!.options).toEqual({ conversation: { id: null } });
    const stopping = target({ stops: true });
    const controller = new AbortController();
    await runTargetTurn(stopping.value, { turnId: 'y', conversation: { id: null }, text: 'Hi' }, controller.signal);
    expect(stopping.sent[0]!.options?.signal).toBe(controller.signal);
  });

  it('ends cancelled when Stop came, and turns a failure into the error', async () => {
    const controller = new AbortController();
    const stopped = target({
      stops: true,
      send: async (_text, options) => {
        controller.abort();
        expect(options?.signal?.aborted).toBe(true);
        return thread('Half');
      },
    });
    const result = await runTargetTurn(stopped.value, { turnId: 'z', conversation: { id: null }, text: 'Hi' }, controller.signal);
    expect(result.cancelled).toBe(true);
    expect(result.detail).toEqual(thread('Half'));
    const failing = target({ send: async () => Promise.reject(new Error('the service is down')) });
    expect(await runTargetTurn(failing.value, { turnId: 'w', conversation: { id: null }, text: 'Hi' }, new AbortController().signal)).toEqual({ text: '', error: 'the service is down' });
  });

  it('req-945 B2 (SDK 1.174): a conversation that takes the whole turn gets it with its parts named, never their text', async () => {
    const turns: unknown[] = [];
    const whole = target({
      sendTurn: async (turn) => {
        turns.push(turn);
        return thread('Done');
      },
    });
    const selection = { source: 'base.selection', text: 'x', subject: { path: 'a.md', text: 'x', vaultId: 'v2' } };
    const blocks = [selection, { source: 'x.other', text: 'window text' }];
    const request = { turnId: 'w', conversation: { id: null }, text: 'Hi', note: { path: 'n.md', vaultId: 'v1', text: 'forged' }, attachments: [{ kind: 'file' as const, path: 'a.md', text: 'forged' }], blocks, vaults: ['v1'] };
    const result = await runWholeTurn({ sendTurn: whole.value.sendTurn! }, { ...request, context: 'window text' }, new AbortController().signal);
    expect(turns).toEqual([{ ...request, blocks: [{ ...selection, text: '' }], note: { path: 'n.md', vaultId: 'v1' }, attachments: [{ kind: 'file', path: 'a.md' }] }]);
    expect(result.detail).toEqual(thread('Done'));
    expect(whole.sent).toEqual([]);
  });

  it('req-945 B2: a whole turn not taken is an error, a stopped one is cancelled', async () => {
    const refusing = target({ sendTurn: async () => Promise.reject(new Error('not sent')) });
    expect((await runWholeTurn({ sendTurn: refusing.value.sendTurn! }, { turnId: 'r', conversation: { id: null }, text: 'Hi' }, new AbortController().signal)).error).toBe('not sent');
    const stop = new AbortController();
    stop.abort();
    expect((await runWholeTurn({ sendTurn: refusing.value.sendTurn! }, { turnId: 's', conversation: { id: null }, text: 'Hi' }, stop.signal)).cancelled).toBe(true);
  });
});

describe('an image sent as data to a target that takes text', () => {
  it('is named in the answer as left out', async () => {
    const attachments = [{ kind: 'image-data' as const, mime: 'image/png', data: 'AA==' }];
    const result = await runTargetTurn(target().value, { turnId: 'i', conversation: { id: null }, text: 'Look', attachments }, new AbortController().signal);
    expect(result.refused).toEqual([{ path: 'image/png', reason: 'unsupported' }]);
  });
});
