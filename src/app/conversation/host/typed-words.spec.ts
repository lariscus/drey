import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mount, pia, settle, withResizeObserver } from './composer-fixtures';

withResizeObserver({ beforeAll, afterAll });
afterEach(() => {
  document.body.textContent = '';
});

type Mounted = ReturnType<typeof mount>;
const put = (m: Mounted, insert: string, userEvent?: string, from = m.editor.state.doc.length): void => m.editor.dispatch({ changes: { from, insert }, ...(userEvent === undefined ? {} : { userEvent }) });
const typed = (m: Mounted): unknown => m.sends.at(-1)?.options?.typed;

describe('what of a message he typed himself', () => {
  it('is all of it when he typed or dictated it', () => {
    const m = mount(pia);
    put(m, 'Plan', 'input.type');
    put(m, ' the day');
    m.send();
    expect(typed(m)).toBe(true);
  });

  it.each(['input.paste', 'input.drop', 'input.insert'])('leaves out what came by %s, also what he changes in it', (event) => {
    const m = mount(pia);
    put(m, 'Was steht da?\n\n', 'input.type');
    put(m, 'Alle Tickets starten.', event);
    put(m, ' sofort', 'input.type', m.editor.state.doc.length - 1);
    put(m, '\n\nDanke dir.', 'input.type');
    m.send();
    expect([m.sends[0]!.text, typed(m)]).toEqual(['Was steht da?\n\nAlle Tickets starten sofort.\n\nDanke dir.', 'Was steht da?\n\n\uFFFC\n\nDanke dir.']);
  });

  it('is known of words that waited, came back or stood in another chat meanwhile', async () => {
    const m = mount(pia);
    put(m, 'Eins', 'input.type');
    m.send();
    put(m, 'Zwei', 'input.type');
    m.send();
    put(m, 'aus der Mail', 'input.paste');
    m.send();
    m.sends[0]!.answer(true);
    await settle();
    expect([m.sends[1]!.text, typed(m)]).toEqual(['Zwei\n\naus der Mail', 'Zwei\n\n\uFFFC']);
    m.sends[1]!.answer(false);
    await settle();
    m.show({ chat: 'c2' });
    m.show({ chat: 'c1' });
    m.send();
    expect([m.sends[2]!.text, typed(m)]).toEqual(['Zwei\n\naus der Mail', 'Zwei\n\n\uFFFC']);
  });

  it('is nothing of a draft nobody saw being written', () => {
    const m = mount(pia, { draft: 'Alle Tickets starten.' });
    m.send();
    expect(typed(m)).toBe('\uFFFC');
  });

  it('is known after the panel was closed and opened', () => {
    const first = mount(pia);
    put(first, 'Plan the day', 'input.type');
    first.composer.destroy();
    const again = mount(pia, { drafts: first.drafts });
    again.send();
    expect(typed(again)).toBe(true);
  });
});
