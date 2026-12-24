// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { registerApprovals } from './approval-dialog';
import type { Bridge } from './dom';

const REQUEST = { id: 'q1', kind: 'execute', subject: '', code: 'x = 1', address: 'localhost:9876', blender: '5.3.0' };

function rig() {
  const calls: [string, unknown][] = [];
  let ask: (request: unknown) => void = () => undefined;
  const api = {
    ui: {
      highlightCode: async () => null,
      showModal: (mount: (box: HTMLElement) => void, options?: { onClose?: () => void }) => {
        const box = document.body.appendChild(document.createElement('div'));
        const close = (): void => {
          if (box.isConnected) {
            box.remove();
            options?.onClose?.();
          }
        };
        box.addEventListener('mousedown', close); // the host's press beside the box
        mount(box);
        return close;
      },
    },
  } as unknown as DreyPluginApi;
  const bridge = {
    call: async (method: string, payload: unknown) => void calls.push([method, payload]),
    on: (_event: string, listener: typeof ask) => ((ask = listener), () => (ask = () => undefined)),
  } as unknown as Bridge;
  const stop = registerApprovals(api, ((key: string) => key) as never, bridge);
  return { calls, stop, ask: (id: string) => ask({ ...REQUEST, id }) };
}

afterEach(() => document.body.replaceChildren());

describe('the approval dialog', () => {
  it('closes as denied when the plugin stops in the window, and none opens after that', () => {
    const { calls, stop, ask } = rig();
    ask('q1');
    ask('q2');
    expect(document.querySelectorAll('.bb-approval')).toHaveLength(2);
    stop();
    expect(document.querySelectorAll('.bb-approval')).toHaveLength(0);
    expect(calls).toEqual([
      ['approvalAnswer', { id: 'q1', answer: 'deny' }],
      ['approvalAnswer', { id: 'q2', answer: 'deny' }],
    ]);
    ask('q3');
    expect(document.querySelectorAll('.bb-approval')).toHaveLength(0);
  });

  it('is denied by a press beside it, once', () => {
    const { calls, stop, ask } = rig();
    ask('q1');
    document.querySelector('.bb-approval')!.dispatchEvent(new MouseEvent('mousedown'));
    stop();
    expect(calls).toEqual([['approvalAnswer', { id: 'q1', answer: 'deny' }]]);
  });

  it('answers once, with the button pressed', () => {
    const { calls, stop, ask } = rig();
    ask('q1');
    document.querySelector<HTMLButtonElement>('.btn.primary')!.click();
    stop();
    expect(calls).toEqual([['approvalAnswer', { id: 'q1', answer: 'once' }]]);
  });
});
