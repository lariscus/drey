// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { ConversationTarget } from '../../../../shared/plugin-api/renderer';
import { createTargetPinned } from './target-pinned';

function target(id: string, log: string[], pinned = true): ConversationTarget {
  return {
    id,
    label: id,
    thread: async () => ({ id: null, title: id, messages: [] }),
    send: async () => ({ id: null, title: id, messages: [] }),
    act: async () => ({ id: null, title: id, messages: [] }),
    newThread: async () => ({ id: null, title: id, messages: [] }),
    ...(pinned
      ? {
          pinned: (host: HTMLElement) => {
            log.push(`mount ${id}`);
            host.textContent = id;
            return () => log.push(`cleanup ${id}`);
          },
        }
      : {}),
  };
}

describe('the pinned strip host (SDK 1.72, req-364)', () => {
  it('mounts the active target\'s strip once and swaps it when the target changes', () => {
    const log: string[] = [];
    const host = createTargetPinned();
    const pia = target('pia', log);
    host.show(pia);
    host.show(pia);
    expect(log).toEqual(['mount pia']);
    expect(host.node.textContent).toBe('pia');
    host.show(target('other', log));
    expect(log).toEqual(['mount pia', 'cleanup pia', 'mount other']);
  });

  it('a target without a strip, the Model and the chat list leave it empty', () => {
    const log: string[] = [];
    const host = createTargetPinned();
    host.show(target('pia', log));
    host.show(target('plain', log, false));
    expect(log).toEqual(['mount pia', 'cleanup pia']);
    expect(host.node.textContent).toBe('');
    host.show(target('pia', log));
    host.show(null);
    expect(host.node.textContent).toBe('');
    host.destroy();
    expect(log.at(-1)).toBe('cleanup pia');
  });
});
