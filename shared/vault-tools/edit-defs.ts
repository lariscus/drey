/**
 * What the changing tools say to the model of one call (ADR-0071). A program from outside copies the text it replaces
 * and its change is written; a call that knows which texts its model was given takes a named passage too; a call whose
 * changes wait asks for the reason he decides by. These texts are prompt text.
 */
import { VAULT_EDIT, VAULT_WRITE } from './defs';
import type { McpToolDef, VaultCallOptions } from './types';

const EDIT_WHY = {
  type: 'string',
  description:
    'Why, shown to the owner with the change: he decides by it. Written so he can decide without rereading the document (which part it is about, what is wrong or missing, why it matters, what your wording changes). One call is one change with one why; another reason is another call. Plain text: a blank line and a line starting with "- " show as written; Markdown does not render.',
};

const NAMED_FIELDS = {
  row: { type: 'string', description: 'A table cell: its row, by the text of the row\'s first cell (or of a cell only that row has).' },
  column: { type: 'string', description: 'A table cell: the heading of its column.' },
  starts_with: { type: 'string', description: 'Any other passage: its first words, enough that they fit one place.' },
  ends_with: { type: 'string', description: 'Any other passage: its last words, in the same paragraph.' },
};

const NAMED_TEXT =
  ' To rewrite a long passage or a table cell do not copy it: name it. Give `row` and `column` for the whole text of a ' +
  'table cell, or `starts_with` and `ends_with` for everything from the first words to the last, both in one paragraph or ' +
  'cell; `old_text` stays for short pieces, for inserting and for deleting lines. The answer says what was replaced.';

const PROPOSE_TEXT =
  'Propose a change to an existing note that the owner did not ask for: what you find when he asks you to review or ' +
  'check a note. Nothing is written: each call waits with its `why` until he accepts or rejects it. It takes the same edits as ' +
  'vault_edit. For a change he asked for use vault_edit.';

type Properties = Record<string, unknown>;

function withEdits(tool: McpToolDef, change: { readonly named: boolean; readonly why: boolean }): McpToolDef {
  const properties = tool.inputSchema.properties as Properties & { edits: { items: { properties: Properties } } };
  const { edits, ...rest } = properties;
  const item = change.named ? { type: 'object', properties: { ...edits.items.properties, ...NAMED_FIELDS }, required: ['new_text'] } : edits.items;
  return {
    ...tool,
    description: tool.description + (change.named ? NAMED_TEXT : ''),
    inputSchema: { ...tool.inputSchema, properties: { ...rest, edits: { ...edits, items: item }, ...(change.why ? { why: EDIT_WHY } : {}) } },
  };
}

export const VAULT_PROPOSE: McpToolDef = {
  ...withEdits(VAULT_EDIT, { named: true, why: true }),
  name: 'vault_propose',
  description: PROPOSE_TEXT,
};

/** The changing tools as this call offers them. */
export function editToolsFor(tools: readonly McpToolDef[], options: VaultCallOptions | undefined): McpToolDef[] {
  const direct = options?.steps !== undefined;
  const why = options?.suggest !== undefined && !direct;
  return tools.flatMap((tool): McpToolDef[] => {
    if (tool.name === VAULT_EDIT.name) {
      const edit = withEdits(tool, { named: options?.given !== undefined, why });
      return direct && options?.suggest !== undefined ? [edit, VAULT_PROPOSE] : [edit];
    }
    if (tool.name === VAULT_WRITE.name && why) {
      return [{ ...tool, inputSchema: { ...tool.inputSchema, properties: { ...tool.inputSchema.properties, why: EDIT_WHY } } }];
    }
    return [tool];
  });
}
