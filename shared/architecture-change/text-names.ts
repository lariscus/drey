/** The names of the code in the text of a page. */

/** A name of the code in a text: it has a small letter before a capital. */
const CODE_NAME = /^[\p{L}_$][\p{L}\p{N}_$]*[\p{Ll}\p{N}]\p{Lu}[\p{L}\p{N}_$]*$/u;
/** `Store.ts` in a text is a file. */
export const FILE_END = /^(?:[cm]?[jt]sx?|d|json|md|css|html|ya?ml|spec|test)$/;
export const WORD = /[\p{L}_$][\p{L}\p{N}_$]*/gu;

/** `Owner.member` in backticks. */
export const membersIn = (text: string): readonly string[] => [...new Set([...text.matchAll(/`([\p{L}_$][\p{L}\p{N}_$]*\.[\p{L}_$][\p{L}\p{N}_$]*)(?:\([^`\n]*)?`/gu)].map(([, name = '']) => name))];

/** The words a component is called by in a sentence: `ShownLog` is the shown log. */
export const spelledOut = (name: string): string => name.replace(/(\p{Ll}|\p{N})(\p{Lu})/gu, '$1 $2').toLowerCase();

/** The names of the code a text has in backticks: of `SaveQueue.later(tab)` both. */
export function codeNamesIn(text: string): ReadonlySet<string> {
  const quoted = [...text.matchAll(/`([^`\n]+)`/g)].map(([, code = '']) => code.replace(/\(.*$/, ''));
  return new Set(quoted.flatMap((code) => code.split('.')).filter((name) => CODE_NAME.test(name)));
}
