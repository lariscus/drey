/**
 * Entry of the spell worker thread: a message loop around an
 * `InProcessSpellEngine`, so the dictionary parse and every check run off
 * the main thread (D-164). Compiled next to `spell-engine.ts` and started
 * by `WorkerSpellEngine`.
 */
import { parentPort } from 'node:worker_threads';
import { InProcessSpellEngine } from './spell-engine';
import type { SpellRequest, SpellResponse } from './spell-worker-protocol';

const port = parentPort;
if (port) {
  const engine = new InProcessSpellEngine();
  port.on('message', (request: SpellRequest) => {
    void run(engine, request).then(
      (result) => port.postMessage({ id: request.id, ok: true, result } satisfies SpellResponse),
      (err: unknown) =>
        port.postMessage({
          id: request.id,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        } satisfies SpellResponse),
    );
  });
}

function run(engine: InProcessSpellEngine, request: SpellRequest): Promise<unknown> {
  switch (request.op) {
    case 'state':
      return engine.state(request.spec, request.keep);
    case 'check':
      return engine.check(request.spec, request.words);
    case 'suggest':
      return engine.suggest(request.spec, request.word);
    case 'drop':
      return engine.drop();
  }
}
