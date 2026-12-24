/** What the problem lines of a definition say about the file as a whole: its header, or the file itself, could not be read. */

/** The header that holds every key could not be read: what the definition says is only its fallback. */
export const headerUnreadable = (problems: readonly string[]): boolean =>
  problems.some((problem) => problem.startsWith('The frontmatter is not') || problem === 'The file has no frontmatter.');

/** `folders:` (or a key older files hold for it) could not be read: which folders the workspace has, and where its marks lie, is unknown. */
export const foldersUnreadable = (problems: readonly string[]): boolean => problems.some((problem) => /^"(folders|repositories|references)" is not a map/.test(problem));

/** The line for a file that cannot be read; `more` says what follows from it. */
export const fileUnreadable = (file: string, more = '.'): string => `The definition file ${file} cannot be read${more}`;

/** Neither list is known then: the header could not be read, or the file. */
export const definitionUnreadable = (problems: readonly string[]): boolean => headerUnreadable(problems) || problems.some((problem) => /^The definition file .* cannot be read\b/.test(problem));
