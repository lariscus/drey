// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { i18n } from '../../../shared/i18n';
import type { ConversationCard } from '../../../shared/plugin-api/renderer';
import type { I18nService } from '../i18n';
import { changedNoteCard } from './changed-note-card';
import type { ChangesService } from './changes.service';

const data = { vaultId: 'v', path: 'trips/reisen.md', step: 's1', places: 6 };
const changed: ConversationCard = { id: 'n0', kind: 'card', text: data.path, render: { renderer: 'core.changed-note', data } };

function drawn(at: { vaultId: string; path: string } | null, card = changed) {
  const changes = { noteOf: () => at, onChange: () => () => undefined, undo: vi.fn(async () => undefined), openNote: vi.fn() };
  const renderer = changedNoteCard(changes as unknown as ChangesService, { isOpen: () => false, partsOf: () => undefined, undo: vi.fn(), onDecided: () => () => undefined }, { t: i18n.t.bind(i18n) } as unknown as I18nService);
  const { node } = renderer.draw(card, { rerender: () => undefined } as never) as { node: HTMLElement };
  return { changes, node, undo: node.querySelector<HTMLButtonElement>('.changed-note-undo')! };
}

describe('the line of a changed note in the chat', () => {
  it('names the note and its places, opens it, and takes back this request alone', () => {
    const { changes, node, undo } = drawn(data);
    expect(node.textContent).toBe('reisen.md6 places');
    node.querySelector<HTMLButtonElement>('.changed-note-open')!.click();
    undo.click();
    expect(changes.openNote).toHaveBeenCalledWith(data);
    expect(changes.undo).toHaveBeenCalledWith(data, { first: 's1', last: 's1' });
  });

  it('names a calendar file as what it is, and opens it', () => {
    const file = { vaultId: 'v', path: 'trips/Crete.ics' };
    const { changes, node } = drawn(file, { ...changed, render: { renderer: 'core.changed-note', data: { ...file, created: true } } } as ConversationCard);
    expect(node.textContent).toBe('Crete.icscalendar file');
    const open = node.querySelector<HTMLButtonElement>('.changed-note-open')!;
    expect(open.title).toBe('Open in your calendar program: trips/Crete.ics');
    open.click();
    expect(changes.openNote).toHaveBeenCalledWith(expect.objectContaining(file));
  });

  it('goes on with a renamed note', () => {
    const at = { vaultId: 'w', path: 'old/trips.md' };
    const { changes, node, undo } = drawn(at);
    expect(node.textContent).toBe('trips.md6 places');
    node.querySelector<HTMLButtonElement>('.changed-note-open')!.click();
    undo.click();
    expect(changes.openNote).toHaveBeenCalledWith(at);
    expect(changes.undo).toHaveBeenCalledWith(at, { first: 's1', last: 's1' });
  });

  it('offers no Undo once the text before is gone', () => {
    const { changes, undo } = drawn(null);
    undo.click();
    expect(undo.disabled).toBe(true);
    expect(undo.title).toBe('The text before is not kept any more');
    expect(changes.undo).not.toHaveBeenCalled();
  });

  it('a note the answer made is called new and by its own name, and has nothing to take back', () => {
    const made = { vaultId: 'v', path: 'templates/prompts/reports/SKILL.md', name: 'Reports' };
    const { changes, node, undo } = drawn(null, { ...changed, render: { renderer: 'core.changed-note', data: made } });
    expect([node.textContent, undo]).toEqual(['Reportsnew', null]);
    node.querySelector<HTMLButtonElement>('.changed-note-open')!.click();
    expect(changes.openNote).toHaveBeenCalledWith(made);
  });
});

describe('the line of a changed drawing in the chat', () => {
  it('counts changes and takes them back through the drawing\u2019s own record, while that is open', () => {
    const at = { vaultId: 'v', path: 'heating/attachments/what-decides.drawio.svg' };
    const drawing: ConversationCard = { ...changed, render: { renderer: 'core.changed-note', data: { ...at, record: 'r1', places: 2 } } };
    const undo = vi.fn(async () => undefined);
    const notes = { onChange: () => () => undefined };
    const drawn = (open: boolean, parts = 2): HTMLElement =>
      (changedNoteCard(notes as unknown as ChangesService, { isOpen: () => open, partsOf: () => parts, undo, onDecided: () => () => undefined }, { t: i18n.t.bind(i18n) } as unknown as I18nService).draw(drawing, {} as never) as { node: HTMLElement }).node;
    const line = drawn(true);
    expect(line.textContent).toBe('what-decides.drawio.svg2 changes');
    line.querySelector<HTMLButtonElement>('.changed-note-undo')!.click();
    expect(undo).toHaveBeenCalledWith(at, 'r1');
    expect(line.querySelector<HTMLButtonElement>('.changed-note-undo')!.title).toBe('Undo the change in what-decides.drawio.svg');
    expect(drawn(true, 3).querySelector<HTMLButtonElement>('.changed-note-undo')!.title).toBe('Restore, also undoes other changes');
    expect(drawn(false).querySelector<HTMLButtonElement>('.changed-note-undo')!.disabled).toBe(true);
  });
});
