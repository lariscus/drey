import { describe, expect, it } from 'vitest';
import type { ConversationMessage } from '../../../../shared/plugin-api/renderer';
import { ScreenAnswers } from './screen-answer';

/** SDK 1.232: what a strip hears of the answer on screen; the rest of the thread never reaches it. */
const said = (id: string, text: string, more: Partial<ConversationMessage> = {}): ConversationMessage => ({ id, role: 'agent', text, ...more });
const asked = (id: string, text: string): ConversationMessage => ({ id, role: 'user', text });
const OLD = [asked('u1', 'Hallo'), said('a1', 'Guten Tag.')];

function screen(messages: readonly ConversationMessage[] | null = OLD, running = false) {
  const on = { target: 'x.chat', no: 1, messages, busy: running };
  const listeners = new Set<() => void>();
  const answers = new ScreenAnswers({
    activeId: () => on.target,
    chat: () => ({ no: on.no, id: 'c', work: '', isNew: false, mayStay: false, unclear: false }),
    thread: () => (on.messages === null ? null : { id: 'c', title: 'C', messages: on.messages }),
    busy: () => on.busy,
    subscribe: (listener) => (listeners.add(listener), () => listeners.delete(listener)),
  });
  const show = (change: Partial<typeof on>) => {
    Object.assign(on, change);
    listeners.forEach((listener) => listener());
    return answers.answer();
  };
  return { answers, show, listeners };
}

describe('the answer on screen', () => {
  it('is nothing for what stood there when the chat was opened', () => {
    const { answers, show } = screen(null);
    expect(answers.answer()).toBeNull();
    expect(show({ messages: OLD })).toBeNull();
  });

  it('grows while it is written, and stays one answer when it lands under another id', () => {
    const { show } = screen();
    const pending = [...OLD, asked('pending', 'Und?')];
    expect(show({ busy: true, messages: pending })).toBeNull();
    const first = show({ messages: [...pending, said('live', 'Der Build', { thought: 'secret', steps: { label: '2 reads', tools: [] } })] });
    expect(first).toEqual({ no: first?.no, text: 'Der Build', state: 'writing' });
    // Between the live message and the landed one there may be none, or both.
    expect(show({ messages: pending })?.text).toBe('Der Build');
    const landed = [...OLD, asked('u2', 'Und?'), said('a2', 'Der Build ist da.')];
    expect(show({ messages: [...landed, said('live', 'Der Build ist da.')] })?.text).toBe('Der Build ist da.');
    expect(show({ messages: landed, busy: false })).toEqual({ no: first?.no, text: 'Der Build ist da.', state: 'done' });
  });

  it('leaves out the lines of a run, failures and orders', () => {
    const { show } = screen();
    const messages = [...OLD, said('l', 'npm test', { line: { time: '10:00' } }), said('e', 'x', { error: { title: 'No', lines: [] } }), said('h', 'T-1', { handOver: { ref: 'T-1' } }), said('a2', 'Fertig.')];
    show({ busy: true });
    expect(show({ messages })?.text).toBe('Fertig.');
  });

  it('is another answer for the next turn, also when a retry writes under the same id', () => {
    const { show } = screen();
    const before = show({ busy: true, messages: [...OLD, said('a2', 'Eins.')] });
    show({ busy: false });
    show({ busy: true });
    const again = show({ messages: [...OLD, said('a2', 'Zwei', { streaming: true })] });
    expect(again?.text).toBe('Zwei');
    expect(again?.no).not.toBe(before?.no);
  });

  it('stays silent for a turn that ran already when the chat came on screen, until the next one', () => {
    const { show } = screen([...OLD, said('live', 'Ich schreibe')], true);
    expect(show({ messages: [...OLD, said('live', 'Ich schreibe weiter.')] })).toBeNull();
    expect(show({ messages: [...OLD, said('a2', 'Ich schreibe weiter.')] })).toBeNull();
    expect(show({ busy: false })).toBeNull();
    expect(show({ messages: [...OLD, said('a2', 'Ich schreibe weiter.'), said('a3', 'Noch etwas.')] })?.text).toBe('Noch etwas.');
  });

  it('forgets the answer when another chat is on screen, and says at once that he went on', () => {
    const { answers, show, listeners } = screen();
    const heard: string[] = [];
    answers.onLeave(() => heard.push(answers.answer()?.state ?? ''));
    show({ busy: true, messages: [...OLD, said('live', 'Eins.')] });
    answers.leave();
    expect(heard).toEqual(['left']);
    expect(show({ messages: [...OLD, said('live', 'Eins. Zwei.')] })?.state).toBe('left');
    expect(show({ no: 2, messages: [said('b1', 'Anderer Chat.')], busy: false })).toBeNull();
    answers.destroy();
    expect(listeners.size).toBe(0);
  });
});
