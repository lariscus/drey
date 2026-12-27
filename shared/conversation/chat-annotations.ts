/**
 * What a responder adds to the base's read of its chat note (req-945, ADR-0133): data it keeps apart from the note —
 * the Assistant's turn manifests, the record in an answer's Details (req-581), which live on this machine, never in the
 * note. The base asks only the responder that owns the conversation, after the read, and takes only what parses here:
 * a missing, throwing, slow or malformed answer leaves the chat drawn without it.
 */
import type { ManifestView } from '../llm';

export interface ChatAnnotations {
  /** Keyed by the reply's `at` stamp. */
  readonly manifests?: Readonly<Record<string, ManifestView>>;
}

const MANIFEST_NUMBERS = ['identityTokens', 'standingTokens', 'conversationTokens', 'conversationTurns', 'droppedTurns', 'turnTokens', 'totalTokens', 'budgetTokens', 'toolsOffered'] as const;

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** One manifest view read from untrusted data, or null. */
export function parseManifestView(value: unknown): ManifestView | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const item = value as Record<string, unknown>;
  const cost = item['costUsd'];
  const called = item['toolsCalled'];
  if (!MANIFEST_NUMBERS.every((key) => isCount(item[key])) || !(cost === null || isCount(cost)) || !Array.isArray(called) || !called.every((name) => typeof name === 'string')) {
    return null;
  }
  const numbers = Object.fromEntries(MANIFEST_NUMBERS.map((key) => [key, item[key]])) as Record<(typeof MANIFEST_NUMBERS)[number], number>;
  return { ...numbers, costUsd: cost, toolsCalled: [...(called as string[])], ...(typeof item['local'] === 'boolean' ? { local: item['local'] } : {}) };
}

/** A responder's annotations read from untrusted data: the valid manifests; null when nothing valid is left. */
export function parseChatAnnotations(value: unknown): ChatAnnotations | null {
  const raw = typeof value === 'object' && value !== null ? (value as Record<string, unknown>)['manifests'] : undefined;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const manifests = Object.entries(raw).flatMap(([stamp, view]): [string, ManifestView][] => {
    const parsed = parseManifestView(view);
    return parsed === null ? [] : [[stamp, parsed]];
  });
  return manifests.length === 0 ? null : { manifests: Object.fromEntries(manifests) };
}
