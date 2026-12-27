// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { registerApprovals } from './approval-dialog';
import type { Bridge } from './dom';

const REQUEST = { id: 'q1', kind: 'execute', subject: '', code: 'x = 1', address: 'localhost:9876', blender: '5.3.0' };

function rig() {
  const calls: [string, unknown][] = [];
  const heard = new Map<string, (data: unknown) => void>();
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
    on: (event: string, listener: (data: unknown) => void) => (heard.set(event, listener), () => heard.delete(event)),
  } as unknown as Bridge;
  const stop = registerApprovals(api, ((key: string) => key) as never, bridge);
  return { calls, stop, ask: (id: string, more: object = {}) => heard.get('approval')?.({ ...REQUEST, id, ...more }), withdraw: (id: string) => heard.get('withdrawn')?.({ id }) };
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

  it('goes when its turn was stopped, and answers nothing', () => {
    const { calls, ask, withdraw } = rig();
    ask('q1');
    ask('q2');
    withdraw('q1');
    expect(document.querySelectorAll('.bb-approval')).toHaveLength(1);
    expect(calls).toEqual([]);
  });

  it('is denied by a press beside it, once', () => {
    const { calls, stop, ask } = rig();
    ask('q1');
    document.querySelector('.bb-approval')!.dispatchEvent(new MouseEvent('mousedown'));
    stop();
    expect(calls).toEqual([['approvalAnswer', { id: 'q1', answer: 'deny' }]]);
  });

  it('shows the code of a script, and writes out characters that make it look like other code', async () => {
    const { stop, ask } = rig();
    ask('q1', { kind: 'script', subject: 'build.py', code: 'allowed = "\u202eyes"' });
    await new Promise((resolve) => setTimeout(resolve)); // the code is drawn once it is coloured
    expect(document.querySelector('.bb-code')?.textContent).toBe('allowed = "\\u202eyes"');
    stop();
  });

  it('answers once, with the button pressed', () => {
    const { calls, stop, ask } = rig();
    ask('q1');
    document.querySelector<HTMLButtonElement>('.btn.primary')!.click();
    stop();
    expect(calls).toEqual([['approvalAnswer', { id: 'q1', answer: 'once' }]]);
  });
});
