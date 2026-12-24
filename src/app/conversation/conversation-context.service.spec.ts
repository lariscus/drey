import { describe, expect, it, vi } from 'vitest';
import { ConversationContextService } from './conversation-context.service';
import type { ContextDraft } from '../../../shared/plugin-api/renderer';
import { documentBlock, missingContextBlock } from '../../../shared/conversation';

const draft = (on: string[], extra: Partial<ContextDraft> = {}): ContextDraft => ({ responderId: 'tickets.mc', conversation: { id: null }, text: 'Hi', on, ...extra });

describe('ConversationContextService (req-883)', () => {
  it('gathers the providers the draft switches on, in its order; one that fails stands as a missing block', async () => {
    const service = new ConversationContextService();
    service.register({ id: 'a.one', label: 'the a.one', gather: async () => [{ source: 'a.one', text: 'ONE' }] });
    service.register({ id: 'a.bad', label: 'the bad one', gather: async () => Promise.reject(new Error('down')) });
    service.register({ id: 'a.two', label: 'the a.two', gather: async (d) => [{ source: 'a.two', text: `TWO ${d.text}` }] });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect((await service.gather(draft(['a.two', 'a.bad', 'a.one', 'nobody']))).map((b) => b.text)).toEqual(['TWO Hi', missingContextBlock('a.bad', 'the bad one').text, 'ONE']);
    warn.mockRestore();
    expect(await service.gather(draft([]))).toEqual([]);
    expect(service.register({ id: 'a.one', label: 'the second', gather: async () => [] })).toBeTypeOf('function'); // refused, logged
    expect((await service.gather(draft(['a.one']))).map((b) => b.text)).toEqual(['ONE']);
  });

  it('req-939: gathers every provider on a chip the draft has on, after those it names, without knowing their ids', async () => {
    const service = new ConversationContextService();
    service.register({ id: 'a.named', label: 'the named', gather: async () => [{ source: 'a.named', text: 'NAMED' }] });
    service.register({ id: 'a.sections', label: 'the sections', chip: 'a.chip', gather: async () => [{ source: 'a.sections', text: 'SECTIONS' }] });
    expect((await service.gather(draft(['a.named']))).map((b) => b.text)).toEqual(['NAMED']);
    expect((await service.gather(draft(['a.named'], { chips: ['a.chip'] }))).map((b) => b.text)).toEqual(['NAMED', 'SECTIONS']);
    // Named and on the chip: gathered once.
    expect((await service.gather(draft(['a.sections'], { chips: ['a.chip'] }))).map((b) => b.text)).toEqual(['SECTIONS']);
  });

  it("the base's document: the draft's, else the focus document; the selection with its path", async () => {
    const service = new ConversationContextService();
    expect(await service.gather(draft(['base.document', 'base.selection']))).toEqual([]);
    service.useSources({ focusDocument: () => 'notes/focus.md', selection: () => ({ path: 'notes/focus.md', text: 'the passage' }) });
    const blocks = await service.gather(draft(['base.document', 'base.selection']));
    expect(blocks.map((b) => b.text)).toEqual([
      'OPEN DOCUMENT notes/focus.md — the document the owner has open; this message is about it.',
      'SELECTION in notes/focus.md — the passage the owner has selected; read-only reference.\nthe passage',
    ]);
    service.useSources({ focusDocument: () => 'v1::notes/focus.md', edited: () => true, selection: () => null });
    expect((await service.gather(draft(['base.document'])))[0]?.text).toBe(
      'OPEN DOCUMENT v1:notes/focus.md — the document the owner has open; this message is about it. It has changes that are not saved yet: the file still holds the text before them.',
    );
    service.useSources({ focusDocument: () => null, selection: () => null });
    expect((await service.gather(draft(['base.document'], { document: 'concepts/a.md' })))[0]?.text).toMatch(/^OPEN DOCUMENT concepts\/a\.md/);
  });

  it('a provider that throws at once or rejects is stated in the turn, not dropped; the others still arrive (review)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const service = new ConversationContextService();
    service.register({
      id: 'a.sync',
      label: 'the quick one',
      gather: () => {
        throw new Error('at once');
      },
    });
    service.register({ id: 'a.one', label: 'the a.one', gather: async () => [{ source: 'a.one', text: 'ONE' }] });
    expect(await service.gather(draft(['a.sync', 'a.one']))).toEqual([missingContextBlock('a.sync', 'the quick one'), { source: 'a.one', text: 'ONE' }]);
    expect(JSON.stringify(await service.gather(draft(['a.sync'])))).not.toContain('at once'); // the raw error is logged, not sent
    expect(warn).toHaveBeenCalledWith('context provider "a.sync" failed: at once');
    warn.mockRestore();
  });

  it('has no time limit: a slow provider is waited for, and the send\'s Stop ends the wait with an AbortError (review)', async () => {
    const service = new ConversationContextService();
    let finish: (blocks: readonly { source: string; text: string }[]) => void = () => undefined;
    service.register({ id: 'a.slow', label: 'the a.slow', gather: () => new Promise((resolve) => (finish = resolve)) });
    const slow = service.gather(draft(['a.slow']));
    await new Promise((resolve) => setTimeout(resolve, 30));
    finish([{ source: 'a.slow', text: 'LATE' }]);
    expect((await slow).map((b) => b.text)).toEqual(['LATE']);
    const stop = new AbortController();
    const waiting = service.gather(draft(['a.slow'], { signal: stop.signal }));
    stop.abort();
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
  });

  it("the document block is the shared documentBlock — the wording Pia's string is built from in the specs", async () => {
    const service = new ConversationContextService();
    expect(await service.gather(draft(['base.document'], { document: 'concepts/a.md' }))).toEqual([documentBlock('concepts/a.md')]);
  });

  it('an unregistered provider gathers nothing again', async () => {
    const service = new ConversationContextService();
    const off = service.register({ id: 'a.one', label: 'the a.one', gather: async () => [{ source: 'a.one', text: 'ONE' }] });
    off();
    expect(await service.gather(draft(['a.one']))).toEqual([]);
  });
});

describe('a plugin\'s context provider (review of req-944)', () => {
  it('is its own by id, and hangs on its own chip — never on note, selection, the removed Vault chip or another plugin\'s', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const service = new ConversationContextService();
    const provider = (id: string, chip?: string) => ({ id, label: id, ...(chip === undefined ? {} : { chip: chip as never }), gather: async () => [{ source: id, text: id }] });
    service.registerFor('assistant', provider('assistant.vault', 'vault'));
    service.registerFor('assistant', provider('assistant.own', 'assistant.web'));
    service.registerFor('assistant', provider('assistant.plain'));
    service.registerFor('tickets', provider('assistant.forged'));
    service.registerFor('tickets', provider('tickets.note', 'note'));
    service.registerFor('tickets', provider('tickets.selection', 'selection'));
    service.registerFor('tickets', provider('tickets.web', 'assistant.web'));
    expect(warn).toHaveBeenCalledTimes(5);
    const blocks = await service.gather({ responderId: 'assistant', conversation: { id: null }, text: 'x', on: ['assistant.plain'], chips: ['vault' as never, 'note', 'selection', 'assistant.web'] });
    expect(blocks.map((block) => block.source).filter((source) => source.includes('.') && !source.startsWith('base.'))).toEqual(['assistant.plain', 'assistant.own']);
    warn.mockRestore();
  });
});
