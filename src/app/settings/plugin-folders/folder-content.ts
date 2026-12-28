import type { PackageContent, PackageServer, PackageSkill } from '../../../../shared/agent-plugins';
import { deepEqual } from '../../../../shared/deep-equal';
import { comparableText, offered, parseSkill } from '../../../../shared/skills';
import { visibleLine, visibleText } from '../../../../shared/visible-text';

/** A skill as the owner reads it before he agrees: name and line as the model is offered them, the whole text, hidden signs written out. */
export interface ShownSkill {
  readonly path: string;
  readonly name: string;
  readonly line: string;
  readonly body: string;
}

export function shownSkill({ path, text }: PackageSkill): ShownSkill {
  const skill = parseSkill(path, text);
  const { name, line } = offered(skill);
  return { path, name: visibleLine(name), line: visibleLine(line), body: visibleText(skill.body) };
}

/** An argument with a space stands in quotes, so that two never read as one. */
const quoted = (part: string): string => (part === '' || /[\s"]/.test(part) ? JSON.stringify(part) : part);

/** The command or the address of a server, as its entry has it. */
export const startOf = (server: PackageServer): string => visibleLine(server.kind === 'http' ? addressOf(server.url) : [server.command, ...server.args].map(quoted).join(' '));

/** The address as it was typed, and the one that is reached where they differ: a foreign letter can look like another one. */
function addressOf(url: string): string {
  const { href } = new URL(url);
  return href === url || href === `${url}/` ? url : `${url} (${href})`;
}

const inOrder = (map: Readonly<Record<string, string>>): readonly (readonly [string, string])[] => Object.entries(map).sort(([a], [b]) => (a < b ? -1 : 1));

/** Everything the entry of a server says. */
export function entryOf(server: PackageServer): string {
  const more =
    server.kind === 'http'
      ? inOrder(server.headers).map(([name, value]) => `${name}: ${value}`)
      : [...(server.cwd === '${PLUGIN_ROOT}' ? [] : [`cd ${quoted(server.cwd)}`]), ...inOrder(server.env).map(([name, value]) => `${name}=${value}`)];
  return [startOf(server), ...more.map(visibleLine)].join('\n');
}

type Way = 'new' | 'changed' | 'removed';

export interface SkillChange {
  readonly name: string;
  readonly way: Way;
  readonly line: string;
  readonly before: string;
  readonly after: string;
}

export interface ServerChange {
  readonly name: string;
  readonly way: Way | 'address' | 'command';
  /** The entry in the folder now; of a removed one the agreed. */
  readonly server: PackageServer;
  readonly before: string;
  readonly after: string;
}

export interface FolderChanges {
  readonly title: { readonly before: string; readonly after: string } | null;
  readonly skills: readonly SkillChange[];
  readonly servers: readonly ServerChange[];
}

/** What he would agree to by agreeing again. */
export function changesOf(agreed: PackageContent, now: PackageContent): FolderChanges {
  return {
    title: agreed.title === now.title ? null : { before: visibleLine(agreed.title), after: visibleLine(now.title) },
    skills: pairs(agreed.skills, now.skills, ({ path }) => path).flatMap(([before, after]) => skillChange(before, after)),
    servers: pairs(agreed.servers, now.servers, ({ name }) => name).flatMap(([before, after]) => serverChange(before, after)),
  };
}

function pairs<T>(before: readonly T[], after: readonly T[], keyOf: (one: T) => string): readonly (readonly [T | undefined, T | undefined])[] {
  const keys = [...new Set([...before, ...after].map(keyOf))].sort();
  return keys.map((key) => [before.find((one) => keyOf(one) === key), after.find((one) => keyOf(one) === key)]);
}

function skillChange(before: PackageSkill | undefined, after: PackageSkill | undefined): readonly SkillChange[] {
  const [old, next] = [before, after].map((one) => (one === undefined ? null : shownSkill(one)));
  if (before === undefined || after === undefined || !old || !next) {
    const one = next ?? old;
    return one ? [{ name: one.name, way: next ? 'new' : 'removed', line: next?.line ?? '', before: old?.body ?? '', after: next?.body ?? '' }] : [];
  }
  const [was, is] = [comparableText(before.text), comparableText(after.text)];
  if (was === is) {
    return [];
  }
  // A change above the text, in the description for one, is seen only in the whole file.
  const whole = headOf(before.path, was) !== headOf(after.path, is);
  return [{ name: next.name, way: 'changed', line: '', before: whole ? visibleText(was) : old.body, after: whole ? visibleText(is) : next.body }];
}

const headOf = (path: string, text: string): string => text.slice(0, text.lastIndexOf(parseSkill(path, text).body));

function serverChange(before: PackageServer | undefined, after: PackageServer | undefined): readonly ServerChange[] {
  const server = after ?? before;
  if (server === undefined || deepEqual(before, after)) {
    return [];
  }
  const way = before === undefined ? 'new' : after === undefined ? 'removed' : startOf(before) === startOf(after) ? 'changed' : after.kind === 'http' ? 'address' : 'command';
  return [{ name: visibleLine(server.name), way, server, before: before === undefined ? '' : entryOf(before), after: after === undefined ? '' : entryOf(after) }];
}
