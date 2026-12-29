/**
 * Who a comment's `author` is. The built-in assistant signs with the name in force: "Assistant", or the name of the
 * companion a plugin brings. Files hold both, often mixed: until 2026-12 every comment of the assistant said "Pia",
 * before that "Assistant"; and the owner may have named it anew since. All of them are one author, or its own open
 * changes would read as someone else's.
 */
import { COMPANION_AUTHOR } from './mrsf-types';

const fold = (author: string): string => author.trim().toLowerCase();

/** The assistant's names as files may hold them, folded; {@link companionSignature} adds the one in force. */
const NAMES = new Set(['assistant', fold(COMPANION_AUTHOR)]);

/** The name the assistant signs with, from the name in force; from now on it counts as the assistant's. */
export function companionSignature(name: string | undefined): string {
  const signature = name?.trim() || 'Assistant';
  NAMES.add(fold(signature));
  return signature;
}

/**
 * Names the assistant had or has (the owner's choices in the settings): what is signed with one is the assistant's.
 * Never `owner`, the name on the owner's own comments, or those would count as the assistant's.
 */
export function rememberCompanionNames(names: readonly string[], owner: string): void {
  names.map(fold).filter((name) => name !== '').forEach((name) => NAMES.add(name));
  NAMES.delete(fold(owner));
}

/** Whether two comments are by the same author: the same name, or two names of the assistant. */
export function sameAuthor(a: string, b: string): boolean {
  return a === b || (NAMES.has(fold(a)) && NAMES.has(fold(b)));
}
