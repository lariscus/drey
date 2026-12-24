import { readdirSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PLUGIN_API_VERSION } from './versions';

/**
 * The SDK's version follows its surface. Every addition is marked `SDK <major>.<minor>` in the
 * contract's comments; the newest mark of the current major is the version the host announces, so a
 * surface added without raising the minor fails here. A new major starts at 0, before its first mark.
 */
describe('PLUGIN_API_VERSION', () => {
  it('is the newest SDK minor the contract names', () => {
    const dir = __dirname;
    const minors = readdirSync(dir)
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts'))
      .flatMap((file) => [...readFileSync(path.join(dir, file), 'utf8').matchAll(/SDK (\d+)\.(\d+)/g)])
      .filter((match) => Number(match[1]) === PLUGIN_API_VERSION.major)
      .map((match) => Number(match[2]));
    expect(Math.max(0, ...minors)).toBe(PLUGIN_API_VERSION.minor);
  });
});
