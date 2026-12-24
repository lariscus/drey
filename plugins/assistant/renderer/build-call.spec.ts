import { describe, expect, it, vi } from 'vitest';
import { answerBuildCall } from './build-call';

type Api = Parameters<typeof answerBuildCall>[0];
type Action = Awaited<ReturnType<Api['editor']['handOverAction']>>;

const t = (key: string, params?: Record<string, unknown>): string => (params === undefined ? key : `${key}:${JSON.stringify(params)}`);

function setup(over: { action?: Action | Error; order?: Awaited<ReturnType<Api['editor']['handOverOrder']>> | Error } = {}) {
  const invoke = vi.fn(async () => undefined);
  const handOverAction = vi.fn(async () => {
    if (over.action instanceof Error) {
      throw over.action;
    }
    return over.action ?? null;
  });
  const handOverOrder = vi.fn(async () => {
    if (over.order instanceof Error) {
      throw over.order;
    }
    return over.order ?? null;
  });
  const listVaults = vi.fn(async () => [{ id: 'a', active: false }, { id: 'b', active: true }]);
  const api = { backend: { invoke }, i18n: { t }, editor: { handOverAction, handOverOrder }, vault: { listVaults } } as unknown as Api;
  return { api, invoke, handOverAction, handOverOrder, listVaults };
}

const sent = (invoke: ReturnType<typeof vi.fn>): unknown => invoke.mock.calls[0]?.[1];
const action = (run: () => unknown): Action => ({ kind: 'action', source: 'plugin', labelKey: 'concept.build.action', run } as Action);

describe('answerBuildCall (req-684)', () => {
  it('drops a payload without an id, and answers a call it cannot read: the turn waits for it', async () => {
    const { api, invoke } = setup();
    await answerBuildCall(api, null);
    await answerBuildCall(api, { request: { kind: 'order', text: 'x' } });
    expect(invoke).not.toHaveBeenCalled();
    for (const request of [undefined, null, { kind: 'other' }, { kind: 'note' }, { kind: 'order', text: 4 }]) {
      await answerBuildCall(api, { id: 'x', request });
      expect(invoke).toHaveBeenLastCalledWith('chat:buildResult', { id: 'x', outcome: { ok: false, sentence: 'assistant.build.unreadable' } });
    }
    expect(invoke).toHaveBeenCalledTimes(5);
  });

  it('runs the desk\'s action for a note and answers its ticket', async () => {
    const run = vi.fn(async () => ({ ok: true as const, ref: 'T-12', started: true }));
    const { api, invoke, handOverAction } = setup({ action: action(run) });
    await answerBuildCall(api, { id: 'build-1', request: { kind: 'note', vaultId: 'v1', path: 'concepts/nuts.md' } });
    expect(handOverAction).toHaveBeenCalledWith('v1', 'concepts/nuts.md');
    expect(run).toHaveBeenCalledOnce();
    expect(invoke).toHaveBeenCalledWith('chat:buildResult', { id: 'build-1', outcome: { ok: true, ticket: 'T-12', started: true } });
  });

  it('a call without a vault uses the active one', async () => {
    const { api, handOverAction } = setup({ action: action(async () => ({ ok: true, ref: 'T-1', started: false })) });
    await answerBuildCall(api, { id: 'b', request: { kind: 'note', vaultId: null, path: 'a.md' } });
    expect(handOverAction).toHaveBeenCalledWith('b', 'a.md');
  });

  it('answers the refusal sentence, the not-a-note sentence, and the under-way sentence', async () => {
    const refused = setup({ action: { kind: 'refused', sentence: 'In a reference folder.' } });
    await answerBuildCall(refused.api, { id: 'r', request: { kind: 'note', vaultId: 'v1', path: 'a.md' } });
    expect(sent(refused.invoke)).toEqual({ id: 'r', outcome: { ok: false, sentence: 'In a reference folder.' } });

    const none = setup({ action: null });
    await answerBuildCall(none.api, { id: 'n', request: { kind: 'note', vaultId: 'v1', path: 'a.md' } });
    expect(sent(none.invoke)).toEqual({ id: 'n', outcome: { ok: false, sentence: 'assistant.build.no_note:{"note":"a.md"}' } });

    const quiet = setup({ action: action(() => undefined) });
    await answerBuildCall(quiet.api, { id: 'q', request: { kind: 'note', vaultId: 'v1', path: 'a.md' } });
    expect(sent(quiet.invoke)).toEqual({ id: 'q', outcome: { ok: false, sentence: 'assistant.build.under_way:{"note":"a.md"}' } });
  });

  it('hands a plain order to the desk and says so when no crew takes orders', async () => {
    const taken = setup({ order: { ok: true, ref: 'T-3', started: true } });
    await answerBuildCall(taken.api, { id: 'o', request: { kind: 'order', text: 'add a CSV export' } });
    expect(taken.handOverOrder).toHaveBeenCalledWith('add a CSV export');
    expect(sent(taken.invoke)).toEqual({ id: 'o', outcome: { ok: true, ticket: 'T-3', started: true } });

    const refused = setup({ order: { ok: false, sentence: 'Not now.' } });
    await answerBuildCall(refused.api, { id: 'o', request: { kind: 'order', text: 'x' } });
    expect(sent(refused.invoke)).toEqual({ id: 'o', outcome: { ok: false, sentence: 'Not now.' } });

    const nobody = setup({ order: null });
    await answerBuildCall(nobody.api, { id: 'o', request: { kind: 'order', text: 'x' } });
    expect(sent(nobody.invoke)).toEqual({ id: 'o', outcome: { ok: false, sentence: 'assistant.build.no_orders' } });
  });

  it('a throwing desk answers its message instead of leaving the call hanging', async () => {
    const { api, invoke } = setup({ order: new Error('desk is gone') });
    await answerBuildCall(api, { id: 'e', request: { kind: 'order', text: 'x' } });
    expect(invoke).toHaveBeenCalledWith('chat:buildResult', { id: 'e', outcome: { ok: false, sentence: 'desk is gone' } });
  });
});
