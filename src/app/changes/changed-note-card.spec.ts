// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { i18n } from '../../../shared/i18n';
import type { ConversationCard } from '../../../shared/plugin-api/renderer';
import type { I18nService } from '../i18n';
import { changedNoteCard } from './changed-note-card';
import type { ChangesService } from './changes.service';

const data = { vaultId: 'v', path: 'trips/reisen.md', step: 's1', places: 6 };
const card: ConversationCard = { id: 'n0', kind: 'card', text: data.path, render: { renderer: 'core.changed-note', data } };

function drawn(state: 'open' | 'closed') {
  const changes = { stepState: () => state, onChange: () => () => undefined, undo: vi.fn(async () => undefined), openNote: vi.fn() };
  const renderer = changedNoteCard(changes as unknown as ChangesService, { t: i18n.t.bind(i18n) } as unknown as I18nService);
  const { node } = renderer.draw(card, { rerender: () => undefined } as never) as { node: HTMLElement };
  return { changes, node, undo: node.querySelector<HTMLButtonElement>('.changed-note-undo')! };
}

describe('the line of a changed note in the chat', () => {
  it('names the note and its places, opens it, and takes back this request alone', () => {
    const { changes, node, undo } = drawn('open');
    expect(node.textContent).toBe('reisen.md6 places');
    node.querySelector<HTMLButtonElement>('.changed-note-open')!.click();
    undo.click();
    expect(changes.openNote).toHaveBeenCalledWith(data);
    expect(changes.undo).toHaveBeenCalledWith(data, { first: 's1', last: 's1' });
  });

  it('offers no Undo once the text before is gone', () => {
    const { changes, undo } = drawn('closed');
    undo.click();
    expect(undo.disabled).toBe(true);
    expect(changes.undo).not.toHaveBeenCalled();
  });
});
