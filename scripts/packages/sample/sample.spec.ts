// @vitest-environment jsdom
/** The spec side of the sample: vitest loads the packages itself, and the fakes come from the `testing` entries. */
import { FakeCompanionFiles, scriptedEndpoint } from '@drey/companion/testing';
import { SilentServer } from '@drey/kernel/testing';
import { NoteLockUnavailableError } from '@drey/kernel/workspace/note-history/note-lock-unavailable';
import { NoteLocks } from '@drey/kernel/workspace/note-history/note-locks';
import { createSettingsUi } from '@drey/ui/testing';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { draw } from './renderer';

it('takes the fakes from the testing entries', () => {
  expect(new FakeCompanionFiles().writes.size).toBe(0);
  expect(scriptedEndpoint([]).requests).toEqual([]);
  expect(typeof SilentServer.start).toBe('function');
  expect(typeof createSettingsUi).toBe('function');
});

it('draws the window side', async () => {
  expect(await draw(document.body)).toEqual({ card: 'pc is-running', text: '# One\n\ntext', sections: 2, max: expect.any(Number) });
});

it('has one error class, whichever entry it comes through', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'drey-sample-'));
  const waiting = new NoteLocks(dir, { waitMs: 1 });
  await new NoteLocks(dir).forName('note', () => expect(waiting.forName('note', () => Promise.resolve())).rejects.toBeInstanceOf(NoteLockUnavailableError));
  await rm(dir, { recursive: true, force: true });
});
