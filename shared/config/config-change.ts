/**
 * One change of the settings, as the window sends it: the changed fields alone, so that main, which applies it in one
 * step, never gets an old value of another field back. The window applies the same change to what it shows.
 */
import { deepEqual } from '../deep-equal';
import { abilityKeyOf, type AbilityNames } from './ability-approval';
import { withoutLateChanges } from './profiles';
import type { AppConfig } from './schema';

/** Some fields of `T`, at every depth. A list is one value; `undefined` takes an entry of a record away. */
export type Fields<T> = { readonly [K in keyof T]?: T[K] extends readonly unknown[] ? T[K] : T[K] extends object ? Fields<T[K]> : T[K] };

export interface ConfigChange {
  readonly fields?: Fields<AppConfig>;
  /** *Always allow* for one source of external tools: `web`, `web_search`, the id of a tool server, or a tool of an ability (`ability-approval.ts`). */
  readonly allowTool?: string;
  /** What the question called a tool of an ability and its plugin. */
  readonly allowNames?: AbilityNames;
}

type Plain = Readonly<Record<string, unknown>>;

const isPlain = (value: unknown): value is Plain => typeof value === 'object' && value !== null && !Array.isArray(value);

/** What `after` has different from `before`. */
export function changedFields(before: AppConfig, after: AppConfig): Fields<AppConfig> {
  return difference({ ...before }, { ...after }) as Fields<AppConfig>;
}

function difference(before: Plain, after: Plain): Plain {
  const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((key) => !deepEqual(before[key], after[key]));
  return Object.fromEntries(
    changed.map((key) => {
      const [old, next] = [before[key], after[key]];
      return [key, isPlain(old) && isPlain(next) ? difference(old, next) : next];
    }),
  );
}

/** `config` with the change, as a copy. The budgets have a channel of their own and are never part of one. */
export function withConfigChange(config: AppConfig, change: ConfigChange): AppConfig {
  const { budgets: _own, ...fields } = change.fields ?? {};
  const next = withFields(config, fields);
  if (change.allowTool !== undefined) {
    allow(next, change.allowTool, change.allowNames);
  }
  return next;
}

/** `config` with every field given, the budgets too. */
export function withFields(config: AppConfig, fields: Fields<AppConfig>): AppConfig {
  const changed = fields.profiles?.all;
  const profiles = changed === undefined ? {} : { profiles: { ...fields.profiles, all: withoutLateChanges(config.profiles, changed) } };
  return structuredClone(merged({ ...config }, { ...fields, ...profiles })) as unknown as AppConfig;
}

function merged(target: Plain, fields: Plain): Plain {
  const next: Record<string, unknown> = { ...target };
  for (const [key, value] of Object.entries(fields)) {
    const old = next[key];
    if (value === undefined) {
      delete next[key];
    } else {
      next[key] = isPlain(old) && isPlain(value) ? merged(old, value) : value;
    }
  }
  return next;
}

function allow({ tools }: AppConfig, source: string, names?: AbilityNames): void {
  const ability = abilityKeyOf(source);
  if (ability !== null) {
    tools.abilities[ability] = { approval: 'allow', tool: names?.tool ?? ability, plugin: names?.plugin ?? '' };
    return;
  }
  const target = source === 'web' ? tools.webFetch : source === 'web_search' ? tools.webSearch : tools.servers.find((server) => server.id === source);
  if (target !== undefined) {
    target.approval = 'allow';
  }
}
