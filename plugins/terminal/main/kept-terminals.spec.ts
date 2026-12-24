import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdoptResult } from '../shared/protocol';
import { KeptTerminals } from './kept-terminals';
import { HISTORY_LIMIT } from './session-history';
import { SessionRegistry } from './session-registry';

const leaf = (sessionId: string) => ({ kind: 'leaf', profileId: 'pwsh', cwd: 'E:/a', sessionId });
const NONE = { tabs: [], active: 0 };

describe('the terminals of the workspaces not in front', () => {
  let registry: SessionRegistry;
  let held: Set<string>;
  let kept: KeptTerminals;
  const ack = vi.fn();
  const resize = vi.fn();

  beforeEach(() => {
    vi.resetAllMocks();
    registry = new SessionRegistry();
    registry.add('s1', 7, 'pwsh');
    registry.add('s2', 7, 'pwsh');
    held = new Set();
    kept = new KeptTerminals({
      registry,
      host: { ack, resize },
      runs: { isHeld: (id) => held.has(id), adopt: (sessionId): AdoptResult => (held.delete(sessionId), { sessionId, title: 'npm test', pid: 5, replay: 'so far' }) },
    });
  });

  it('run on: what the dead page owed is acknowledged, and so is all that comes', () => {
    expect(kept.data('s1', 'before')).toBe(false);
    kept.acked('s1', 2);
    kept.park(7, 'a', { tabs: [leaf('s1')], active: 0 }, ['s1']);
    expect(ack).toHaveBeenLastCalledWith('s1', 4);
    expect(kept.data('s1', ' and after')).toBe(true);
    expect(ack).toHaveBeenLastCalledWith('s1', 10);
  });

  it('come back to their own workspace only, with all they printed', () => {
    kept.data('s1', 'before');
    kept.park(7, 'a', { tabs: [leaf('s1')], active: 0 }, ['s1']);
    kept.data('s1', ' and after');
    expect(kept.of(7, 'b', ['a', 'b'])).toEqual({ ...NONE, sessions: [], elsewhere: true });
    expect(kept.of(8, 'a', ['a', 'b'])).toEqual({ ...NONE, sessions: [], elsewhere: false });
    expect(kept.of(7, 'a', ['a', 'b'])).toEqual({ tabs: [leaf('s1')], active: 0, sessions: ['s1'], elsewhere: false });
    expect(() => kept.adopt({ sessionId: 's1', cols: 80, rows: 24 }, 8)).toThrow('no such terminal');
    expect(kept.adopt({ sessionId: 's1', cols: 80, rows: 24 }, 7)).toMatchObject({ sessionId: 's1', replay: 'before and after' });
    expect(resize).toHaveBeenCalledWith('s1', 80, 24);
    expect(kept.data('s1', 'x')).toBe(false);
    expect(kept.of(7, 'a', ['a', 'b']).sessions).toEqual([]);
  });

  it('pass to the open workspace when theirs was removed: nobody could end them otherwise', () => {
    kept.park(7, 'a', { tabs: [leaf('s1')], active: 0 }, ['s1']);
    expect(kept.of(7, 'b', ['b'])).toMatchObject({ sessions: ['s1'], elsewhere: false });
  });

  it('stay kept when the panel was not looked at before the next switch', () => {
    kept.park(7, 'a', { tabs: [leaf('s1')], active: 0 }, ['s1']);
    kept.park(7, 'a', NONE, ['s2']);
    expect(kept.of(7, 'a', ['a'])).toMatchObject({ tabs: [leaf('s1')], sessions: ['s1', 's2'] });
  });

  it('say on the return that they ended meanwhile', () => {
    kept.data('s1', 'done');
    kept.park(7, 'a', { tabs: [leaf('s1')], active: 0 }, ['s1']);
    expect(kept.exit('s1', 3)).toBe(true);
    registry.remove('s1');
    expect(kept.adopt({ sessionId: 's1', cols: 80, rows: 24 }, 7)).toMatchObject({ replay: 'done', exitCode: 3 });
    expect(resize).not.toHaveBeenCalled();
    expect(kept.exit('s2', 0)).toBe(false);
  });

  it('a command of another plugin is taken over with its output; one that ended is over', () => {
    held.add('s1');
    held.add('s2');
    kept.park(7, 'a', NONE, ['s1', 's2']);
    expect(kept.exit('s2', 0)).toBe(true);
    expect(kept.of(7, 'a', ['a']).sessions).toEqual(['s1']);
    expect(kept.adopt({ sessionId: 's1', cols: 80, rows: 24 }, 7).title).toBe('npm test');
    kept.data('s1', ', and on');
    kept.park(7, 'a', NONE, ['s1']);
    expect(kept.adopt({ sessionId: 's1', cols: 80, rows: 24 }, 7).replay).toBe('so far, and on');
  });

  it('keep the newest part of a flood', () => {
    kept.data('s1', 'old');
    kept.data('s1', 'x'.repeat(HISTORY_LIMIT));
    kept.park(7, 'a', NONE, ['s1']);
    expect(kept.adopt({ sessionId: 's1', cols: 80, rows: 24 }, 7).replay).toHaveLength(HISTORY_LIMIT);
  });
});
