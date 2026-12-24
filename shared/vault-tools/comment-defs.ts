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
    "Read the comments on a note — the owner's and other authors' remarks on passages of a draft. " +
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
    'changed or why you did not, or answer the question. The note itself is not changed by a ' +
    'reply — change the text with the editing tools. `thread` is the id vault_comments gave.',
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
    'Mark one comment thread of a note as resolved — only when what it asked for is done or ' +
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
    'Open a new comment thread on a passage of a note, as yourself — how you review a note: ' +
    'the note itself is not changed. `quote` is the passage, copied exactly from the note as ' +
    'vault_read shows it (a phrase or a sentence, not a whole section); when it occurs more ' +
    'than once, quote more of it. `text` is your remark, plain text, no Markdown: one point per ' +
    'thread, said so the owner can act on it.',
  inputSchema: {
    type: 'object',
    properties: {
      path: PATH,
      quote: { type: 'string', description: 'The passage the comment is about, exactly as it stands in the note.' },
      text: { type: 'string', description: 'The comment, plain text: a blank line and a line starting with "- " show as written; Markdown does not render.' },
      vault: VAULT,
    },
    required: ['path', 'quote', 'text'],
  },
};

/** The comment tools that change a note's comments (never the note). */
export const COMMENT_WRITE_TOOLS: readonly McpToolDef[] = [VAULT_COMMENT_ADD, VAULT_COMMENT_REPLY, VAULT_COMMENT_RESOLVE];
