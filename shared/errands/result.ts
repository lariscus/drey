/**
 * What an errand may write (ADR-0176): text and links to pages its run opened, at its own place. A page the run read can
 * hold instructions, so this is checked here and not asked of the model. The refusals are for the model to act on.
 */
import { markdownTree } from '../markdown/tree';
import type { FoundErrand } from './find';
import { findErrands } from './in-text';

export interface ErrandRun {
  readonly names: readonly string[];
  /** The pages the run opened, by {@link pageKey}. */
  readonly opened: ReadonlySet<string>;
  /** Whether it searched or read the web: then the result names its source. */
  readonly lookedUp: boolean;
}

export const RESULT_MAX_CHARS = 20_000;

/** One address as it is compared: without the part of the page; null when it is none of the web. */
export function pageKey(address: string): string | null {
  try {
    const url = new URL(address);
    url.hash = '';
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

const refuse = (why: string): { readonly problem: string } => ({ problem: `Error: ${why} Nothing was written.` });

/** Whether the run opened this address, or it with fewer of the signs a sentence puts behind it. */
function opened(address: string, pages: ReadonlySet<string>): boolean {
  for (let text = address; text !== ''; text = text.slice(0, -1)) {
    const key = pageKey(text);
    if (key !== null && pages.has(key)) {
      return true;
    }
    if (!/[)\]>.,;:!?"'*_|\\]$/.test(text)) {
      return false;
    }
  }
  return false;
}

/** A target without a scheme that stays among the notes: no share, no root, nothing in disguise. */
function isNote(target: string): boolean {
  let plain: string;
  try {
    plain = decodeURIComponent(target);
  } catch {
    return false;
  }
  return !/^[/\\]|\\|&[#a-z0-9]+;|[\u0000-\u001f]/i.test(plain) && !/^[a-z][a-z0-9+.-]*:/i.test(plain.trim());
}

/** The targets of links as the grammar sees them, and every address that stands in the text. */
function targetsOf(text: string): string[] {
  const targets = [...text.matchAll(/(?:[a-z][a-z0-9+.-]*:\/\/|www\.)[^\s<>|]*/gi)].map(([address]) => address);
  markdownTree(text).iterate({
    enter: ({ name, from, to, node }) => {
      if (name === 'URL' && node.parent?.name === 'Link') {
        targets.push(text.slice(from, to).replace(/^<|>$/g, ''));
      }
    },
  });
  return targets;
}

const UNWANTED: readonly (readonly [RegExp, string])[] = [
  [/!\[/, 'the result holds an image or an embedded note, and an errand writes text only.'],
  [/<(?:[a-z/?]|!)/i, 'the result holds HTML or an address in angle brackets. Write plain text, and a link as [words](address).'],
  [/^\s*(?:[-*+]\s+|\d+[.)]\s+)*(?:`{3,}|~{3,})/m, 'the result holds a code block, and an errand writes text only.'],
  [/^\s*\[[^\]]+\]:/m, 'the result holds a link by reference. Write each link as [words](address).'],
  [/^---[ \t]*(?:\n|$)/, 'the result begins with a line of dashes.'],
];

function problemOf(result: string, run: ErrandRun): string | null {
  if (result.length > RESULT_MAX_CHARS) {
    return `the result is longer than ${RESULT_MAX_CHARS} characters.`;
  }
  const unwanted = UNWANTED.find(([pattern]) => pattern.test(result));
  if (unwanted !== undefined) {
    return unwanted[1];
  }
  const targets = targetsOf(result);
  const strange = targets.find((target) => !opened(target, run.opened) && !(isNote(target) && !/^www\./i.test(target)));
  if (strange !== undefined) {
    return `the result links to ${strange.slice(0, 200)}, which was not opened in this errand. Link only to pages you read with web_fetch, or to notes.`;
  }
  if (run.lookedUp && !targets.some((target) => opened(target, run.opened))) {
    return 'you looked on the web, and the result names no source. Add a link to the page it stands on, as [words](address). It must be a page you read with web_fetch; if you could read none, do not write the result, and tell the owner what you found and why it is not certain.';
  }
  return null;
}

/** The result as it goes into its place: later lines stay in the list item, a table keeps its cells. */
function fitted(text: string, errand: FoundErrand, result: string): string {
  if (errand.cell) {
    return result.replace(/(?<!\\)\|/g, '\\|');
  }
  const indent = ' '.repeat(errand.line.slice(0, errand.at).replace(/\[[ xX]\]\s+$/, '').length);
  return result.split('\n').map((line, index) => (index === 0 || line === '' ? line : indent + line)).join('\n');
}

/** The note with the result in place of the errand, or why it does not go in. */
export function withResult(text: string, errand: FoundErrand, raw: string, run: ErrandRun): { readonly text: string } | { readonly problem: string } {
  const result = raw.replace(/\r\n?/g, '\n').trim();
  if (result === '') {
    return refuse('the result is empty.');
  }
  if (!errand.whole && result.includes('\n')) {
    return refuse('other text stands in the same line, so the result has to be one line.');
  }
  const problem = problemOf(result, run);
  if (problem !== null) {
    return refuse(problem);
  }
  const put = fitted(text, errand, result);
  const after = text.slice(0, errand.from) + put + text.slice(errand.to);
  if (findErrands(after, run.names).some(({ from }) => from >= errand.from && from < errand.from + put.length) || findErrands(result, run.names).length > 0) {
    return refuse('the result holds an errand itself (an exclamation mark before your name). Leave it out.');
  }
  return { text: after };
}
