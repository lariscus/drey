import { describe, expect, it } from 'vitest';
import { translate } from '../../../test-support/plugin-catalogs';
import { voiceSetup } from '../../../test-support/voice-setup';
import type { BothSetup } from '../shared/voice-setup';
import { bothLine } from './both-line';

const line = (both: Partial<BothSetup>, installable = true) =>
  bothLine({ t: translate } as Parameters<typeof bothLine>[0], voiceSetup({}, { installable }), { state: 'none', fault: null, unfit: null, have: 0, total: 2_384_000_000, program: 13_000_000, check: { kind: 'fits' }, card: null, takes: 2_384_000_000, ...both });
const DOWNLOAD = '2.4 GB to download: program from github.com, model from huggingface.co. Takes 3 GB of graphics memory while it reads.';
const NONE = 'Needs an NVIDIA or AMD graphics card with 6 GB of memory of its own. This computer has none.';
const SMALL = 'NVIDIA GeForce RTX 3050 has 4 GB of memory of its own, 6 GB are needed.';

describe('the row of the voice for both languages', () => {
  it.each<[string, ReturnType<typeof line>, Partial<ReturnType<typeof line>>]>([
    [DOWNLOAD, line({}), { acts: ['install'], blocked: null }],
    [DOWNLOAD, line({ check: { kind: 'unknown' } }), { blocked: null }],
    [NONE, line({ check: { kind: 'none' } }), { acts: ['install'], blocked: NONE, error: false }],
    [SMALL, line({ check: { kind: 'small', card: 'NVIDIA GeForce RTX 3050', memory: 4 * 2 ** 30 } }), { blocked: SMALL, error: false }],
    ['Downloading · 934 MB of 2.4 GB · 39 %', line({ state: 'loading', have: 934_000_000 }), { acts: ['cancel'], bar: { percent: 39, stands: false } }],
    ['Unpacking · 50 %', line({ state: 'unpacking', have: 1, total: 2 }), { acts: ['cancel'] }],
    ['Testing the graphics card…', line({ state: 'testing', have: 1, total: 1 }), { acts: ['cancel'], bar: null, error: false }],
    ['Drive C has 1.2 GB free, 2.5 GB are needed.', line({ state: 'stopped', fault: { kind: 'space', drive: 'C', free: 1_290_000_000, needed: 2_410_000_000 } }), { acts: ['again'], error: true }],
    ['Drive C has 999 MB free, 2.4 GB are needed.', line({ state: 'stopped', fault: { kind: 'space', drive: 'C', free: 999_900_000, needed: 2_400_000_000 } }), {}],
    ['github.com cannot be reached.', line({ state: 'installed', fault: { kind: 'unreachable', host: 'github.com' } }), { acts: ['remove', 'again'], error: true }],
    ['Stopped · 1.2 GB of 2.4 GB are kept', line({ state: 'stopped', have: 1_200_000_000 }), { acts: ['discard', 'continue'], bar: { percent: 50, stands: true } }],
    ['huggingface.co cannot be reached. 934 MB of 2.4 GB are kept.', line({ state: 'stopped', have: 934_000_000, fault: { kind: 'unreachable', host: 'huggingface.co' } }), { acts: ['discard', 'again'], error: true }],
    ['github.com does not give Drey the listed file. A newer Drey can help.', line({ state: 'stopped', fault: { kind: 'refused', host: 'github.com' } }), { acts: ['again'] }],
    ['The speech program is missing. Try again downloads 13 MB from github.com.', line({ state: 'installed', fault: { kind: 'missing' } }), { acts: ['remove', 'again'], error: true }],
    ['Installed · takes 2.4 GB · runs on NVIDIA GeForce RTX 4070', line({ state: 'installed', card: 'NVIDIA GeForce RTX 4070' }), { acts: ['remove'] }],
    ['AMD Radeon RX 6500 needs 1.4 seconds for one second of speech, 0.6 at most are needed.', line({ state: 'installed', unfit: { kind: 'slow', card: 'AMD Radeon RX 6500', factor: 1.36 } }), { acts: ['remove', 'again'], error: true }],
    ['The files are right, but the program could not be started.', line({ state: 'installed', fault: { kind: 'blocked' } }), { acts: ['remove', 'again'], error: true }],
  ])('says "%s"', (text, seen, rest) => {
    expect(seen).toMatchObject({ text, ...rest });
  });

  it('cannot be installed on another system', () => {
    expect(line({}, false).blocked).toBe('Not available on this system yet');
  });
});
