import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { MACHINE_WIDE_MARKERS, SERIAL_SPECS, serialFilePatterns } from './e2e-projects';
import { PORT_STRIDE, workerPort } from './worker-port';

const e2eDir = path.resolve(__dirname, '..');

/** Every Playwright spec of a normal run: under `e2e/`, not `fixtures/` (helpers) nor `shots/` (pictures). */
function specFiles(dir = e2eDir): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (dir === e2eDir && (entry.name === 'fixtures' || entry.name === 'shots')) continue;
      out.push(...specFiles(full));
    } else if (entry.name.endsWith('.spec.ts')) {
      out.push(path.relative(e2eDir, full).replaceAll('\\', '/'));
    }
  }
  return out.sort();
}

/** The text without comments, so a sentence about the clipboard does not count as using it. */
function codeOf(file: string): string {
  return fs
    .readFileSync(path.join(e2eDir, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

describe('the e2e projects (milestone 910)', () => {
  const files = specFiles();
  const serial = new Set(SERIAL_SPECS.map((spec) => spec.file));

  it('finds the specs', () => {
    expect(files.length).toBeGreaterThan(70);
  });

  it('runs every spec that uses something machine-wide in the serial project', () => {
    const unlisted: string[] = [];
    for (const file of files) {
      const code = codeOf(file);
      const hit = MACHINE_WIDE_MARKERS.find((marker) => marker.pattern.test(code));
      if (hit !== undefined && !serial.has(file)) unlisted.push(`${file} uses ${hit.what}: add it to SERIAL_SPECS in e2e/fixtures/e2e-projects.ts`);
    }
    expect(unlisted).toEqual([]);
  });

  it('lists only files that exist, each once and with a reason', () => {
    expect(SERIAL_SPECS.filter((spec) => !files.includes(spec.file)).map((spec) => spec.file)).toEqual([]);
    expect(serial.size).toBe(SERIAL_SPECS.length);
    expect(SERIAL_SPECS.filter((spec) => spec.why.trim().length < 10).map((spec) => spec.file)).toEqual([]);
  });

  it('matches each listed file by its absolute path and nothing else', () => {
    const patterns = serialFilePatterns();
    for (const file of files) {
      const absolute = path.join(e2eDir, file);
      expect(patterns.some((pattern) => pattern.test(absolute)), file).toBe(serial.has(file));
      expect(patterns.some((pattern) => pattern.test(absolute.replaceAll('\\', '/'))), file).toBe(serial.has(file));
    }
  });

  it('starts no mock server on a fixed port: a port is workerPort(base) or 0', () => {
    const fixed: string[] = [];
    for (const file of files) {
      const code = codeOf(file);
      for (const match of code.matchAll(/\.listen\(\s*([0-9][0-9_]*)\s*[,)]/g)) {
        if (match[1] !== '0') fixed.push(`${file}: listen(${match[1]})`);
      }
      for (const match of code.matchAll(/const\s+((?:\w+_)?PORT)\s*=\s*([^;]+);/g)) {
        // A random port in a band of its own (the Mission Control specs) cannot meet another file's band either.
        if (!/workerPort\(|Math\.random/.test(match[2]) && /\d/.test(match[2])) {
          fixed.push(`${file}: ${match[1]} = ${match[2].trim()}`);
        }
      }
    }
    expect(fixed).toEqual([]);
  });
});

describe('workerPort', () => {
  it('keeps the base in the first slot and moves it by the stride in the others', () => {
    const before = process.env['TEST_PARALLEL_INDEX'];
    try {
      delete process.env['TEST_PARALLEL_INDEX'];
      expect(workerPort(41893)).toBe(41893);
      process.env['TEST_PARALLEL_INDEX'] = '0';
      expect(workerPort(41893)).toBe(41893);
      process.env['TEST_PARALLEL_INDEX'] = '3';
      expect(workerPort(41893)).toBe(41893 + 3 * PORT_STRIDE);
      process.env['TEST_PARALLEL_INDEX'] = 'x';
      expect(workerPort(27320)).toBe(27320);
    } finally {
      if (before === undefined) delete process.env['TEST_PARALLEL_INDEX'];
      else process.env['TEST_PARALLEL_INDEX'] = before;
    }
  });

  it('stays below the dynamic port range for 16 workers', () => {
    expect(41978 + 15 * PORT_STRIDE).toBeLessThan(49152);
  });
});
