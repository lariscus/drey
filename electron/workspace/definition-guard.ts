import * as fs from 'node:fs';
import { frontmatterProblem, problemText } from '../../shared/frontmatter-problem';
import { FOLDER_KEYS, WORKSPACE_FILE, denyUnreadable, foldersUnreadable, foreignUnreadable, headerUnreadable, parseWorkspace, piaUnreadable, writtenKeys, type WorkspaceDefinition } from '../../packages/workspace/src/index';

/**
 * What may replace a definition file (req-814, ADR-0141). A write holds only what
 * was read, so access lists Drey could not read whole would lose their broken
 * entries, and the workspace those close would open. Every writer of a definition
 * reads the file once, through here, and writes against that same text.
 */

/** The file's text, or null when there is none. Any other failure to read it is thrown: nothing may replace it. */
export function readDefinitionText(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

/** Whether the access lists this text holds (`pia:`, and the folders they name) cannot be read whole. */
export function listsUnreadable(text: string): boolean {
  return piaUnreadable(parseWorkspace(text, { id: 'w', name: 'w' }).problems);
}

/** Whether what marks text from others (`foreign:`) in this text cannot be read whole. */
export function marksUnreadable(text: string): boolean {
  return foreignUnreadable(parseWorkspace(text, { id: 'w', name: 'w' }).problems);
}

/** Whether anything that closes folders cannot be read whole, *Never read* included. */
export const closingUnreadable = (problems: readonly string[]): boolean => piaUnreadable(problems) || denyUnreadable(problems);

/** The same with the marks for text from others: such a file is not given up for another one. */
export const closingOrMarksUnreadable = (problems: readonly string[]): boolean => closingUnreadable(problems) || foreignUnreadable(problems);

/**
 * The definition a change starts from: what `text` holds, so a change by hand since
 * the last read is kept; without a file (or with an empty one) what was read last.
 */
export function definitionNow(
  text: string | null,
  last: { readonly definition: WorkspaceDefinition; readonly problems: readonly string[]; readonly kept?: true },
  fallback: { readonly id: string; readonly name: string },
): WorkspaceDefinition {
  if (text !== null && text.trim() !== '') {
    return parseWorkspace(text, fallback).definition;
  }
  if (last.kept !== true && closingUnreadable(last.problems)) {
    throw new Error('The workspace file is gone and was not read whole before. Restore it first.');
  }
  return last.definition;
}

/**
 * `definition` as it may replace the text `current`: a list or a key that closes or marks folders and cannot be read whole goes
 * back as written, a change of it is refused, and a file whose frontmatter cannot be read at all is not replaced.
 */
export function keepUnreadable(current: string, definition: WorkspaceDefinition): WorkspaceDefinition {
  const problem = frontmatterProblem(current);
  if (problem !== null) {
    throw new Error(`${WORKSPACE_FILE} cannot be read: ${problemText(problem)}. Fix it before changing the workspace.`);
  }
  const { problems, definition: read } = parseWorkspace(current, { id: definition.id, name: definition.name });
  const [folders, deny, pia, foreign] = [foldersUnreadable(problems), denyUnreadable(problems), piaUnreadable(problems), foreignUnreadable(problems)];
  if (!folders && !deny && !pia && !foreign) {
    return definition;
  }
  const changed = (folders && !same(definition.folders, read.folders)) || (deny && !same(definition.deny, read.deny)) || (pia && !same(definition.pia, read.pia)) || (foreign && !same(definition.foreign, read.foreign));
  const keys = [...(folders ? FOLDER_KEYS : []), ...(deny ? ['deny'] : []), ...(pia ? ['pia'] : []), ...(foreign ? ['foreign'] : [])];
  const written = changed || headerUnreadable(problems) ? undefined : writtenKeys(current, keys);
  if (written === undefined) {
    throw new Error('The workspace file cannot be read. Fix it before changing the workspace.');
  }
  return { ...definition, other: { ...definition.other, ...written } };
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? []) === JSON.stringify(b ?? []);
