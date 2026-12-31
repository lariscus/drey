/** What the tools that make Word and Excel files say to a model. Prompt text. */
import { VAULT_ONE } from './defs';
import type { McpToolDef } from './types';

const BESIDE = 'Vault-relative path of the new file, in the folder of the note it is made from';
const NEW = 'It is always a new file: where one has that name already, the new one gets a number. An existing Word or Excel file is not changed, because it could lose its formatting; offer the user a new one.';

export const VAULT_WORD_CREATE: McpToolDef = {
  name: 'vault_word_create',
  description:
    'Make a Word document (.docx) from Markdown when the user asks for one. Drey writes the file: headings, lists, tables, links, footnotes, code and the pictures of the vault become those of Word. ' +
    `To turn a whole note into a document pass \`from\` alone; to word it differently pass \`markdown\`. ${NEW}`,
  inputSchema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: `${BESIDE}, e.g. "projects/website/offer.docx".` },
      from: { type: 'string', description: 'The note whose text becomes the document, vault-relative. With `markdown`: the note its pictures are named from.' },
      markdown: { type: 'string', description: 'The text of the document as Markdown. Leave it out to take the note `from` as it is.' },
      vault: VAULT_ONE,
    },
    required: ['path'],
  },
};

export const VAULT_EXCEL_CREATE: McpToolDef = {
  name: 'vault_excel_create',
  description:
    'Make an Excel workbook (.xlsx) from rows when the user asks for one. Pass numbers as numbers, days as "2026-12-31" (with a time "2026-12-31 14:30"), and formulas as text that begins with "=", ' +
    `in English and with commas: "=SUM(B2:B9)". The first row is the header. Drey sets the widths; Excel calculates when it opens the file. ${NEW}`,
  inputSchema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: `${BESIDE}, e.g. "travel/costs.xlsx".` },
      sheets: {
        type: 'array',
        description: 'The sheets, in order.',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'What stands on its tab, at most 31 characters.' },
            rows: { type: 'array', description: 'The rows, each a list of cells from column A on; null is an empty cell.', items: { type: 'array', items: { type: ['string', 'number', 'boolean', 'null'] } } },
            formats: {
              type: 'array',
              items: { type: 'string' },
              description: 'The number format of each column in Excel\'s notation, "" where none is needed: "#,##0.00 €", "0%", "0.0 \\"kg\\"", "dd.mm.yyyy".',
            },
          },
          required: ['name', 'rows'],
        },
      },
      vault: VAULT_ONE,
    },
    required: ['path', 'sheets'],
  },
};

export const MAKE_OFFICE_TOOLS: readonly McpToolDef[] = [VAULT_WORD_CREATE, VAULT_EXCEL_CREATE];
