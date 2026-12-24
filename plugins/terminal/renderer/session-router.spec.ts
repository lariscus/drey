import { describe, expect, it } from 'vitest';
import type { DataEvent, ExitEvent } from '../shared/protocol';
import { SessionRouter, type SessionSink } from './session-router';

function collector(): { data: DataEvent[]; exit: ExitEvent[]; sink: SessionSink } {
  const data: DataEvent[] = [];
  const exit: ExitEvent[] = [];
  return { data, exit, sink: { data: (event) => data.push(event), exit: (event) => exit.push(event) } };
}

describe('terminal session router (req-601b)', () => {
  it('routes frames to the session that owns them', () => {
    const router = new SessionRouter();
    const a = collector();
    router.register('a', a.sink);
    router.data({ sessionId: 'a', chunk: 'x', seq: 1 });
    router.exit({ sessionId: 'a', exitCode: 0 });
    expect(a.data.map((event) => event.chunk)).toEqual(['x']);
    expect(a.exit).toHaveLength(1);
  });

  it('holds frames that arrive before the spawn reply, in order', () => {
    const router = new SessionRouter();
    router.data({ sessionId: 'a', chunk: '1', seq: 1 });
    router.data({ sessionId: 'a', chunk: '2', seq: 2 });
    const a = collector();
    router.register('a', a.sink);
    expect(a.data.map((event) => event.chunk)).toEqual(['1', '2']);
  });

  it('drops frames of a session the pane let go', () => {
    const router = new SessionRouter();
    const a = collector();
    const off = router.register('a', a.sink);
    off();
    router.data({ sessionId: 'a', chunk: 'late', seq: 9 });
    const again = collector();
    router.register('a', again.sink);
    expect(a.data).toHaveLength(0);
    expect(again.data).toHaveLength(0);
  });
});
