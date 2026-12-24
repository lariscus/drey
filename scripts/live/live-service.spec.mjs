import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LiveService } from './live-service.mjs';

let home;
beforeEach(() => {
  home = mkdtempSync(path.join(os.tmpdir(), 'live-service-'));
  writeFileSync(path.join(home, 'service.lock'), JSON.stringify({ port: 1, token: 't', components: { runner: { state: 'running', port: 2, token: 'r' } } }));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

const answering = (runs) => async () => ({ ok: true, json: async () => ({ runs }) });

describe('the live runs a switch waits for', () => {
  it('counts an agent that outlived its runner: it works on, only nobody watches it', async () => {
    const runs = ['starting', 'running', 'stopping', 'detached', 'done', 'failed', 'stopped'].map((state) => ({ ticketId: 'T-0001', id: state, state }));
    expect(await new LiveService(home, answering(runs)).liveRuns()).toEqual(['starting', 'running', 'stopping', 'detached'].map((state) => `T-0001 · ${state}`));
  });
});
