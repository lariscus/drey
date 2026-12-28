/**
 * The comment tools as a model sees them (ADR-0113, req-403): read a
 * note's comment threads, reply in one, resolve one. Prompt text.
 */
import type { McpToolDef } from './types';

const VAULT = {
  type: 'string',
  description: 'Vault id. Leave it out when there is only one vault or you mean the active one.',
};

const PATH = { type: 'string', description: 'Vault-relative path of the note.' };

export const VAULT_COMMENTS: McpToolDef = {
  name: 'vault_comments',
  description:
    "Read the comments on a note: the owner's and other authors' remarks on passages of a draft. " +
    'Each thread comes back with its id, whether it is open, the passage it is about (its line ' +
    'in the note as it is now, or "detached" when the passage is gone) and its messages in order, ' +
    'each with author and time. Open threads only, unless `resolved` is set. Answer a thread ' +
    'with vault_comment_reply; resolve it with vault_comment_resolve once it is settled; open a ' +
    'new one with vault_comment_add.',
  inputSchema: {
    type: 'object',
    properties: {
      path: PATH,
      resolved: { type: 'boolean', description: 'Also list resolved threads. Default false.' },
      vault: VAULT,
    },
    required: ['path'],
  },
};

export const VAULT_COMMENT_REPLY: McpToolDef = {
  name: 'vault_comment_reply',
  description:
    'Reply in one comment thread of a note, as yourself. Plain text, no Markdown: say what you ' +
    'changed or why you did not, or answer the question. When the owner told you what to write, `text` is exactly his ' +
    'words. The note itself is not changed by a ' +
    'reply: change the text with the editing tools. `thread` is the id vault_comments gave.',
  inputSchema: {
    type: 'object',
    properties: {
      path: PATH,
      thread: { type: 'string', description: 'The thread id from vault_comments.' },
      text: { type: 'string', description: 'The reply, plain text: a blank line and a line starting with "- " show as written; Markdown does not render.' },
      vault: VAULT,
    },
    required: ['path', 'thread', 'text'],
  },
};

export const VAULT_COMMENT_RESOLVE: McpToolDef = {
  name: 'vault_comment_resolve',
  description:
    'Mark one comment thread of a note as resolved, only when what it asked for is done or ' +
    'the owner agreed it is settled; a question you merely answered stays open for the owner ' +
    'to close. An open change of another author is not yours to resolve: only the owner accepts ' +
    'or rejects it. Set `reopen` to open a resolved thread again.',
  inputSchema: {
    type: 'object',
    properties: {
      path: PATH,
      thread: { type: 'string', description: 'The thread id from vault_comments.' },
      reopen: { type: 'boolean', description: 'Open the thread again instead. Default false.' },
      vault: VAULT,
    },
    required: ['path', 'thread'],
  },
};

export const VAULT_COMMENT_ADD: McpToolDef = {
  name: 'vault_comment_add',
  description:
    'Open a new comment thread on a passage of a note, as yourself. This is how you review a note: ' +
    'the note itself is not changed. `quote` is the passage, copied exactly from the note as ' +
    'vault_read shows it (a phrase or a sentence, not a whole section); when it occurs more ' +
    'than once, quote more of it. `text` is your remark, plain text, no Markdown: one point per ' +
    'thread, said so the owner can act on it. When he told you what to write, `text` is exactly his words, unchanged ' +
    'and with nothing added. When it asks him to choose between wordings, give them as `wordings`: ' +
    'each one stands under the question with a button that writes it into the note.',
  inputSchema: {
    type: 'object',
    properties: {
      path: PATH,
      quote: { type: 'string', description: 'The passage the comment is about, exactly as it stands in the note.' },
      text: { type: 'string', description: 'The comment, plain text: a blank line and a line starting with "- " show as written; Markdown does not render.' },
      wordings: {
        type: 'array',
        description: 'The answers he can take with one click, two to four; leave it out when the answer is no wording.',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string', description: 'What this answer is, in two to four words, in the language of the note (e.g. "In the table").' },
            old_text: { type: 'string', description: 'The passage it replaces, exactly as it stands in the note, long enough to occur once.' },
            new_text: { type: 'string', description: 'What stands there instead.' },
          },
          required: ['label', 'old_text', 'new_text'],
        },
      },
      vault: VAULT,
    },
    required: ['path', 'quote', 'text'],
  },
};

/** The comment tools that change a note's comments (never the note). */
export const COMMENT_WRITE_TOOLS: readonly McpToolDef[] = [VAULT_COMMENT_ADD, VAULT_COMMENT_REPLY, VAULT_COMMENT_RESOLVE];

const DOCUMENT_PATH = {
  type: 'string',
  description: 'Vault-relative path of the note, or the name of another document that takes comments, as vault_comments without a path lists it (it holds "://").',
};

/** What a tool says besides on a host whose plugins register documents of their own (ADR-0163). */
const DOCUMENT_WORDS: Readonly<Record<string, string>> = {
  [VAULT_COMMENTS.name]:
    ' Other documents take comments too: without a `path` you get the names of those with open comments, and such a name ' +
    'works as `path` in all four comment tools. You see what the owner has sent, and with `content` also the text.',
  [VAULT_COMMENT_ADD.name]: ' For another document than a note, copy the passage from what vault_comments shows with `content`.',
  [VAULT_COMMENT_RESOLVE.name]: ' On another document than a note you resolve only a thread you began.',
};

/** `tool` for a host with registered documents; a tool that is not about comments stays as it is. */
export function forDocuments(tool: McpToolDef): McpToolDef {
  const isRead = tool.name === VAULT_COMMENTS.name;
  if (!isRead && !COMMENT_WRITE_TOOLS.some(({ name }) => name === tool.name)) {
    return tool;
  }
  const { required = [], properties } = tool.inputSchema;
  const content = { type: 'boolean', description: 'Also return the text of a document that is not a note. Default false.' };
  return {
    ...tool,
    description: `${tool.description}${DOCUMENT_WORDS[tool.name] ?? ''}`,
    inputSchema: { type: 'object', properties: { ...properties, path: DOCUMENT_PATH, ...(isRead ? { content } : {}) }, required: isRead ? [] : required },
  };
}
