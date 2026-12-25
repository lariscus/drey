import type ts from 'typescript';

/** What only somebody who knows the lists of a project can follow: `ADR-0060`, `ABC-14`, `#12`. */
const REFERENCE = /\b[A-Z]{1,10}-\d+\b|(?<![\w&])#\d+\b/;
const IN_BRACKETS = new RegExp(`\\s*\\([^()]*(?:${REFERENCE.source})[^()]*\\)`, 'g');

/** The first sentence of the comment that stands directly above; a later one where that one only speaks in references. */
export function firstSentence(typescript: typeof ts, node: ts.Node): string {
  const comment = typescript.getJSDocCommentsAndTags(node).filter(typescript.isJSDoc).at(-1)?.comment;
  // The name of a link instead of the link.
  const wordsOf = (part: ts.JSDocComment): string => (typescript.isJSDocLink(part) || typescript.isJSDocLinkCode(part) || typescript.isJSDocLinkPlain(part) ? (part.name?.getText() ?? '') + part.text : part.text);
  const text = (typeof comment === 'string' ? comment : (comment ?? []).map(wordsOf).join('')).replace(/`/g, '').replace(IN_BRACKETS, '');
  const sentences = text.split(/\n\s*\n/).flatMap((paragraph) => paragraph.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=[A-Z*"])/));
  return sentences.find((sentence) => sentence !== '' && !REFERENCE.test(sentence)) ?? sentences[0] ?? '';
}
