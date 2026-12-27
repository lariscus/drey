/** What the drawing tools say to a model (ADR-0184). Prompt text. */
import type { McpToolDef } from './types';

const PATH = { type: 'string', description: 'The drawing, vault-relative: a .drawio, .drawio.svg or .drawio.png file.' };
const VAULT = { type: 'string', description: 'The vault, by its name or id. Absent: the active one.' };
const PAGE = { type: 'integer', description: 'The page, counted from 1. Default 1.' };

export const VAULT_DRAWING: McpToolDef = {
  name: 'vault_drawing',
  description:
    'Read a draw.io drawing: its boxes and arrows with their ids, names and connections. It gives no colours, shapes or places. ' +
    'Use it before vault_drawing_change, and to answer questions about what a drawing says.',
  inputSchema: {
    type: 'object',
    properties: { path: PATH, vault: VAULT, page: PAGE, find: { type: 'string', description: 'Only boxes and arrows with these words in their name, and the arrows at them.' } },
    required: ['path'],
  },
};

export const VAULT_DRAWING_CHANGE: McpToolDef = {
  name: 'vault_drawing_change',
  description:
    'Change a draw.io drawing: rename, add, connect or remove boxes and arrows. You say what changes and Drey does it; never write draw.io XML. ' +
    'Everything else stays where the user put it. All changes of one call are made together or not at all. ' +
    'It cannot move boxes or change colours and shapes: say so when the user asks for that.',
  inputSchema: {
    type: 'object',
    properties: {
      path: PATH,
      vault: VAULT,
      page: PAGE,
      changes: {
        type: 'array',
        description:
          'In order. {"do":"rename","id":"4","name":"New name"} for a box or an arrow; {"do":"add","name":"Buffer tank","near":"7","as":"tank"} for a new box beside box 7, called "tank" by the changes after it; ' +
          '{"do":"connect","from":"7","to":"tank","name":"warm water"} for an arrow; {"do":"remove","id":"4"} for a box with its arrows, or an arrow.',
        items: {
          type: 'object',
          properties: {
            do: { type: 'string', enum: ['rename', 'add', 'connect', 'remove'] },
            id: { type: 'string', description: 'rename, remove: the id from vault_drawing.' },
            name: { type: 'string', description: 'rename, add: the new name, plain text. connect: the words on the arrow, or absent.' },
            near: { type: 'string', description: 'add: the box it belongs beside.' },
            as: { type: 'string', description: 'add: a word of yours for the new box, for `from`, `to` and `near` of later changes.' },
            from: { type: 'string', description: 'connect: the box the arrow starts at.' },
            to: { type: 'string', description: 'connect: the box it points to.' },
          },
          required: ['do'],
        },
      },
    },
    required: ['path', 'changes'],
  },
};

export const VAULT_DRAWING_CREATE: McpToolDef = {
  name: 'vault_drawing_create',
  description:
    'Make a draw.io drawing for a note from Mermaid text, when the user asks for draw.io. Drey converts the text, so write Mermaid and never draw.io XML. ' +
    'The file goes into the `attachments` folder beside the note, and the answer gives the line that shows it: put that line into the note with vault_edit, ' +
    'in place of the ```mermaid block if there is one. When the user only wants a drawing, write a ```mermaid block into the note instead.',
  inputSchema: {
    type: 'object',
    properties: {
      note: { type: 'string', description: 'The note the drawing is for, vault-relative.' },
      vault: VAULT,
      name: { type: 'string', description: 'A short name for the file, for example "what decides".' },
      mermaid: { type: 'string', description: 'The Mermaid text, without the ``` lines.' },
    },
    required: ['note', 'name', 'mermaid'],
  },
};

export const DRAWING_WRITE_TOOLS: readonly McpToolDef[] = [VAULT_DRAWING_CHANGE, VAULT_DRAWING_CREATE];
export const DRAWING_TOOLS: readonly McpToolDef[] = [VAULT_DRAWING, ...DRAWING_WRITE_TOOLS];
