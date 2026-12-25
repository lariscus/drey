/** Drey Service's command line (req-164): the parse, pure. */
import { homedir } from 'node:os';
import * as path from 'node:path';
import { namedPartOf, type NamedPart } from './load-parts';

export interface CliOptions {
  readonly command: 'run' | 'version' | 'status' | 'stop' | 'autostart';
  readonly vault: string | null;
  readonly home: string;
  readonly autostart: 'on' | 'off' | 'status' | null;
  readonly idleMs: number | null;
  /** Drey's app folder, said by whoever starts a service that does not lie inside it (a part shipped apart from Drey). */
  readonly drey: string | null;
  /** The service entries of plugins this service runs beside its own parts (`--part <id>=<file>`, once for each). */
  readonly parts: readonly NamedPart[];
  /** Drey's own program, for the icon and the window, when the service runs from a copy of it. */
  readonly app: string | null;
  /** The plugins folder of a Drey that keeps its data in another place than the usual one. */
  readonly plugins: string | null;
}

interface Draft {
  command: CliOptions['command'];
  vault: string | null;
  home: string;
  autostart: CliOptions['autostart'];
  idleMs: number | null;
  drey: string | null;
  parts: string[];
  partSources: string[];
  app: string | null;
  plugins: string | null;
}

type Apply = (draft: Draft, value: () => string | null) => void;

const FLAGS: Readonly<Record<string, Apply>> = {
  '--version': (d) => (d.command = 'version'),
  '-v': (d) => (d.command = 'version'),
  '--status': (d) => (d.command = 'status'),
  '--stop': (d) => (d.command = 'stop'),
};

const VALUED: Readonly<Record<string, Apply>> = {
  '--autostart': (d, value) => {
    d.command = 'autostart';
    const v = value();
    d.autostart = v === 'on' || v === 'off' ? v : 'status';
  },
  '--vault': (d, value) => (d.vault = value()),
  '--home': (d, value) => (d.home = value() ?? d.home),
  '--drey': (d, value) => (d.drey = value()),
  '--plugins': (d, value) => (d.plugins = value()),
  '--part': (d, value) => {
    const entry = value();
    if (entry !== null) {
      d.parts.push(entry);
    }
  },
  '--part-from': (d, value) => {
    const entry = value();
    if (entry !== null) {
      d.partSources.push(entry);
    }
  },
  '--app': (d, value) => (d.app = value()),
  '--idle-ms': (d, value) => {
    const n = Number(value());
    d.idleMs = Number.isFinite(n) && n > 0 ? n : null;
  },
};

function withSource(part: NamedPart, sources: readonly NamedPart[]): NamedPart {
  const from = sources.find(({ id }) => id === part.id)?.entry;
  return from === undefined || from === '' ? part : { ...part, from };
}

export function parseServiceArgs(argv: readonly string[], home = path.join(homedir(), '.drey-engine')): CliOptions {
  const draft: Draft = { command: 'run', vault: null, home, autostart: null, idleMs: null, drey: null, parts: [], partSources: [], app: null, plugins: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const name = arg.includes('=') ? arg.slice(0, arg.indexOf('=')) : arg;
    const value = (): string | null => (arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : (argv[++i] ?? null));
    (FLAGS[arg] ?? VALUED[name])?.(draft, value);
  }
  return {
    command: draft.command,
    vault: draft.vault === null ? null : path.resolve(draft.vault),
    home: path.resolve(draft.home),
    autostart: draft.autostart,
    idleMs: draft.idleMs,
    drey: draft.drey === null ? null : path.resolve(draft.drey),
    parts: draft.parts.map(namedPartOf).map((part) => withSource(part, draft.partSources.map(namedPartOf))),
    app: draft.app === null ? null : path.resolve(draft.app),
    plugins: draft.plugins === null ? null : path.resolve(draft.plugins),
  };
}
