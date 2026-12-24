import { describe, expect, it, vi } from 'vitest';
import { ComposerChipsService, MENTION_LIMIT } from './composer-chips.service';
import type { ComposerChip, MentionSource } from '../../../shared/plugin-api/renderer';

const assistant = { responderId: 'assistant', conversation: { id: 'chats/a.md' } };
const pia = { responderId: 'tickets.mission-control', conversation: { id: null } };

function chip(id: string, on = false, extra: Partial<ComposerChip> = {}): ComposerChip & { readonly toggles: string[] } {
  const toggles: string[] = [];
  return { id, icon: 'globe', toggles, state: () => ({ on, title: `${id} ${on ? 'on' : 'off'}` }), toggle: (context) => toggles.push(context.responderId), ...extra };
}

const source = (id: string, items: MentionSource['items']): MentionSource => ({ id, items });

describe('ComposerChipsService (req-944, SDK 1.169)', () => {
  it('refuses and logs a chip or a source outside its plugin namespace, and a taken id; the earlier stays', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const service = new ComposerChipsService();
    service.registerChip('tickets', chip('assistant.web'));
    service.registerChip('assistant', chip('assistant.'));
    service.registerChip('assistant', chip('assistant.web', true));
    service.registerChip('assistant', chip('assistant.web', false));
    service.registerMentionSource('tickets', source('assistant.files', () => []));
    expect(service.chipsFor(assistant).map(({ chip: one, state }) => [one.id, state.on])).toEqual([['assistant.web', true]]);
    expect(warn).toHaveBeenCalledTimes(4);
    warn.mockRestore();
  });

  it("review of req-944: the conversation's owner consents — a chip stands in its plugin's conversations, never in another's", () => {
    const service = new ComposerChipsService();
    service.registerChip('assistant', chip('assistant.web'));
    service.registerChip('tickets', chip('tickets.board'));
    // The base's host draws both conversations: each shows only its owner's chip.
    expect(service.chipsFor(assistant).map(({ chip: one }) => one.id)).toEqual(['assistant.web']);
    expect(service.chipsFor(pia).map(({ chip: one }) => one.id)).toEqual(['tickets.board']);
    expect(service.chipsFor({ responderId: 'assistantx', conversation: { id: null } })).toEqual([]);
  });

  it('leaves out a chip not offered here (null), one that throws, and one with a malformed state', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const service = new ComposerChipsService();
    service.registerChip('assistant', chip('assistant.off', false, { state: () => null }));
    service.registerChip('assistant', chip('assistant.throws', false, { state: () => { throw new Error('no'); } }));
    service.registerChip('assistant', chip('assistant.bad', false, { state: () => ({ on: 'yes', title: 1 }) as never }));
    service.registerChip('assistant', chip('assistant.web'));
    expect(service.chipsFor(assistant).map(({ chip: one }) => one.id)).toEqual(['assistant.web']);
    warn.mockRestore();
  });

  it('tells its listeners of a registration, a change the plugin reports and a disposal; a toggle after the disposal does nothing', () => {
    const service = new ComposerChipsService();
    let report: () => void = () => undefined;
    let watching = 0;
    const web = chip('assistant.web', false, {
      onChange: (listener) => {
        report = listener;
        watching += 1;
        return () => (watching -= 1);
      },
    });
    let heard = 0;
    service.onChange(() => (heard += 1));
    const off = service.registerChip('assistant', web);
    const kept = service.chipsFor(assistant)[0]?.chip;
    report();
    off();
    kept?.toggle(assistant);
    expect([heard, watching, web.toggles, service.chipsFor(assistant)]).toEqual([3, 0, [], []]);
  });

  it('lists the @ rows of the sources that stand here, reads them (a malformed row is left out), caps them and survives a failing source', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const service = new ComposerChipsService();
    service.registerMentionSource('assistant', source('assistant.files', (query) => [
      { label: `${query}.md`, detail: 'notes', attachment: { kind: 'file', path: `notes/${query}.md` } },
      { label: 'bad', attachment: { kind: 'file', path: '' } } as never,
      { label: 'cast', attachment: { kind: 'script', path: 'x' } } as never,
    ]));
    service.registerMentionSource('assistant', source('assistant.broken', () => Promise.reject(new Error('down'))));
    service.registerMentionSource('tickets', source('tickets.tickets', () => [{ label: 'T-1', attachment: { kind: 'file', path: 't.md' } }]));
    expect(await service.mentions('plan', assistant)).toEqual([{ label: 'plan.md', detail: 'notes', attachment: { kind: 'file', path: 'notes/plan.md' } }]);
    const off = service.registerMentionSource('assistant', source('assistant.many', () => Array.from({ length: 80 }, (_, i) => ({ label: `${i}`, attachment: { kind: 'image' as const, path: `${i}.png` } }))));
    expect(await service.mentions('', assistant)).toHaveLength(MENTION_LIMIT);
    off();
    expect(await service.mentions('', assistant)).toHaveLength(1);
    warn.mockRestore();
  });
});
