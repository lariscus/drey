/**
 * `npm run build:architecture-check`: the command that holds a branch against the architecture, as one file with the
 * TypeScript it reads with (`reader-bundle.mjs`). It lies outside `dist-electron/`, so no build of the app carries it.
 *
 *   packages/architecture-check/src/main.ts -> dist-tools/architecture-check/architecture-check.js
 *
 * An argument names another folder for it.
 */
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundleReader } from './reader-bundle.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const into = path.resolve(process.argv[2] ?? path.join(repoRoot, 'dist-tools', 'architecture-check'));
const file = 'architecture-check.js';

await bundleReader({ entry: 'packages/architecture-check/src/main.ts', into, file });

const all = readdirSync(into, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
const bytes = all.reduce((sum, entry) => sum + statSync(path.join(entry.parentPath, entry.name)).size, 0);
console.log(`${path.relative(repoRoot, path.join(into, file))}: ${Math.round(statSync(path.join(into, file)).size / 1000)} kB, with TypeScript ${(bytes / 1e6).toFixed(1)} MB`);
