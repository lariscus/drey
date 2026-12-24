import { describe, expect, it } from 'vitest';
import { FLOW_HIGH_WATERMARK, FLOW_LOW_WATERMARK } from '../../shared/protocol';
import { FlowControl } from './flow-control';

function harness(): { flow: FlowControl; calls: string[] } {
  const calls: string[] = [];
  const flow = new FlowControl({ pause: () => calls.push('pause'), resume: () => calls.push('resume') });
  return { flow, calls };
}

describe('FlowControl', () => {
  it('pauses above the high watermark and resumes below the low one', () => {
    const { flow, calls } = harness();
    flow.sent(FLOW_HIGH_WATERMARK);
    expect(calls).toEqual([]);
    flow.sent(1);
    expect(calls).toEqual(['pause']);
    expect(flow.isPaused).toBe(true);
    flow.sent(64 * 1024);
    expect(calls).toEqual(['pause']);

    flow.ack(flow.unacknowledged - FLOW_LOW_WATERMARK);
    expect(calls).toEqual(['pause']);
    flow.ack(1);
    expect(calls).toEqual(['pause', 'resume']);
    expect(flow.isPaused).toBe(false);
  });

  it('never counts below zero', () => {
    const { flow } = harness();
    flow.ack(1000);
    expect(flow.unacknowledged).toBe(0);
  });

  it('refuses watermarks in the wrong order', () => {
    expect(() => new FlowControl({ pause: () => undefined, resume: () => undefined, high: 10, low: 10 })).toThrow();
  });
});
