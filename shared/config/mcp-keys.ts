/**
 * The keys of Drey's MCP server: one per program, known by the name the owner gave it. Main makes and changes them;
 * the Settings page checks a name with the same rules before it asks.
 */
import type { McpKey } from './schema';

export const MCP_KEY_NAME_MAX = 40;

/** A name as it is stored: one line without spaces at its ends. */
export const mcpKeyName = (typed: string): string => typed.replace(/\s+/g, ' ').trim();

export const sameMcpKeyName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** Why a new key cannot have this name, or null. */
export function mcpKeyNameProblem(name: string, keys: readonly McpKey[]): 'length' | 'taken' | null {
  if (name === '' || name.length > MCP_KEY_NAME_MAX) {
    return 'length';
  }
  return keys.some((other) => sameMcpKeyName(other.name, name)) ? 'taken' : null;
}

/** The list as the settings file holds it. An entry without a usable name is left out: its key opens nothing. */
export function normalizeMcpKeys(raw: unknown): McpKey[] {
  const keys: McpKey[] = [];
  for (const entry of Array.isArray(raw) ? (raw as unknown[]) : []) {
    const { name, key, lastUsed } = (entry ?? {}) as Record<string, unknown>;
    const clean = typeof name === 'string' ? mcpKeyName(name) : '';
    if (mcpKeyNameProblem(clean, keys) === null) {
      keys.push({ name: clean, key: typeof key === 'string' ? key : '', lastUsed: typeof lastUsed === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(lastUsed) ? lastUsed : null });
    }
  }
  return keys;
}
