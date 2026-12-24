import { describe, expect, it } from 'vitest';
import { missingContextBlock } from '../../../../shared/conversation';
import type { ContextDraft } from '../../../../shared/plugin-api/renderer';
import type { ConversationPanelApi } from '../panel-api';
import { hostParts } from './composer-fixtures';
import { createTargetController } from './targets';
import { fixture } from './targets-fixture';

/** A send while something else is still going: its reference, the turn's vaults, a dismiss. Split from `targets.spec.ts` (req-940). */

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

async function world(gatherContext: (draft: ContextDraft) => Promise<never>) {
  const f = fixture();
  (f.api.conversations as { gatherContext: ConversationPanelApi['conversations']['gatherContext'] }).gatherContext = gatherContext;
  const c = createTargetController(f.api, hostParts(f.api));
  f.register();
  c.select('t.mc');
  await settle();
  return { f, c };
}

describe('a send while its reference is gathered', () => {
  it('a gathering that fails sends with the gap stated, and the chat is not left busy', async () => {
    const { f, c } = await world(() => Promise.reject(new Error('a provider broke')));
    expect(await c.send('still there?', { chips: ['note'], note: 'days/day.md' })).toBe(true);
    expect(f.options[0]?.context).toBe(missingContextBlock('context', 'the reference for this message').text);
    expect(f.options[0]?.context).not.toContain('a provider broke');
    expect(c.busy()).toBe(false);
  });

  it('Stop ends the wait and sends nothing', async () => {
    let seen: AbortSignal | undefined;
    const { f, c } = await world((draft) => {
      seen = draft.signal;
      return new Promise((_resolve, reject) => draft.signal?.addEventListener('abort', () => reject(new DOMException('stopped', 'AbortError'))));
    });
    const sending = c.send('slow vault?', { chips: ['note'], note: 'days/day.md' });
    await settle();
    expect([c.busy(), c.stoppable()]).toEqual([true, true]);
    c.stop();
    expect(seen?.aborted).toBe(true);
    expect(await sending).toBe(false);
    expect(f.sent).toEqual([]);
    expect([c.busy(), c.stoppable()]).toEqual([false, false]);
  });
});

describe('no Vault chip (owner, 2026-12-20)', () => {
  it('every send reaches every vault of the workspace in front, and no vault sections ride it', async () => {
    const f = fixture();
    f.setTargets('mc');
    const c = createTargetController(f.api, hostParts(f.api));
    c.request('t.mc');
    await settle();
    await c.send('Where is the doc?');
    expect(f.options[0]?.vaults).toEqual(['notes', 'arch']);
    expect(f.options[0]?.context).toBeUndefined();
    expect(f.drafts).toEqual([]);
  });
});

describe('Stop while the send is prepared (req-939)', () => {
  it('ends the wait for the turn\'s vaults and sends nothing', async () => {
    const f = fixture();
    f.setTargets('mc');
    let release: (ids: readonly string[]) => void = () => undefined;
    (f.api.conversations as { turnVaults: unknown }).turnVaults = () => new Promise<readonly string[]>((resolve) => (release = resolve));
    const c = createTargetController(f.api, hostParts(f.api));
    c.request('t.mc');
    await settle();
    const sending = c.send('never');
    expect(c.stoppable()).toBe(true);
    c.stop();
    expect(await sending).toBe(false);
    release([]);
    await settle();
    expect(f.sent).toEqual([]);
    expect(c.busy()).toBe(false);
  });
});

describe('one call at a time on a thread (review of req-941)', () => {
  it('offers no dismiss while the target works, and a send waits out a dismiss in flight instead of being overwritten by it', async () => {
    const f = fixture();
    f.setTargets('mc');
    const c = createTargetController(f.api, hostParts(f.api));
    c.request('t.mc');
    await settle();
    const sending = c.send('Go');
    expect(c.noticeDismiss()).toBeNull();
    await sending;
    const release = f.holdDismiss();
    c.noticeDismiss()?.();
    expect(c.busy()).toBe(true);
    expect(await c.send('Too early')).toBe(false);
    release();
    await settle();
    await settle();
    expect(c.busy()).toBe(false);
    expect(c.thread()?.title).toBe('Dismissed');
  });

  it("sends a message's button to the target's `actOnMessage`, never to a card's `act`", async () => {
    const f = fixture();
    f.setTargets('mc+pia');
    const c = createTargetController(f.api, hostParts(f.api));
    c.request('t.pia');
    await settle();
    expect(c.messageActions()).toBe(false);
    c.select('t.mc');
    await settle();
    expect(c.messageActions()).toBe(true);
    await c.actMessage('a', 'retry');
    expect(f.messageActs).toEqual(['a:retry']);
    expect(c.thread()?.title).toBe('Acted');
  });
});
