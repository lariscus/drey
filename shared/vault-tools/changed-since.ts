/**
 * `changed_since` of `vault_list`: the notes whose file was changed on that day or later. The day is the file's own time
 * on disk, asked for each note without opening it. A sync, a git checkout or a copy can set it, so it is a hint, which
 * the tool's description says.
 */
import type { McpToolDef, ToolVault } from './types';

const pad = (value: number): string => String(value).padStart(2, '0');

/** The day of a file's time, by the clock of this computer. */
export function dayOf(ms: number): string {
  const at = new Date(ms);
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

/** When the day `text` begins on this computer; null: it is no day. */
export function startOfDay(text: string): number | null {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (parts === null) {
    return null;
  }
  const start = new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])).getTime();
  return dayOf(start) === text ? start : null;
}

/** The notes of a vault changed since then, each with its time. */
export async function changedNotes(vault: ToolVault, vaultId: string, since: number): Promise<ReadonlyMap<string, number>> {
  const stats = (await vault.listMarkdownStats?.(vaultId)) ?? [];
  return new Map(stats.filter(({ mtimeMs }) => mtimeMs >= since).map(({ path, mtimeMs }) => [path.replace(/\\/g, '/'), mtimeMs]));
}

/** `vault_list` for a host that knows when a file was changed. */
export function forChanged(tool: McpToolDef): McpToolDef {
  const changed = {
    type: 'string',
    description:
      'A day as YYYY-MM-DD: list only the notes changed on it or later, newest first, each with the day of its last change. ' +
      'For "what did I write last week". The day is the file\'s on disk, which a sync or a git checkout can set: where many share one day, say so.',
  };
  return { ...tool, inputSchema: { ...tool.inputSchema, properties: { ...tool.inputSchema.properties, changed_since: changed } } };
}
