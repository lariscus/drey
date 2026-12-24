/**
 * The `/` menu section two sources fill: the editor's built-in Entry block and
 * the templates plugin's templates. CodeMirror merges sections by name, so both
 * take it from here.
 */
export const SLASH_SECTION_TEMPLATES = { name: 'Templates', rank: 0 } as const;
