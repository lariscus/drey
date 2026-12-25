/**
 * Puts the reader of code beside the main process as a program of its own (`reader-bundle.mjs`):
 *
 *   packages/code-facts/src/main.ts -> dist-electron/code-facts/code-facts.js
 *
 * `codeFactsIn(<that folder>)` knows the places in it. Nothing here is loaded before `CodeFactsProgram` starts it.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundleReader } from './reader-bundle.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

await bundleReader({ entry: 'packages/code-facts/src/main.ts', into: path.join(repoRoot, 'dist-electron', 'code-facts'), file: 'code-facts.js' });
