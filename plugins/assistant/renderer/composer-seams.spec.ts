import { describe, expect, it } from 'vitest';
import type { ComposerChip, ComposerContext, DreyPluginApi, MentionSource } from '../../../shared/plugin-api/renderer';
import type { AssistantShared } from './assistant-shared';
import { fileMentions, registerComposerSeams } from './composer-seams';
import { ProfilePicks } from './profile-picks';
import type { VaultFileCache } from './vault-files';

const here: ComposerContext = { responderId: 'assistant', conversation: { id: null } };

function world() {
  let web = false;
  let available = false;
  const listeners = new Set<() => void>();
  const registered: { chip: ComposerChip | null; source: MentionSource | null } = { chip: null, source: null };
  const offs: string[] = [];
  const api = {
    i18n: { t: (key: string) => key },
    conversations: {
      registerComposerChip: (chip: ComposerChip) => {
        registered.chip = chip;
        return () => offs.push('chip');
      },
      registerMentionSource: (source: MentionSource) => {
        registered.source = source;
        return () => offs.push('source');
      },
    },
  } as unknown as DreyPluginApi;
  const shared = {
    web: () => web,
    webAvailable: () => available,
    toggleWeb: () => {
      web = !web;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  } as unknown as AssistantShared;
  const files = { ensureLoaded: () => Promise.resolve(['notes/plan.md', 'work/the plan.md', 'other.md']) } as unknown as VaultFileCache;
  const off = registerComposerSeams(api, shared, files, new ProfilePicks());
  return {
    off,
    offs,
    registered,
    setAvailable: (next: boolean) => {
      available = next;
      listeners.forEach((listener) => listener());
    },
    notifyShared: () => listeners.forEach((listener) => listener()),
  };
}

describe("the Assistant's chip and @ source on the base's seams (req-944)", () => {
  it('the Web chip is offered only while Settings has a web tool on (ADR-0063), worded by its state, and toggles', () => {
    const w = world();
    const chip = w.registered.chip!;
    expect([chip.id, chip.icon, chip.state(here)]).toEqual(['assistant.web', 'globe', null]);
    w.setAvailable(true);
    expect(chip.state(here)).toEqual({ on: false, title: 'assistant.composer.web_off' });
    chip.toggle(here);
    expect(chip.state(here)).toEqual({ on: true, title: 'assistant.composer.web_on' });
    // Review of req-944: the Assistant draws a target's chat too; the Web chip is offered in its own chat only.
    expect(chip.state({ responderId: 'tickets.mission-control', conversation: { id: null } })).toBeNull();
  });

  it("tells the composers only of a change of the chip's own state", () => {
    const w = world();
    let heard = 0;
    w.registered.chip!.onChange?.(() => (heard += 1));
    w.notifyShared();
    w.setAvailable(true);
    w.notifyShared();
    expect(heard).toBe(1);
  });

  it("lists the vault's notes for @ — names that start with the word first, then paths that hold it — and claims no other plugin's conversation", async () => {
    const w = world();
    const source = w.registered.source!;
    expect(source.id).toBe('assistant.files');
    expect((await source.items('oth', here)).map((item) => item.attachment)).toEqual([{ kind: 'file', path: 'other.md' }]);
    expect((await source.items('plan', here)).map((item) => [item.label, item.detail])).toEqual([
      ['plan.md', 'notes'],
      ['the plan.md', 'work'],
    ]);
    expect('responders' in source).toBe(false);
  });

  it('caps the rows', () => {
    expect(fileMentions(Array.from({ length: 70 }, (_, i) => `n${i}.md`), '')).toHaveLength(50);
  });

  it('takes the chip, the source and its listener back', () => {
    const w = world();
    w.off();
    expect(w.offs.sort()).toEqual(['chip', 'source']);
  });
});
