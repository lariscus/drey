import { describe, expect, it } from 'vitest';
import { translate } from '../../../test-support/plugin-catalogs';
import { voiceSetup } from '../../../test-support/voice-setup';
import type { BothSetup } from '../shared/voice-setup';
import { bothLine } from './both-line';

const line = (both: Partial<BothSetup>, installable = true) =>
  bothLine({ t: translate } as Parameters<typeof bothLine>[0], voiceSetup({}, { installable }), { state: 'none', fault: null, check: { kind: 'fits' }, card: null, takes: 2_384_000_000, ...both });
const DOWNLOAD = '2.4 GB to download: program from github.com, model from huggingface.co. Takes 3 GB of graphics memory while it reads.';
const NONE = 'Needs an NVIDIA or AMD graphics card with 6 GB of memory of its own. This computer has none.';
const SMALL = 'NVIDIA GeForce RTX 3050 has 4 GB of memory of its own, 6 GB are needed.';

describe('the row of the voice for both languages', () => {
  it.each<[string, ReturnType<typeof line>, Partial<ReturnType<typeof line>>]>([
    [DOWNLOAD, line({}), { acts: ['install'], blocked: null }],
    [DOWNLOAD, line({ check: { kind: 'unknown' } }), { blocked: null }],
    [NONE, line({ check: { kind: 'none' } }), { acts: ['install'], blocked: NONE, error: false }],
    [SMALL, line({ check: { kind: 'small', card: 'NVIDIA GeForce RTX 3050', memory: 4 * 2 ** 30 } }), { blocked: SMALL, error: false }],
    ['Installed · takes 2.4 GB', line({ state: 'installed' }), { acts: ['remove'] }],
    ['Installed · takes 2.4 GB · runs on NVIDIA GeForce RTX 4070', line({ state: 'installed', card: 'NVIDIA GeForce RTX 4070' }), { acts: ['remove'] }],
    ['AMD Radeon RX 6500 needs 1.4 seconds for one second of speech. That is too slow, so it does not read.', line({ state: 'installed', fault: { kind: 'slow', card: 'AMD Radeon RX 6500', factor: 1.36 } }), { acts: ['remove', 'again'], error: true }],
    ['The files are right, but the program could not be started.', line({ state: 'installed', fault: { kind: 'blocked' } }), { acts: ['remove', 'again'], error: true }],
  ])('says "%s"', (text, seen, rest) => {
    expect(seen).toMatchObject({ text, ...rest });
  });

  it('cannot be installed on another system', () => {
    expect(line({}, false).blocked).toBe('Not available on this system yet');
  });
});
