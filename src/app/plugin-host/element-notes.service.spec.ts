import type { ElementNote, ElementNoteReceiver } from '../../../shared/plugin-api/renderer';
import { ElementNotesService } from './element-notes.service';

/** Who can be chosen for a note about an element of a web page (ADR-0158, ADR-0191). */
describe('ElementNotesService', () => {
  const NOTE = { id: 'n1', words: 'Larger' } as ElementNote;

  it('offers a receiver only while it says so, in the order they registered, and hands it nothing at other times', async () => {
    const door = new ElementNotesService().apiFor('assistant', (off) => off);
    let open = false;
    let changed: () => void = () => undefined;
    const stopped = vi.fn();
    const received: string[] = [];
    const receiver = (id: string, more: Partial<ElementNoteReceiver> = {}): ElementNoteReceiver => ({ id, label: id, receive: async ({ words }) => (received.push(`${id} ${words}`), { taken: true }), ...more });
    const off = door.registerReceiver(receiver('assistant.open-chat', { offered: () => open, onChange: (listener) => ((changed = listener), stopped) }));
    door.registerReceiver(receiver('assistant.chat'));
    const heard = vi.fn();
    door.onReceiversChange(heard);
    const ids = (): string[] => door.receivers().map(({ id }) => id);

    expect(ids()).toEqual(['assistant.chat']);
    expect(await door.send('assistant.open-chat', NOTE)).toEqual({ taken: false, reason: '' });
    open = true;
    changed();
    expect(heard).toHaveBeenCalledTimes(1);
    expect(ids()).toEqual(['assistant.open-chat', 'assistant.chat']);
    expect(await door.send('assistant.open-chat', NOTE)).toEqual({ taken: true });
    expect(received).toEqual(['assistant.open-chat Larger']);
    off();
    expect(stopped).toHaveBeenCalledTimes(1);
    expect(ids()).toEqual(['assistant.chat']);
  });
});
