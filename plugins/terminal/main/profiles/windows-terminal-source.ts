import path from 'node:path';
import { parseCommandLine } from './command-line';
import type { DetectionHost } from './detection-host';
import type { FoundProfile } from './resolved-profile';

const win = path.win32;

/**
 * JSON with comments and trailing commas (Windows Terminal's `settings.json`
 * and fragments are JSONC) → a value, null when it does not parse. Comments
 * inside strings stay.
 */
export function parseJsonc(text: string): unknown {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inString) {
      out += ch;
      if (ch === '\\') {
        out += text[++i] ?? '';
      } else if (ch === '"') {
        inString = false;
      }
    } else if (ch === '"') {
      inString = true;
      out += ch;
    } else if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (ch === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2);
      if (i === -1) break;
      i++;
    } else {
      out += ch;
    }
  }
  try {
    return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
  } catch {
    return null;
  }
}

interface WtEntry {
  readonly name: string;
  readonly commandline: string;
  readonly key: string;
}

/**
 * The runnable profiles of a Windows Terminal document: `profiles` as a list
 * or as `{ list }`; an entry needs a `name` and a `commandline`. Hidden
 * entries, `updates` entries (a fragment amending another profile) and —
 * when `customOnly` — the generated ones (those with a `source`) are left out.
 */
export function wtEntries(doc: unknown, customOnly: boolean): WtEntry[] {
  const root = (doc ?? {}) as Record<string, unknown>;
  const profiles = root['profiles'];
  const list = Array.isArray(profiles) ? profiles : ((profiles as Record<string, unknown> | undefined)?.['list'] ?? []);
  if (!Array.isArray(list)) {
    return [];
  }
  const out: WtEntry[] = [];
  for (const raw of list as Array<Record<string, unknown>>) {
    const name = raw['name'];
    const commandline = raw['commandline'];
    if (typeof name !== 'string' || name.trim() === '' || typeof commandline !== 'string' || commandline.trim() === '') {
      continue;
    }
    if (raw['hidden'] === true || raw['updates'] !== undefined || (customOnly && raw['source'] !== undefined)) {
      continue;
    }
    const guid = typeof raw['guid'] === 'string' ? raw['guid'] : '';
    out.push({ name: name.trim(), commandline, key: guid !== '' ? guid : name.trim() });
  }
  return out;
}

function toFound(entries: readonly WtEntry[], host: DetectionHost, idPrefix: string, source: FoundProfile['source']): FoundProfile[] {
  const found: FoundProfile[] = [];
  for (const entry of entries) {
    const command = parseCommandLine(entry.commandline, host.env, (file) => host.exists(file));
    if (command !== null) {
      const kind = /bash\.exe$/i.test(command.file) ? 'gitbash' : 'custom';
      found.push({ id: `${idPrefix}${entry.key}`, name: entry.name, kind, source, file: command.file, args: command.args });
    }
  }
  return found;
}

/**
 * Profiles other installers dropped as JSON fragments:
 * `Fragments\<app>\*.json` under `%PROGRAMDATA%` and `%LOCALAPPDATA%\Microsoft\Windows Terminal`.
 * Git for Windows writes *Git Bash* there; MSYS2, Cygwin and others too.
 */
export function fragmentProfiles(host: DetectionHost): readonly FoundProfile[] {
  const roots = [host.env['ProgramData'] ?? host.env['PROGRAMDATA'], host.env['LOCALAPPDATA']]
    .filter((dir): dir is string => dir !== undefined && dir !== '')
    .map((dir) => win.join(dir, 'Microsoft', 'Windows Terminal', 'Fragments'));
  const found: FoundProfile[] = [];
  for (const root of roots) {
    for (const app of host.listDir(root)) {
      for (const file of host.listDir(win.join(root, app)).filter((name) => name.toLowerCase().endsWith('.json'))) {
        const text = host.readText(win.join(root, app, file));
        if (text !== null) {
          // Git for Windows' fragment is the picker's *Git* row (board Picker).
          found.push(...toFound(wtEntries(parseJsonc(text), false), host, `fragment:${app}:`, app.toLowerCase() === 'git' ? 'git' : 'fragment'));
        }
      }
    }
  }
  return found;
}

/** Where Windows Terminal keeps `settings.json`: the Store install, the Preview, the unpackaged one. */
export function windowsTerminalSettingsFiles(env: Readonly<Record<string, string | undefined>>): string[] {
  const local = env['LOCALAPPDATA'];
  if (local === undefined || local === '') {
    return [];
  }
  return [
    win.join(local, 'Packages', 'Microsoft.WindowsTerminal_8wekyb3d8bbwe', 'LocalState', 'settings.json'),
    win.join(local, 'Packages', 'Microsoft.WindowsTerminalPreview_8wekyb3d8bbwe', 'LocalState', 'settings.json'),
    win.join(local, 'Microsoft', 'Windows Terminal', 'settings.json'),
  ];
}

/**
 * The owner's custom profiles in Windows Terminal's own settings (concept
 * §6.1, owner decision 8): read only, never written back; generated and
 * hidden entries are skipped.
 */
export function windowsTerminalProfiles(host: DetectionHost): readonly FoundProfile[] {
  const found: FoundProfile[] = [];
  for (const file of windowsTerminalSettingsFiles(host.env)) {
    const text = host.readText(file);
    if (text !== null) {
      found.push(...toFound(wtEntries(parseJsonc(text), true), host, 'wt:', 'windowsterminal'));
    }
  }
  return found;
}

/** Git Bash next to the installed git, when no fragment named it (fallback probe). */
export function gitBashProfile(host: DetectionHost): readonly FoundProfile[] {
  const candidates = [host.env['ProgramFiles'], host.env['ProgramW6432'], host.env['LOCALAPPDATA'] && win.join(host.env['LOCALAPPDATA'], 'Programs')]
    .filter((dir): dir is string => typeof dir === 'string' && dir !== '')
    .map((dir) => win.join(dir, 'Git', 'bin', 'bash.exe'));
  const file = candidates.find((candidate) => host.exists(candidate));
  return file === undefined ? [] : [{ id: 'git-bash', name: 'Git Bash', kind: 'gitbash', source: 'git', file, args: ['-i', '-l'] }];
}
