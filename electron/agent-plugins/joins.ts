import { createHash } from 'node:crypto';
import { placeOfPackage, type AgreedPackage, type PackageReading, type PackageServer } from '../../shared/agent-plugins';
import { mcpServerSlug, type McpClientServer } from '../../shared/app-config';
import { isTooLong, parseSkill } from '../../shared/skills';
import type { PackagedTransport } from '../mcp-client';
import type { ShelvedSkill } from '../skills';

/** The id of a package's server among the tool servers. The slug of a server he typed in never has two hyphens in a row. */
export function packagedServerId(name: string, server: string): string {
  const slug = mcpServerSlug(server).slice(0, 13).replace(/-+$/, '') || 'server';
  return `${slug}--${createHash('sha256').update(`${name}\n${server}`).digest('hex').slice(0, 8)}`;
}

/** The servers of a package in the form of those he typed in, so that one client and one set of rules serve both. */
export function serversOf(agreed: AgreedPackage, data: string): readonly McpClientServer[] {
  return agreed.servers.map((server) => ({
    id: packagedServerId(agreed.name, server.name),
    name: `${agreed.title}: ${server.name}`,
    enabled: agreed.enabled,
    approval: agreed.allowed.includes(server.name) ? 'allow' : 'ask',
    transport: transportOf(server, agreed.folder, data),
  }));
}

function transportOf(server: PackageServer, root: string, data: string): McpClientServer['transport'] {
  if (server.kind === 'http') {
    return { kind: 'http', url: server.url, headers: { ...server.headers } };
  }
  const { command, args, env, cwd } = server;
  const packaged: PackagedTransport = { kind: 'stdio', command, args: [...args], env: { ...env }, cwd, root, data };
  return packaged;
}

/** The skills of a package in the form of his own, each with the agreed text in use. Pia does not take one that is longer than she can read; an agent can. */
export const skillsOf = ({ name, title, agreedAt, skills, off = [] }: AgreedPackage): readonly ShelvedSkill[] =>
  skills.map(({ path, text, files = [] }) => {
    const parsed = parseSkill(path, text);
    return { vaultId: placeOfPackage(name), path, kind: 'skill', fileText: text, draft: parsed, version: { ...parsed, text, files, pressedAt: agreedAt, foreign: [] }, byItself: !off.includes(path) && !isTooLong(parsed.body), foreign: [], from: title };
  });

/** A skill a plugin brings, before he agreed to its text for Pia: a row of the list and nothing for a model. */
export const draftOf = (place: string, read: PackageReading): readonly ShelvedSkill[] =>
  read.kind === 'refused' ? [] : read.value.skills.map(({ path, text }) => ({ vaultId: placeOfPackage(place), path, kind: 'skill', fileText: text, draft: parseSkill(path, text), version: null, byItself: false, foreign: [], from: read.value.title }));

/**
 * Whose text a package's skills are. He saw each text whole when he agreed, so they count as his (ADR-0204), unless the
 * folder lies, or lay then, in one he marked as text from others. Falling back on `agreed.title` turns the decision.
 */
export const foreignSourceOf = (agreed: AgreedPackage, liesIn: string | undefined): string | undefined => liesIn ?? agreed.foreign;
