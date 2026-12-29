import { describe, expect, it } from 'vitest';
import { i18n } from '../../../../shared/i18n';
import type { ContextDraft, ConversationTarget, ConversationThread, TurnHandle, TurnRequest } from '../../../../shared/plugin-api/renderer';
import { runTargetTurn } from '../../../../shared/conversation';
import type { ConversationPanelApi } from '../panel-api';
import { hostParts } from './composer-fixtures';
import { chatThread, world } from './draft-world';
import { createTargetController } from './targets';
import { fixture, thread } from './targets-fixture';
import { targetTurns } from './turn-fake';

/** The base host's target controller (req-938): which conversation is on screen, its thread, a send with the vaults of the workspace in front. */

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('createTargetController', () => {
  it('starts on the model; without a target that keeps the day, the day is the model\'s', () => {
    const f = fixture();
    const c = createTargetController(f.api, hostParts(f.api));
    expect(c.activeId()).toBe('model');
    f.register();
    expect(c.dayHolder()).toBeNull();
  });

  it('shows the owner words while the target answers and offers an open answer card', async () => {
    const f = fixture();
    const c = createTargetController(f.api, hostParts(f.api));
    f.register();
    c.select('t.mc');
    await settle();
    const sending = c.send('hello');
    expect(c.busy()).toBe(true);
    expect(c.thread()?.messages.at(-1)).toMatchObject({ role: 'user', text: 'hello' });
    await sending;
    expect(c.busy()).toBe(false);
    expect(f.sent).toEqual(['hello']);
    expect(c.choices()?.choices?.[0]?.label).toBe('One');
  });

  it("milestone 857's later change (B3): an attachment main left out is said under the thread, in the catalog's words", async () => {
    const f = fixture();
    const start = f.api.conversations.startTurn;
    (f.api.conversations as { startTurn: typeof start }).startTurn = (id, turn, sink) => {
      const handle = start(id, turn, sink);
      return { ...handle, result: handle.result.then((result) => ({ ...result, refused: [{ path: 'closed/c.md', reason: 'closed' as const }] })) };
    };
    const c = createTargetController(f.api, hostParts(f.api));
    f.register();
    c.select('t.mc');
    await settle();
    await c.send('hello');
    expect(c.thread()?.notice).toBe(i18n.t('conversation.attachment.refused.closed', { path: 'closed/c.md' }));
    expect(c.thread()?.notice).toContain('closed for this model');
  });

  it('reads the thread again when the target says it changed on its own (SDK 1.43)', async () => {
    const f = fixture();
    const c = createTargetController(f.api, hostParts(f.api));
    f.register();
    c.select('t.mc');
    await settle();
    expect(c.thread()?.attached).toEqual(['T-0130.md attached']);
    f.changeThread('Other note');
    await settle();
    expect(c.thread()?.title).toBe('Other note');
    c.destroy();
    expect(f.threadListenerCount()).toBe(0);
  });

  it('reads once more for the changes that came while a read was running, the first one or a later one', async () => {
    const w = world();
    w.targets.select('t.p');
    w.change();
    w.change();
    expect(w.reads).toHaveLength(1);
    w.reads[0]!.resolve(chatThread('a.md', { title: 'before' }));
    await settle();
    expect(w.reads).toHaveLength(2);
    w.change();
    w.change();
    w.reads[1]!.resolve(chatThread('a.md', { title: 'after' }));
    await settle();
    expect([w.targets.thread()?.title, w.reads.length]).toEqual(['after', 3]);
    w.reads[2]!.resolve(chatThread('a.md', { title: 'last' }));
    await settle();
    expect([w.targets.thread()?.title, w.reads.length]).toEqual(['last', 3]);
  });

  it('a read of a chat he left holds up no change of the next one', async () => {
    const w = world();
    w.targets.select('t.p');
    w.reads[0]!.resolve(chatThread('a.md'));
    await settle();
    w.change(); // never answered
    void w.targets.openThread('b.md');
    await settle();
    w.reads[2]!.resolve(chatThread('b.md', { title: 'before' }));
    await settle();
    w.change();
    w.reads[3]!.resolve(chatThread('b.md', { title: 'after' }));
    await settle();
    expect(w.targets.thread()?.title).toBe('after');
  });

  it("req-944: sends the composer's chips and attachments — the note's block; a `vault` chip of an old caller gathers nothing", async () => {
    const f = fixture();
    f.setTargets('mc');
    const c = createTargetController(f.api, hostParts(f.api));
    c.request('t.mc');
    await settle();
    await c.send('About the day', { chips: ['note'], note: 'days/day.md', attachments: [{ kind: 'file', path: 'a.md', text: 'Inhalt' }] });
    expect(f.drafts.map((draft) => draft.chips)).toEqual([['note']]);
    expect(f.options[0]?.context).toBe('OPEN DOCUMENT day.md\n\nATTACHED FILE a.md — read-only reference.\nInhalt');
  });

  it('review of req-944: the note block rides only for the document the chip showed — a focus that moved sends none', async () => {
    const f = fixture();
    f.setTargets('mc');
    const c = createTargetController(f.api, hostParts(f.api));
    c.request('t.mc');
    await settle();
    await c.send('About the day', { chips: ['note'], note: 'days/other.md' });
    expect(f.options[0]?.context).toBeUndefined();
  });

  it('refuses to send on the model target', async () => {
    const { api } = fixture();
    const c = createTargetController(api, hostParts(api));
    expect(await c.send('x')).toBe(false);
  });
});

describe('a target the owner chooses (SDK 1.67 conversations.select)', () => {
  it('takes a registered target, ignores one nobody registered and keeps the Model for it', async () => {
    const f = fixture();
    const c = createTargetController(f.api, hostParts(f.api));
    f.register();
    c.select('nobody');
    expect(c.activeId()).toBe('model');
    c.request('t.mc');
    await settle();
    expect(c.activeId()).toBe('t.mc');
    expect(c.thread()?.title).toBe('Chat');
  });

  it('waits a moment for a target that appears right after the request (a ticket opening)', async () => {
    const f = fixture();
    const c = createTargetController(f.api, hostParts(f.api));
    c.request('t.mc');
    expect(c.activeId()).toBe('model');
    f.register();
    await settle();
    expect(c.activeId()).toBe('t.mc');
  });

  it('does not switch by itself when a target appears', () => {
    const f = fixture();
    const c = createTargetController(f.api, hostParts(f.api));
    f.register();
    expect(c.activeId()).toBe('model');
  });

  it('falls back to the Model when the active target goes away', async () => {
    const f = fixture();
    const c = createTargetController(f.api, hostParts(f.api));
    f.setTargets('mc+pia');
    c.request('t.pia');
    await settle();
    expect(c.activeId()).toBe('t.pia');
    f.setTargets('mc');
    expect(c.activeId()).toBe('model');
  });
});

describe('the LED (SDK 1.67 needsAttention)', () => {
  it('marks the dock icon while a target has news', async () => {
    const f = fixture();
    const c = createTargetController(f.api, hostParts(f.api));
    f.setTargets('mc+pia');
    expect(c.anyAttention()).toBe(false);
    const heard: number[] = [];
    c.subscribe(() => heard.push(1));
    f.light(true);
    expect(c.anyAttention()).toBe(true);
    expect(heard.length).toBeGreaterThan(0);
  });

  it('tells the target it was seen only while its loaded thread is the one shown', async () => {
    const f = fixture();
    const c = createTargetController(f.api, hostParts(f.api));
    f.setTargets('mc+pia');
    f.light(true);
    // The Model is shown: not seen.
    c.lookedAt();
    expect(f.seenCalls()).toBe(0);
    // Another target is shown: not seen.
    c.select('t.mc');
    c.lookedAt();
    expect(f.seenCalls()).toBe(0);
    // Pia is selected but her thread is not loaded yet: not seen.
    c.select('t.pia');
    c.lookedAt();
    expect(f.seenCalls()).toBe(0);
    await settle();
    c.lookedAt();
    expect(f.seenCalls()).toBe(1);
    expect(c.anyAttention()).toBe(false);
    // Nothing lit: no call.
    c.lookedAt();
    expect(f.seenCalls()).toBe(1);
  });

  it('stops listening to a target that went away and on destroy', () => {
    const f = fixture();
    const c = createTargetController(f.api, hostParts(f.api));
    f.setTargets('mc+pia');
    expect(f.attentionListenerCount()).toBe(1);
    f.setTargets('mc');
    expect(f.attentionListenerCount()).toBe(0);
    f.setTargets('mc+pia');
    c.destroy();
    expect(f.attentionListenerCount()).toBe(0);
  });
});

describe('the day and a work arriving (req-585, SDK 1.97)', () => {
  /** A target with topics that keeps the day on `general`, like Pia. */
  function dayTarget(): ConversationTarget & { readonly turned: string[] } {
    let topic = 'general';
    const turned: string[] = [];
    return {
      id: 't.day',
      label: 'Pia',
      dayTopic: 'general',
      turned,
      thread: () => Promise.resolve(thread(`Pia ${topic}`)),
      send: () => Promise.resolve(thread(`Pia ${topic}`)),
      act: () => Promise.resolve(thread(`Pia ${topic}`)),
      newThread: () => Promise.resolve(thread('New chat')),
      topic: () => topic,
      setTopic: (next) => {
        topic = next;
        turned.push(next);
        return Promise.resolve(thread(`Pia ${topic}`));
      },
    };
  }

  it('starts on Pia’s own chats, whatever other target keeps a day', () => {
    const targets = [dayTarget(), { ...dayTarget(), id: 'assistant.chat', dayTopic: undefined }];
    const api = {
      documents: { onChange: () => () => undefined, active: () => null },
      backend: { invoke: () => Promise.resolve({}) },
      conversations: { targets: () => targets, onTargetsChange: () => () => undefined },
    } as unknown as ConversationPanelApi;
    expect(createTargetController(api, hostParts(api)).dayHolder()).toBe('assistant.chat');
  });

  it('names the target that keeps the day, turns it to its day topic, and a fresh select turns it again', async () => {
    const day = dayTarget();
    const api = {
      documents: { onChange: () => () => undefined, active: () => null },
      backend: { invoke: () => Promise.resolve({}) },
      conversations: { targets: () => [day], onTargetsChange: () => () => undefined },
    } as unknown as ConversationPanelApi;
    const c = createTargetController(api, hostParts(api));
    expect(c.dayHolder()).toBe('t.day');
    c.select('t.day', 'T-0004');
    await settle();
    expect(c.thread()?.title).toBe('Pia T-0004');
    c.select('t.day');
    await settle();
    expect(c.topic()).toBe('general');
    c.select('t.day');
    expect(day.turned).toEqual(['T-0004', 'general']);
    c.select('t.day', undefined, true);
    await settle();
    // A work arriving opens on its newest chat: the topic is turned to again even though it is on screen.
    expect(day.turned).toEqual(['T-0004', 'general', 'general']);
  });
});

describe('a target’s commands (req-784, SDK 1.134)', () => {
  it('lists the active target’s commands, none on the model, and runs one by id, taking the thread it answers', async () => {
    const f = fixture();
    const c = createTargetController(f.api, hostParts(f.api));
    f.register();
    expect(c.commands()).toEqual([]);
    await c.runCommand('fresh');
    expect(f.ran).toEqual([]);
    c.select('t.mc');
    await settle();
    expect(c.commands().map((command) => command.id)).toEqual(['fresh']);
    const running = c.runCommand('fresh');
    expect(c.busy()).toBe(true);
    expect(c.commands()).toEqual([]);
    await running;
    expect(f.ran).toEqual(['fresh']);
    expect(c.busy()).toBe(false);
    expect(c.thread()?.title).toBe('Fresh');
  });
});

describe('Stop on a target that stops (req-878, SDK 1.160)', () => {
  it('sends through the base\'s adapter with a signal, and Stop aborts it', async () => {
    const signals: (AbortSignal | undefined)[] = [];
    const empty: ConversationThread = { id: 's', title: 'Chat', messages: [] };
    const pia: ConversationTarget = {
      id: 't.pia',
      label: 'Pia',
      stops: true,
      thread: () => Promise.resolve(empty),
      send: (text, options) => {
        signals.push(options?.signal);
        return new Promise((resolve) =>
          options?.signal?.addEventListener('abort', () => resolve({ ...empty, messages: [{ id: 'u', role: 'user', text }, { id: 'a', role: 'agent', text: 'Stopped.' }] }), { once: true }),
        );
      },
      act: () => Promise.resolve(empty),
      newThread: () => Promise.resolve(empty),
    };
    const api = {
      documents: { onChange: () => () => undefined, active: () => null },
      conversations: {
        turnVaults: () => Promise.resolve([]),
        targets: () => [pia],
        startTurn: targetTurns(() => [pia]),
        onTargetsChange: () => () => undefined,
        select: () => undefined,
        onSelect: () => () => undefined,
      },
    } as unknown as ConversationPanelApi;
    const c = createTargetController(api, hostParts(api));
    c.select('t.pia');
    await settle();
    expect(c.stoppable()).toBe(false);
    const sending = c.send('Plan the week');
    expect(c.busy()).toBe(true);
    expect(c.stoppable()).toBe(true);
    await settle(); // req-939: past the preparing (the turn's vaults), the turn runs
    expect(c.stoppable()).toBe(true);
    c.stop();
    await sending;
    expect(signals[0]?.aborted).toBe(true);
    expect(c.busy()).toBe(false);
    expect(c.stoppable()).toBe(false);
    expect(c.thread()?.messages.at(-1)?.text).toBe('Stopped.');
  });
});

describe('the working clock and the notice (req-941)', () => {
  it('knows when the work began, and forgets it when the work ends', async () => {
    const f = fixture();
    f.setTargets('mc');
    const c = createTargetController(f.api, hostParts(f.api));
    c.request('t.mc');
    await settle();
    expect(c.busySince()).toBeNull();
    const before = Date.now();
    const sending = c.send('Go');
    expect(c.busySince()).toBeGreaterThanOrEqual(before);
    await sending;
    expect(c.busySince()).toBeNull();
  });

  it("hands out the target's dismiss, which takes the thread it answers; none on the model", async () => {
    const f = fixture();
    f.setTargets('mc+pia');
    const c = createTargetController(f.api, hostParts(f.api));
    expect(c.noticeDismiss()).toBeNull();
    c.request('t.pia');
    await settle();
    expect(c.noticeDismiss()).toBeNull();
    c.select('t.mc');
    await settle();
    c.noticeDismiss()?.();
    await settle();
    expect(f.dismissed()).toBe(1);
    expect(c.thread()?.title).toBe('Dismissed');
  });
});
