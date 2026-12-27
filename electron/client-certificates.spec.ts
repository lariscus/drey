import type { Certificate, WebContents } from 'electron';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientCertificateDoor } from './client-certificates';

/** The event of Electron is raised by hand, with invented certificates. */
const { app } = vi.hoisted(() => ({ app: { listener: null as ((...args: unknown[]) => void) | null, on: (_event: string, one: (...args: unknown[]) => void) => (app.listener = one) } }));
vi.mock('electron', () => ({ app }));

const ROBIN = { subjectName: 'Robin Keller', fingerprint: 'sha256/a' } as Certificate;
const page = {} as WebContents;
let door: ClientCertificateDoor;

function asks(from: WebContents | null = page): readonly string[] {
  const sent: string[] = [];
  const event = { preventDefault: vi.fn() };
  app.listener!(event, from, 'tax.example:443', [ROBIN], (one?: Certificate) => sent.push(one?.subjectName ?? 'none'));
  expect(event.preventDefault).toHaveBeenCalledTimes(1); // else Electron sends the first there is
  return sent;
}

beforeEach(() => {
  door = new ClientCertificateDoor();
  door.listen();
});

describe('a question for a certificate', () => {
  it('gets none while the browser plugin is off, and none again once it went off', () => {
    expect([asks(), asks(null)]).toEqual([['none'], ['none']]);
    const off = door.register('browser', ({ send }) => (send(ROBIN), true));
    expect(asks()).toEqual(['Robin Keller']);
    off();
    expect(asks()).toEqual(['none']);
  });

  it('gets none where the plugin leaves it, fails, or no page asks', () => {
    door.register('browser', () => false);
    expect(asks()).toEqual(['none']);
    door.register('browser', () => {
      throw new Error('broken');
    });
    expect(asks()).toEqual(['none']);
    const take = vi.fn(() => true);
    door.register('browser', take);
    expect(asks(null)).toEqual(['none']);
    expect(take).not.toHaveBeenCalled();
  });

  it('is waited for while the plugin asks the owner, and taken by no other plugin', () => {
    door.register('browser', () => true);
    expect(asks()).toEqual([]);
    expect(() => door.register('stranger', () => true)).toThrow('only the plugin "browser"');
  });
});
