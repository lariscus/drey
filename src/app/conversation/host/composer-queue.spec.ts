import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mount, pia, settle, sided, withResizeObserver } from './composer-fixtures';
import { DraftStore } from './drafts';
import type { DraftStorage } from './draft-disk';

/**
 * The reviews of req-945 B1 and of B2's first commit: the base composer's queue belongs to the conversation it was
 * typed in, and goes out only where its turn landed.
 */

withResizeObserver({ beforeAll, afterAll });
afterEach(() => {
  document.body.textContent = '';
});

describe('review of B1: the queue goes out only where it was typed', () => {
  /** One turn running in the Assistant's chat c1, a message queued behind it. */
  function queued(options: { stops?: boolean } = {}) {
    const s = sided();
    const m = mount(s.target, options);
    m.type('First');
    m.send();
    m.type('Second');
    m.send();
    return { s, m };
  }

  it('another chat on screen: nothing goes elsewhere; once the turn is in, the queue waits in the draft of its chat', async () => {
    const { m } = queued();
    m.show({ chat: 'c2' });
    expect(m.panel.querySelector('.chip.queued')).toBeNull();
    m.sends[0]!.answer(true, 'c1');
    await settle();
    expect(m.sends.map((one) => one.text)).toEqual(['First']);
    expect(m.drafts.text('assistant|c1')).toBe('Second');
  });

  it('another target on screen (Pia) never receives the queued message', async () => {
    const { m } = queued();
    m.show({ target: pia });
    m.sends[0]!.answer(true);
    await settle();
    expect(m.sends.map((one) => [one.target, one.text])).toEqual([['assistant', 'First']]);
    expect(m.drafts.text('assistant|c1')).toBe('Second');
  });

  /** A new chat (its own token) on screen with one turn running and a message queued behind it. */
  function inNewChat() {
    const s = sided();
    const m = mount(s.target);
    m.show({ chat: 'new|work|1' });
    m.type('First');
    m.send();
    m.type('Second');
    m.send();
    return m;
  }

  it('a new chat that got its id keeps its queue: it goes out there', async () => {
    const m = inNewChat();
    m.show({ chat: 's-9' });
    m.sends[0]!.answer(true, 's-9');
    await settle();
    expect(m.sends.map((one) => one.text)).toEqual(['First', 'Second']);
  });

  it('a switch to an existing chat while a new chat answers its first turn: the queue goes to the new chat, never out there', async () => {
    const m = inNewChat();
    m.show({ chat: 'c-old' });
    m.sends[0]!.answer(true, 's-9');
    await settle();
    expect(m.sends.map((one) => one.text)).toEqual(['First']);
    expect(m.drafts.text('assistant|s-9')).toBe('Second');
    expect(m.drafts.text('assistant|c-old')).toBe('');
  });

  it('a second new chat while the first answers: the queue stays the first one\'s', async () => {
    const m = inNewChat();
    m.show({ chat: 'new|work|2' });
    m.sends[0]!.answer(true, 's-9');
    await settle();
    expect(m.sends.map((one) => one.text)).toEqual(['First']);
    expect(m.drafts.text('assistant|s-9')).toBe('Second');
  });

  it('a message queued in another chat while this one answered goes out there once the turn is in', async () => {
    const { m } = queued();
    m.show({ chat: 'c2' });
    m.type('Third');
    m.send();
    m.sends[0]!.answer(true, 'c1');
    await settle();
    expect(m.sends.map((one) => one.text)).toEqual(['First', 'Third']);
    expect(m.drafts.text('assistant|c1')).toBe('Second');
  });

  it('a send that fails after a switch gives the words and the queue back to the chat they were typed in', async () => {
    const { m } = queued();
    m.show({ chat: 'c2' });
    m.sends[0]!.fail();
    await settle();
    expect(m.drafts.text('assistant|c1')).toBe('First\n\nSecond');
    expect(m.editor.state.doc.toString()).toBe('');
  });

  it('Stop, by the button or Escape: the first gives the waiting message back and the turn runs on, the second ends the turn', async () => {
    for (const how of ['button', 'escape'] as const) {
      const { m } = queued();
      const stop = (): void => {
        if (how === 'button') {
          m.button().click();
        } else {
          m.editor.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        }
      };
      stop();
      expect([m.stops, m.editor.state.doc.toString(), m.button().classList.contains('stop')]).toEqual([[], 'Second', true]);
      expect(m.panel.querySelector('.chip.queued')).toBeNull();
      stop();
      expect(m.stops).toEqual(['assistant']);
      m.sends[0]!.answer(true);
      await settle();
      expect(m.sends).toHaveLength(1);
      expect(m.editor.state.doc.toString()).toBe('Second');
      document.body.textContent = '';
    }
  });

  it('after a Stop gave the message back, the turn still answers; an edit makes the button Send, and the message queues again', async () => {
    const { m } = queued();
    m.button().click();
    m.type('Second, better');
    expect(m.button().classList.contains('stop')).toBe(false);
    m.button().click();
    expect([m.stops, m.sends.length]).toEqual([[], 1]);
    m.sends[0]!.answer(true);
    await settle();
    expect(m.sends.map((one) => one.text)).toEqual(['First', 'Second, better']);
    // The same words typed anew behind the next turn are words to send, not the ones given back.
    m.type('Second');
    expect(m.button().classList.contains('stop')).toBe(false);
  });

  it('both Stops before the turn was taken give the words and the queue back', async () => {
    const { m } = queued();
    m.button().click();
    m.button().click();
    m.sends[0]!.answer(false);
    await settle();
    expect(m.sends).toHaveLength(1);
    expect(m.editor.state.doc.toString()).toBe('First\n\nSecond');
  });

  it('a send that fails is a turn not taken: the words and the queue come back, nothing is left unhandled', async () => {
    const { m } = queued();
    m.type('typed meanwhile');
    m.sends[0]!.fail();
    await settle();
    expect(m.editor.state.doc.toString()).toBe('First\n\nSecond\n\ntyped meanwhile');
    expect(m.panel.querySelector('.chip.queued')).toBeNull();
  });

  it('a composer destroyed while a message queued sends nothing after; the queue, and words a failed turn did not take, go to the draft', async () => {
    const answered = queued().m;
    answered.composer.destroy();
    answered.sends[0]!.answer(true);
    await settle();
    expect(answered.sends).toHaveLength(1);
    expect(answered.drafts.text('assistant|c1')).toBe('Second');
    const failed = queued().m;
    failed.composer.destroy();
    failed.sends[0]!.fail();
    await settle();
    expect(failed.drafts.text('assistant|c1')).toBe('First\n\nSecond');
  });

  it('req-945 B2: what queued behind a turn the conversation runs itself goes out once it is in; Stop gives it back', async () => {
    const s = sided();
    const m = mount(s.target);
    m.running(true);
    m.composer.render();
    m.type('Second');
    m.send();
    expect([m.sends.length, m.panel.querySelector('.chip.queued')?.textContent?.includes('Second')]).toEqual([0, true]);
    m.running(false);
    m.composer.render();
    expect(m.sends.map((one) => one.text)).toEqual(['Second']);
    m.sends[0]!.answer(true);
    await settle();
    m.running(true);
    m.composer.render();
    m.type('Third');
    m.send();
    m.send(); // Stop: the input is empty
    expect(m.editor.state.doc.toString()).toBe('Third');
    m.running(false);
    m.composer.render();
    expect(m.sends).toHaveLength(1);
  });

  it('a busy conversation that cannot stop rests its button while the input is empty', () => {
    const s = sided();
    const m = mount(s.target, { stops: false });
    m.type('First');
    m.send();
    m.composer.render();
    expect([m.button().disabled, m.button().classList.contains('stop')]).toEqual([true, false]);
    m.type('Second');
    expect(m.button().disabled).toBe(false);
  });

  it("Pia's restore keeps what was typed meanwhile; dropped files go to a conversation that stages them", async () => {
    const m = mount(pia);
    m.type('Plan');
    m.send();
    m.type('more');
    m.sends[0]!.answer(false);
    await settle();
    expect(m.editor.state.doc.toString()).toBe('Plan\n\nmore');
    const s = sided();
    const sidedMount = mount(s.target);
    const drop = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
    Object.defineProperty(drop, 'dataTransfer', { value: { files: [new File(['x'], 'd.md')] } });
    sidedMount.editor.contentDOM.dispatchEvent(drop);
    expect(s.calls).toEqual(['stage:d.md']);
  });
});

describe('D-293: the Assistant switched off while its turn runs', () => {
  /** A window storage in memory. */
  function storage(): DraftStorage {
    const items = new Map<string, string>();
    return {
      get length() {
        return items.size;
      },
      key: (i) => [...items.keys()][i] ?? null,
      getItem: (key) => items.get(key) ?? null,
      setItem: (key, value) => void items.set(key, value),
      removeItem: (key) => void items.delete(key),
    };
  }

  for (const how of ['another target on screen', 'the composer taken away'] as const) {
    it(`${how}: the queued words wait in the chat's draft, also after a restart`, async () => {
      const disk = { storage: storage(), privacyOf: async () => 'open' as const };
      const s = sided();
      const m = mount(s.target, { drafts: new DraftStore(disk) });
      m.type('First');
      m.send();
      m.type('Second');
      m.send();
      // The switch takes the Assistant's target away: the panel shows Pia, or the composer goes.
      if (how === 'another target on screen') {
        m.show({ target: pia });
      } else {
        m.composer.destroy();
      }
      m.sends[0]!.answer(true, 'c1');
      await settle();
      expect(m.sends.map((one) => one.text)).toEqual(['First']);
      expect(m.drafts.text('assistant|c1')).toBe('Second');
      await settle();
      expect(new DraftStore(disk).text('assistant|c1')).toBe('Second');
    });
  }
});
