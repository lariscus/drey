import { describe, expect, it } from 'vitest';
import { capture } from './slot-build.mjs';

/** req-1012: `npm ls` floods stderr; reading only its stdout once stalled a slot build for good. */
describe('the slot build reading a command', () => {
  it('drains a flooded stderr and still gets the whole stdout', { timeout: 20_000 }, async () => {
    const script = "process.stderr.write('x'.repeat(1 << 20)); process.stdout.write('done');";
    expect(await capture(process.execPath, ['-e', script], { cwd: process.cwd(), env: process.env })).toBe('done');
  });
});
