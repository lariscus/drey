import { describe, expect, it, vi } from 'vitest';
import type { ConversationPrivacy } from '../../shared/conversation';
import { TargetPrivacy } from './target-privacy';

describe('the privacy of a target’s chats (SDK 1.199, D-293)', () => {
  it('is what the target’s owner answers, and unknown without one, on a failure or on anything else', async () => {
    const log = vi.fn();
    const privacy = new TargetPrivacy(log);
    expect(await privacy.of('t.pia', 'a.md')).toBe('unknown');
    const off = privacy.register('t.pia', async (chat) => (chat === 'a.md' ? 'private' : chat === 'b.md' ? 'open' : ('yes' as ConversationPrivacy)));
    expect(await Promise.all(['a.md', 'b.md', 'c.md'].map((chat) => privacy.of('t.pia', chat)))).toEqual(['private', 'open', 'unknown']);
    privacy.register('t.pia', async () => 'open')();
    expect(await privacy.of('t.pia', 'a.md')).toBe('private');
    expect(log).toHaveBeenCalledTimes(1);
    off();
    expect(await privacy.of('t.pia', 'a.md')).toBe('unknown');
    privacy.register('t.pia', () => Promise.reject(new Error('engine away')));
    expect(await privacy.of('t.pia', 'a.md')).toBe('unknown');
  });
});
