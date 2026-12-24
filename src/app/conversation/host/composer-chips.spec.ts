// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { CompletionContext } from '@codemirror/autocomplete';
import { i18n } from '../../../../shared/i18n';
import type { ComposerChip, MentionItem, TurnAttachment } from '../../../../shared/plugin-api/renderer';
import type { ComposerChipsHost, ConversationPanelApi } from '../panel-api';
import { createComposerChips } from './composer-chips';

function fixture(options: { chips?: { chip: ComposerChip; state: { on: boolean; title: string } }[]; mentions?: MentionItem[] } = {}) {
  const listeners = { chips: 0 };
  const toggled: string[] = [];
  const pluginChips = options.chips ?? [];
  const api = {
    i18n,
    documents: { get: (path: string) => (path === 'tickets/T-1/ticket.md' ? { name: 'T-1 Plan' } : null) },
    vault: { listVaults: () => Promise.resolve([{ id: 'notes', name: 'Notes', active: true }]) },
    conversations: {
      composerChips: () => pluginChips,
      onComposerChips: () => {
        listeners.chips += 1;
        return () => (listeners.chips -= 1);
      },
      mentions: () => Promise.resolve(options.mentions ?? []),
    },
  } as unknown as ConversationPanelApi;
  const calls: string[] = [];
  let attachments: TurnAttachment[] = [
    { kind: 'file', path: 'notes/a.md' },
    { kind: 'file', path: 'notes/a.md', text: 'again' },
    { kind: 'scratch', path: 'Untitled 1' },
    { kind: 'image', path: 'attachments/p.png' },
  ];
  let tools = true;
  const host: ComposerChipsHost = {
    context: () => ({ responderId: 'assistant', conversation: { id: 'chats/a.md' } }),
    note: () => 'tickets/T-1/ticket.md',
    dropNote: () => calls.push('note'),
    selection: () => ({ text: 'one\ntwo\n' }),
    dropSelection: () => calls.push('selection'),
    attachments: () => attachments,
    attach: (attachment) => {
      attachments = [...attachments, attachment];
      calls.push(`attach:${attachment.kind}`);
    },
    detach: (attachment) => calls.push(`detach:${attachment.kind}`),
    queued: () => 'later please',
    dropQueued: () => calls.push('queued'),
    lead: () => [{ label: 'T-1', look: 'target-attached' }, { label: 'Card', look: 'reference', drop: { title: 'Drop the reference', run: () => calls.push('reference') } }],
    tools: () => tools,
  };
  return { api, host, calls, listeners, toggled, hideTools: () => (tools = false) };
}

afterEach(() => {
  document.body.textContent = '';
});

describe("the base's chip row of a composer (req-944, SDK 1.169)", () => {
  it('review of 95f3e3f18: a note main left out of the last turn is marked, its title the reason', () => {
    const f = fixture();
    const chips = createComposerChips(f.api, { ...f.host, noteRefused: () => 'T-1 Plan was left out: it lies in a closed folder.' });
    chips.render();
    const note = chips.row.querySelector<HTMLElement>('.chip.note');
    expect([note?.className, note?.title]).toEqual(['chip note refused', 'T-1 Plan was left out: it lies in a closed folder.']);
  });

  it('draws the lead chips, the queued message, the selection, the note and each attachment once, in that order; each × calls the host', () => {
    const f = fixture();
    const chips = createComposerChips(f.api, f.host);
    chips.render();
    const row = [...chips.row.children] as HTMLElement[];
    expect(row.map((chip) => chip.className)).toEqual(['chip target-attached', 'chip reference', 'chip queued', 'chip selection', 'chip note', 'chip', 'chip scratch', 'chip image']);
    expect(row.map((chip) => chip.querySelector('.chip-name')?.textContent ?? chip.textContent)).toEqual(['T-1', 'Card', 'later please', 'Selection · 2 lines', 'T-1 Plan', 'a.md', 'Untitled 1', 'p.png']);
    for (const chip of row) {
      chip.querySelector<HTMLButtonElement>('.chip-x')?.click();
    }
    expect(f.calls).toEqual(['reference', 'queued', 'selection', 'note', 'detach:file', 'detach:scratch', 'detach:image']);
    expect(row[6]?.title).toBe('Unsaved tab: Untitled 1, attached via a .drafts/ snapshot at send time');
  });

  it("draws the plugins' chips in the tool row with their words and state; a click toggles in the conversation on screen", () => {
    const toggles: string[] = [];
    const web: ComposerChip = { id: 'assistant.web', icon: 'globe', state: () => null, toggle: (context) => toggles.push(context.responderId) };
    const f = fixture({ chips: [{ chip: web, state: { on: true, title: 'Web: on' } }] });
    const chips = createComposerChips(f.api, f.host);
    chips.render();
    const button = chips.tools.querySelector<HTMLButtonElement>('[data-chip="assistant.web"]');
    expect([button?.title, button?.getAttribute('aria-label'), button?.getAttribute('aria-pressed'), button?.classList.contains('on')]).toEqual(['Web: on', 'Web: on', 'true', true]);
    button?.click();
    expect(toggles).toEqual(['assistant']);
    // Owner, 2026-12-20: the Vault chip is gone — no `vault` chip is ever on, and the tool row has no Vault button.
    expect(chips.chips()).toEqual(['note', 'selection', 'assistant.web']);
    expect(chips.tools.querySelector('.vault')).toBeNull();
    f.hideTools();
    chips.render();
    expect([chips.tools.hidden, chips.chips()]).toEqual([true, ['note', 'selection']]);
  });

  it('a pick of the @ completion removes the @word and attaches the row', async () => {
    const f = fixture({ mentions: [{ label: 'plan.md', detail: 'notes', attachment: { kind: 'file', path: 'notes/plan.md' } }] });
    const chips = createComposerChips(f.api, f.host);
    const context = { matchBefore: () => ({ from: 4, to: 7, text: '@pl' }) } as unknown as CompletionContext;
    const result = await chips.mentions(context);
    const dispatched: unknown[] = [];
    const option = result?.options[0];
    expect([result?.from, option?.label, option?.detail]).toEqual([4, 'plan.md', 'notes']);
    (option?.apply as (view: unknown, completion: unknown, from: number, to: number) => void)({ dispatch: (tr: unknown) => dispatched.push(tr) }, option, 4, 7);
    expect(dispatched).toEqual([{ changes: { from: 4, to: 7, insert: '' } }]);
    expect(f.calls).toEqual(['attach:file']);
    expect(await chips.mentions({ matchBefore: () => null } as unknown as CompletionContext)).toBeNull();
  });

  it('gives its listeners back on destroy', () => {
    const f = fixture();
    const chips = createComposerChips(f.api, f.host);
    expect(f.listeners).toEqual({ chips: 1 });
    chips.destroy();
    expect(f.listeners).toEqual({ chips: 0 });
  });
});
