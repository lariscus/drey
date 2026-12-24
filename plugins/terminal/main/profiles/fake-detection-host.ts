import type { DetectionHost } from './detection-host';

/**
 * A machine for the detection specs (req-601c): a set of files with their
 * text, and canned helper outputs by program path. Not used by the app.
 */
export function fakeDetectionHost(options: {
  env?: Record<string, string>;
  files?: Record<string, string>;
  runs?: Record<string, Buffer | string>;
}): DetectionHost {
  const files = new Map(Object.entries(options.files ?? {}).map(([file, text]) => [file.toLowerCase(), text]));
  const runs = new Map(Object.entries(options.runs ?? {}).map(([file, out]) => [file.toLowerCase(), out]));
  return {
    env: options.env ?? {},
    exists: (file) => files.has(file.toLowerCase()) || [...files.keys()].some((known) => known.startsWith(`${file.toLowerCase()}\\`)),
    listDir: (dir) => {
      const prefix = `${dir.toLowerCase()}\\`;
      const names = new Set<string>();
      for (const known of files.keys()) {
        if (known.startsWith(prefix)) {
          const original = [...Object.keys(options.files ?? {})].find((f) => f.toLowerCase() === known)!;
          names.add(original.slice(prefix.length).split('\\')[0]!);
        }
      }
      return [...names];
    },
    readText: (file) => files.get(file.toLowerCase()) ?? null,
    run: async (file) => {
      const out = runs.get(file.toLowerCase());
      return out === undefined ? null : typeof out === 'string' ? Buffer.from(out, 'utf8') : out;
    },
  };
}
