import { existsSync } from 'node:fs';
import * as path from 'node:path';
import type { ServicePart } from '../../../shared/plugin-api/service-part';
import { textOf } from './part-calls';
import type { FailedPart } from './part-start';
import { liesBelow, realPathOf } from './real-path';

const isPart = (value: unknown): value is ServicePart => {
  const part = value as Partial<ServicePart> | null | undefined;
  return typeof part === 'object' && part !== null && typeof part.id === 'string' && typeof part.apiVersion === 'number' && Array.isArray(part.componentNames) && typeof part.start === 'function';
};

/** A part as the command line names it, so one whose file does not load still has its name. */
export interface NamedPart {
  readonly id: string;
  /** The file; empty for an argument that is not `<id>=<file>`. */
  readonly entry: string;
  /** For a copy: the file it was made from, in the plugin (`--part-from`). */
  readonly from?: string;
}

/** A part with the file it was loaded from, which the build stamp follows. */
export interface LoadedPart {
  readonly part: ServicePart;
  readonly entry: string;
}

/** `--part <id>=<file>`. */
export function namedPartOf(text: string): NamedPart {
  const named = /^([a-z][a-z0-9-]*)=(.+)$/.exec(text);
  return named === null ? { id: 'part', entry: '' } : { id: named[1]!, entry: path.resolve(named[2]!) };
}

/** What a part of a plugin has to keep to. */
export interface PartRules {
  /** The folders a part may come from, compared by real path. */
  readonly folders: readonly string[];
  readonly load?: (file: string) => unknown;
}

/** Loads the service entry of a plugin: a CommonJS file that exports `servicePart`. */
function loadPart({ id, entry, from }: NamedPart, rules: PartRules): ServicePart {
  if (entry === '') {
    throw new Error('--part takes <id>=<file>');
  }
  // The copy outlives its plugin: a start with Windows must not run what the owner removed.
  if (from !== undefined && !existsSync(from)) {
    throw new Error(`its plugin is gone: ${from}`);
  }
  const file = realPathOf(entry);
  if (!rules.folders.some((folder) => liesBelow(file, realPathOf(folder)))) {
    throw new Error(`${file} does not lie in a plugin folder of Drey`);
  }
  const part = ((rules.load ?? ((one) => require(one) as unknown))(entry) as { servicePart?: unknown } | null | undefined)?.servicePart;
  if (!isPart(part)) {
    throw new Error(`${entry} exports no service part`);
  }
  if (part.id !== id) {
    throw new Error(`${entry} exports the part "${part.id}"`);
  }
  return part;
}

/** Every named part that loads, and why the others do not: a broken plugin keeps no other part from its work. */
export function loadParts(named: readonly NamedPart[], rules: PartRules): { readonly loaded: readonly LoadedPart[]; readonly failed: readonly (FailedPart & NamedPart)[] } {
  const loaded: LoadedPart[] = [];
  const failed: (FailedPart & NamedPart)[] = [];
  for (const one of named) {
    try {
      loaded.push({ part: loadPart(one, rules), entry: one.entry });
    } catch (error) {
      failed.push({ ...one, reason: textOf(error) });
    }
  }
  return { loaded, failed };
}
