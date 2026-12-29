/**
 * The name the owner gives Pia (Settings, Pia). It stands in the panel, over an answer in a chat
 * note and on a comment, so it is short and plain. Every name it ever had stays known: what it wrote under one of
 * them is still its own (`review/companion-author.ts`).
 */
import type { AssistantConfig } from './schema';

/** What the name is without a choice (`DEFAULT_STANDING_NAMES`); stored as empty. */
const SHIPPED = 'Pia';
const NAME_MAX = 24;
const NAME = /^[\p{L}\p{N}](?:[\p{L}\p{N} -]*[\p{L}\p{N}])?$/u;

export const DEFAULT_ASSISTANT_CONFIG: AssistantConfig = { name: '', formerNames: [], speaksUp: true };

const tidy = (text: string): string => text.trim().replace(/\s+/g, ' ');

/**
 * Why `text` cannot be the name: its form, that it heads the owner's own messages in a chat note, or that `owner`, the
 * name on his own comments, is the same: they would count as the assistant's. Null: it can; empty is the shipped one.
 */
export function assistantNameProblem(text: string, owner: string): 'form' | 'user' | 'owner' | null {
  const name = tidy(text);
  if (name === '') {
    return null;
  }
  if (name.length > NAME_MAX || !NAME.test(name)) {
    return 'form';
  }
  if (name.toLowerCase() === 'user') {
    return 'user';
  }
  return name.toLowerCase() === tidy(owner).toLowerCase() ? 'owner' : null;
}

/** What she is called beside an owner who is a Pia too: on comments the two would be one. */
const BESIDE_A_PIA = 'Assistant';

/** The stored name as it is in force beside the owner's own one: the shipped name (empty) where it is his. */
export function assistantNameBeside(owner: string, { name }: AssistantConfig): string {
  const chosen = assistantNameProblem(name, owner) === null ? name : '';
  return chosen === '' && assistantNameProblem(SHIPPED, owner) !== null ? BESIDE_A_PIA : chosen;
}

/** The name as it is stored: empty for the shipped one and for a text that cannot be a name on any computer. */
export function assistantNameOf(raw: unknown): string {
  const name = typeof raw === 'string' && assistantNameProblem(raw, '') === null ? tidy(raw) : '';
  return name === SHIPPED ? '' : name;
}

export function normalizeAssistant(raw: unknown): AssistantConfig {
  const source = (raw ?? {}) as Record<string, unknown>;
  const former = Array.isArray(source['formerNames']) ? source['formerNames'].map(assistantNameOf) : [];
  return { name: assistantNameOf(source['name']), formerNames: [...new Set(former)].filter((name) => name !== ''), speaksUp: source['speaksUp'] !== false };
}

/** `next` as it is stored after `before`: the name that goes joins the former ones, and none of those is lost. */
export function withFormerNames(before: AssistantConfig, next: AssistantConfig): AssistantConfig {
  const former = new Set([...before.formerNames, ...next.formerNames, before.name]);
  former.delete('');
  former.delete(next.name);
  return { ...next, formerNames: [...former] };
}
