import { createHash } from 'node:crypto';
import type { PackageServer } from '../../shared/agent-plugins';
import { mcpServerSlug, type McpClientServer } from '../../shared/app-config';
import { parseSkill } from '../../shared/skills';
import type { PackagedTransport } from '../mcp-client';
import type { ShelvedSkill } from '../skills';
import type { AgreedPackage } from './agreed-store';

/** Where a skill of a package lies for the record of a chat: in no vault, so no tool of a vault finds it. */
const PLACE = 'agent-plugin:';
export const placeOfPackage = (name: string): string => `${PLACE}${name}`;
export const packageOfPlace = (vaultId: string | undefined): string | null => (vaultId?.startsWith(PLACE) === true ? vaultId.slice(PLACE.length) : null);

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

/** The skills of a package in the form of his own, each with the agreed text in use. */
export const skillsOf = ({ name, title, agreedAt, skills }: AgreedPackage): readonly ShelvedSkill[] =>
  skills.map(({ path, text }) => {
    const parsed = parseSkill(path, text);
    return { vaultId: placeOfPackage(name), path, kind: 'skill', fileText: text, draft: parsed, version: { ...parsed, text, pressedAt: agreedAt, foreign: [] }, byItself: true, foreign: [], from: title };
  });

/**
 * Whose text a package's skills are. He saw each text whole when he agreed, so they count as his (ADR-0204), unless the
 * folder lies, or lay then, in one he marked as text from others. Falling back on `agreed.title` turns the decision.
 */
export const foreignSourceOf = (agreed: AgreedPackage, liesIn: string | undefined): string | undefined => liesIn ?? agreed.foreign;
