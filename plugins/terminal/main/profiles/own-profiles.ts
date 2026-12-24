import { resolveExecutable, splitCommandLine } from './command-line';
import type { DetectionHost } from './detection-host';
import type { FoundProfile } from './resolved-profile';

/**
 * An own profile as Settings → Terminal stores it in the plugin's device
 * config (`ownProfiles`, req-601c): never from a vault or the
 * workspace definition (ADR-0122).
 */
export interface OwnProfileConfig {
  readonly id: string;
  readonly name: string;
  /** A full path or a name on PATH. */
  readonly program: string;
  /** One command line of arguments, quotes as in Windows Terminal. */
  readonly args: string;
  readonly startIn: 'vault' | 'home' | 'folder';
  /** The fixed folder for `startIn: 'folder'`. */
  readonly folder: string;
  /** `NAME=value` per line, on top of the scrubbed environment. */
  readonly env: string;
}

const MAX_OWN = 50;

/** Untrusted config → the well-formed entries; anything malformed is dropped. */
export function readOwnProfiles(raw: unknown): OwnProfileConfig[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const text = (value: unknown, max = 4096): string => (typeof value === 'string' ? value.slice(0, max) : '');
  const out: OwnProfileConfig[] = [];
  for (const entry of raw.slice(0, MAX_OWN) as Array<Record<string, unknown>>) {
    if (entry === null || typeof entry !== 'object') {
      continue;
    }
    const id = text(entry['id'], 64);
    if (!/^[A-Za-z0-9_-]+$/.test(id)) {
      continue;
    }
    const startIn = entry['startIn'] === 'home' || entry['startIn'] === 'folder' ? entry['startIn'] : 'vault';
    out.push({
      id,
      name: text(entry['name'], 200),
      program: text(entry['program']),
      args: text(entry['args']),
      startIn,
      folder: text(entry['folder']),
      env: text(entry['env'], 16_384),
    });
  }
  return out;
}

/** `NAME=value` lines → a record; lines without a name or `=` are skipped. */
export function parseEnvLines(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const at = line.indexOf('=');
    const name = at > 0 ? line.slice(0, at).trim() : '';
    if (/^[A-Za-z_][A-Za-z0-9_()]*$/.test(name)) {
      out[name] = line.slice(at + 1);
    }
  }
  return out;
}

/**
 * The own profiles that can run: their program found, their name set.
 * `home` and a fixed folder become the profile's own start folder.
 */
export function ownProfiles(configs: readonly OwnProfileConfig[], host: DetectionHost, homedir: string): readonly FoundProfile[] {
  const found: FoundProfile[] = [];
  for (const own of configs) {
    const file = own.program.trim() === '' ? null : resolveExecutable(own.program.trim(), host.env, (f) => host.exists(f));
    if (file === null || own.name.trim() === '') {
      continue;
    }
    const cwd = own.startIn === 'home' ? homedir : own.startIn === 'folder' && own.folder.trim() !== '' ? own.folder.trim() : undefined;
    found.push({
      id: `own:${own.id}`,
      name: own.name.trim(),
      kind: 'custom',
      source: 'own',
      file,
      args: splitCommandLine(own.args),
      env: parseEnvLines(own.env),
      ...(cwd !== undefined ? { cwd } : {}),
    });
  }
  return found;
}
