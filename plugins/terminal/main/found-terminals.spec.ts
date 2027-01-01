import { expect, it } from 'vitest';
import { putBack } from './found-terminals';
import { KeptTerminals } from './kept-terminals';
import { NO_WINDOW } from './leaving-page';
import { SessionRegistry } from './session-registry';

it('puts the terminals of an earlier Drey back into their workspaces, one that ended with its output and exit code', () => {
  const registry = new SessionRegistry();
  const kept = new KeptTerminals({ registry, host: { ack: () => undefined, resize: () => undefined }, runs: { isHeld: () => false, adopt: () => Promise.reject(new Error('none')) as never } });
  const ran = { file: 'pwsh', folder: 'C:/v', requestedAt: 1 };
  const layout = { tabs: [{ kind: 'leaf', sessionId: 'on' }, { kind: 'leaf', sessionId: 'over' }], active: 1 };
  putBack(
    {
      sessions: [
        { ...ran, sessionId: 'on', pid: 70, replay: 'so far' },
        { ...ran, sessionId: 'over', pid: 71, replay: 'done', exitCode: 2 },
        { ...ran, sessionId: 'nowhere', pid: 72, replay: '' },
      ],
      states: [['broken', { workspace: 'garden', layout }]],
    },
    { registry, kept },
  );
  expect(kept.of(NO_WINDOW, 'studio', ['garden', 'studio'])).toEqual({ tabs: [], active: 0, sessions: ['nowhere'], elsewhere: true });
  expect(kept.of(NO_WINDOW, 'garden', ['garden', 'studio'])).toMatchObject({ tabs: layout.tabs, active: 1, sessions: ['on', 'over', 'nowhere'] });
  const pane = { cols: 80, rows: 24 };
  expect(kept.adopt({ sessionId: 'on', ...pane }, NO_WINDOW)).toMatchObject({ pid: 70, cwd: 'C:/v', replay: 'so far' });
  expect(kept.adopt({ sessionId: 'over', ...pane }, NO_WINDOW)).toMatchObject({ replay: 'done', exitCode: 2 });
  expect(registry.has('over')).toBe(false);
});
