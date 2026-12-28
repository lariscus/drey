/**
 * The runner config of the six Angular suites (`angular.json`, every `test`
 * target's `runnerConfig`); the Angular unit-test builder merges it into the
 * vitest config it builds itself.
 *
 * It holds three things: boxes for text, which jsdom lacks, the first date of every worker, both written in setup files (D-229; the builder adds
 * these to the setup files of angular.json), and the worker cap. Without it vitest starts one worker per
 * core (32 here) for every `ng test`, each a jsdom with the app's bundle. Two
 * gates on one machine were then twice as many busy workers as cores, and a
 * spec's first real editor mount in a cold worker (0.44 s alone) crossed its
 * 5 s (`slash-activation`, `markdown-surface-spellcheck`,
 * `markdown-surface-language`: docs/testing-flakes.md, D-228). Capped, the
 * `drey` suite is also faster alone: 40 s of tests on 8 workers, 48 s on 32.
 * `vitest.plugins.config.mts` caps the other suite the same way (D-8).
 */
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { UNIT_TIME_MS } from './test-support/unit-time.mts';

const maxWorkers = Math.max(2, Math.min(8, Math.floor(availableParallelism() / 4)));

export default defineConfig({
  test: {
    maxWorkers,
    testTimeout: UNIT_TIME_MS,
    setupFiles: ['./test-support/first-date.ts', './test-support/text-boxes.ts'].map((file) => fileURLToPath(new URL(file, import.meta.url))),
  },
});
