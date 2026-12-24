/**
 * States guard (req-731): every interactive selector of the
 * desk's stylesheets (`src/` and `plugins/`) has a hover, a pressed (`:active`) and -- where it drops the app's ring
 * or is a field -- a focus look. What a control is and what counts as missing: `state-scan.ts`. The counts per file
 * stand in `state-baseline.json` as `[missingHover, missingPressed, missingFocus]`; the baseline only shrinks: a file
 * may not exceed its numbers, and a file that has fewer must say so (`STATE_BASELINE_WRITE=1 npm run test:plugin --
 * state-inventory` rewrites the file, and refuses to when a count grew; `init` writes the first one). A rule that has
 * to differ says why in a `/* guard: ... *\/` comment on its first line.
 * `src/app/panes/pager/` is req-748's and is read like any other folder.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { filesIn } from './files';
import { rows } from './lists';
import { controlsOf, countStates } from './state-scan';

const BASELINE_FILE = 'test-support/look/state-baseline.json';

type Triple = readonly [number, number, number];
type Baseline = Record<string, Triple>;

/** The area a file belongs to, for the counts a milestone reports. */
export function areaOf(file: string): string {
  if (file.startsWith('plugins/')) {
    return file.split('/').slice(0, 2).join('/');
  }
  return file === 'src/styles.css' ? 'src/styles.css' : file.split('/').slice(0, 3).join('/');
}

const baseline = JSON.parse(readFileSync(BASELINE_FILE, 'utf8')) as Baseline;
const counts = new Map<string, Triple>();
let controlTotal = 0;
for (const file of filesIn(rows('controls'), /\.css$/)) {
  const { controls, hover, pressed, focus } = countStates(readFileSync(file, 'utf8'));
  controlTotal += controls;
  if (hover + pressed + focus > 0) {
    counts.set(file, [hover, pressed, focus]);
  }
}

describe('every control has its states (req-731)', () => {
  it('no file misses more states than its baseline', () => {
    const bad: string[] = [];
    for (const [file, now] of counts) {
      const allowed = baseline[file] ?? [0, 0, 0];
      if (now.some((value, index) => value > (allowed[index] ?? 0))) {
        const names = controlsOf(readFileSync(file, 'utf8'))
          .filter((control) => control.missingHover || control.missingPressed || control.missingFocus)
          .map((control) => `${control.line}: ${control.key}`)
          .slice(0, 12);
        bad.push(`${file}: [hover, pressed, focus] missing ${JSON.stringify(now)}, baseline ${JSON.stringify(allowed)}; e.g. ${names.join(' | ')}`);
      }
    }
    expect(bad).toEqual([]);
  }, 30_000);

  it("the baseline only shrinks: every entry is still the file's count", () => {
    const stale: string[] = [];
    for (const [file, was] of Object.entries(baseline)) {
      const now = counts.get(file) ?? [0, 0, 0];
      if (now.some((value, index) => value !== was[index])) {
        stale.push(`${file}: baseline ${JSON.stringify(was)}, now ${JSON.stringify(now)}`);
      }
    }
    const write = process.env['STATE_BASELINE_WRITE'];
    if (write === '1' || (write === 'init' && Object.keys(baseline).length === 0)) {
      const grew = [...counts].filter(([file, now]) => now.some((value, index) => value > (baseline[file]?.[index] ?? 0)));
      expect(write === 'init' ? [] : grew.map(([file]) => file)).toEqual([]);
      const next: Baseline = {};
      for (const [file, value] of [...counts].sort(([a], [b]) => (a < b ? -1 : 1))) {
        next[file] = value;
      }
      writeFileSync(BASELINE_FILE, `${JSON.stringify(next, null, 2)}\n`);
      if (process.env['STATE_REPORT']) {
        const areas = new Map<string, [number, number, number]>();
        for (const [file, value] of counts) {
          const area = areaOf(file);
          const sum = areas.get(area) ?? [0, 0, 0];
          areas.set(area, [sum[0] + value[0], sum[1] + value[1], sum[2] + value[2]]);
        }
        writeFileSync(process.env['STATE_REPORT'], `${JSON.stringify({ controlTotal, areas: [...areas] }, null, 1)}\n`);
      }
      return;
    }
    expect(stale).toEqual([]);
  });
});

describe('what the guard reads (state-scan)', () => {
  it('fails on a seeded control without a pressed look, and passes once it has one', () => {
    const bare = '.row { cursor: pointer; }\n.row:hover { background: var(--hover-bg); }';
    expect(countStates(bare)).toEqual({ controls: 1, hover: 0, pressed: 1, focus: 0 });
    const full = `${bare}\n.row:active { background: var(--press-bg); }`;
    expect(countStates(full)).toEqual({ controls: 1, hover: 0, pressed: 0, focus: 0 });
  });

  it('asks a pointer-cursor control for its hover, and meets a state and its not-disabled guard at one key', () => {
    expect(countStates('.a { cursor: pointer; }')).toEqual({ controls: 1, hover: 1, pressed: 1, focus: 0 });
    expect(countStates('.a:hover:not(:disabled) { color: red; }\n.a:active:not(:disabled) { color: blue; }')).toEqual({ controls: 1, hover: 0, pressed: 0, focus: 0 });
  });

  it('asks for a focus look where the ring is dropped, and of a field always; never a pressed look of a field', () => {
    expect(countStates('.a { cursor: pointer; outline: none; }\n.a:hover { color: red; }\n.a:active { color: red; }').focus).toBe(1);
    expect(countStates('.a { cursor: pointer; outline: none; }\n.a:hover { color: red; }\n.a:active { color: red; }\n.a:focus-visible { outline: 2px solid red; }').focus).toBe(0);
    expect(countStates('input.q { outline: none; }\ninput.q:hover { border-color: red; }')).toEqual({ controls: 1, hover: 0, pressed: 0, focus: 1 });
  });

  it('reads through media blocks, a selector list, and skips pseudo-elements and guarded lines', () => {
    expect(countStates('@media (max-width: 600px) { .a:hover, .b:hover { color: red; } }').controls).toBe(2);
    expect(countStates('.a::after { cursor: pointer; }').controls).toBe(0);
    expect(countStates('.a:hover { color: red; } /* guard: a drag handle, no press */').controls).toBe(0);
  });

  it('works on Windows line ends', () => {
    expect(countStates('.a {\r\n  cursor: pointer;\r\n}\r\n.a:hover {\r\n  color: red;\r\n}\r\n')).toEqual({ controls: 1, hover: 0, pressed: 1, focus: 0 });
  });
});
