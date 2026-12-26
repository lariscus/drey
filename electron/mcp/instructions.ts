/**
 * The `instructions` Drey's MCP server answers `initialize` with: what an outside agent should know before its first
 * call. Prompt text. It is fixed: nothing of a vault, of a folder or of the owner goes into it.
 */
export const MCP_INSTRUCTIONS = `This is Drey, a local note app. Notes are plain Markdown files in folders of the owner, the person you work for; each folder open in Drey is a vault. The owner reads and edits the same files.

- Name a file by its vault-relative path with forward slashes, such as projects/website/ideas.md. With more than one vault, results name a file id:path: pass that back as it is, or give the id as \`vault\`. With neither, a tool for one file takes the only vault or the active one; vault_list and vault_search cover all.
- Look before you write: find with vault_search or vault_list, read with vault_read.
- Add, do not rewrite: never delete or change the lines the owner wrote unless they ask for that. Change a note with vault_edit, or add to its end with vault_write mode "append".
- Topics are inline #tags in the text, not folders and not a tags list in frontmatter. The folder structure is the owner's.
- Saving never adds frontmatter. Do not add any unless the owner asks.
- A change may wait for the owner's answer in Drey's window. If they decline it, do not try again unless they ask.`;
